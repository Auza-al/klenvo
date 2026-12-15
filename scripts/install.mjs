#!/usr/bin/env node
// Shared installer used by install.sh and install.ps1.
// Usage: node scripts/install.mjs [--agents=cursor,gemini,copilot,windsurf]
// Without --agents, hooks are added only for agents found on this computer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const home = os.homedir();
const { version } = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const auditScript = path.join(home, ".klenvo", "bin", "audit-slop.mjs");
const auditScriptPosix = auditScript.replace(/\\/g, "/");

function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

// CLAUDE_PLUGIN_ROOT only exists for installed plugins, so standalone copies get the real path
function installCommands(targetDir) {
  const sourceDir = path.join(repoRoot, "commands");
  fs.mkdirSync(targetDir, { recursive: true });
  for (const name of fs.readdirSync(sourceDir)) {
    const text = fs
      .readFileSync(path.join(sourceDir, name), "utf8")
      .replaceAll("${CLAUDE_PLUGIN_ROOT}/hooks/audit-slop.mjs", auditScriptPosix);
    fs.writeFileSync(path.join(targetDir, name), text, "utf8");
  }
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isKlenvoHandler = (hook) => typeof hook?.command === "string" && hook.command.includes("audit-slop.mjs");
const isKlenvoEntry = (entry) =>
  isKlenvoHandler(entry) || (Array.isArray(entry?.hooks) && entry.hooks.length > 0 && entry.hooks.every(isKlenvoHandler));

// Adds or refreshes the Klenvo entry and keeps everything else in the user's file
function installHook(configPath, defaults, event, entry, oldEvents = []) {
  let data = defaults;
  if (fs.existsSync(configPath)) {
    try {
      data = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
    } catch (err) {
      throw new Error(`${configPath} is not plain valid JSON, so it was left unchanged (${err.message})`);
    }
  }

  const events = [event, ...oldEvents];
  if (!isObject(data) || !isObject(data.hooks ?? {}) || events.some((name) => !Array.isArray(data.hooks?.[name] ?? []))) {
    throw new Error(`${configPath} has an unexpected structure, so it was left unchanged`);
  }

  data.hooks ??= {};
  for (const name of events) {
    if (!data.hooks[name]) continue;
    data.hooks[name] = data.hooks[name].filter((item) => !isKlenvoEntry(item));
    if (data.hooks[name].length === 0) delete data.hooks[name];
  }
  data.hooks[event] = [...(data.hooks[event] ?? []), entry];

  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

const hookCommand = (agent) => `node "${auditScriptPosix}" --agent=${agent}`;
const copilotHome = process.env.COPILOT_HOME || path.join(home, ".copilot");
const geminiSettings = path.join(home, ".gemini", "settings.json");
const windsurfDir = path.join(home, ".codeium", "windsurf");

const AGENTS = {
  cursor: {
    detect: path.join(home, ".cursor"),
    // afterFileEdit was used by older versions, but Cursor does not return its output to the agent
    install: () =>
      installHook(path.join(home, ".cursor", "hooks.json"), { version: 1 }, "postToolUse", { matcher: "Write", command: hookCommand("cursor") }, ["afterFileEdit"]),
  },
  gemini: {
    detect: geminiSettings,
    install: () =>
      installHook(geminiSettings, {}, "AfterTool", {
        matcher: "write_file|replace",
        hooks: [{ name: "klenvo", type: "command", command: hookCommand("gemini"), timeout: 15000 }],
      }),
  },
  copilot: {
    detect: copilotHome,
    install: () =>
      installHook(path.join(copilotHome, "hooks", "klenvo.json"), { version: 1 }, "postToolUse", {
        type: "command",
        matcher: "create|edit|str_replace_editor|apply_patch",
        command: hookCommand("copilot"),
        timeoutSec: 15,
      }),
  },
  windsurf: {
    detect: windsurfDir,
    install: () => installHook(path.join(windsurfDir, "hooks.json"), {}, "post_write_code", { command: hookCommand("windsurf") }),
  },
};

const agentsArg = process.argv.find((arg) => arg.startsWith("--agents="));
const selectedAgents = agentsArg
  ? agentsArg.slice("--agents=".length).split(",").map((name) => name.trim()).filter(Boolean)
  : Object.keys(AGENTS).filter((name) => fs.existsSync(AGENTS[name].detect));
const unknownAgents = selectedAgents.filter((name) => !Object.hasOwn(AGENTS, name));
if (unknownAgents.length > 0) {
  console.error(`Unknown agent: ${unknownAgents.join(", ")}. Supported: ${Object.keys(AGENTS).join(", ")}.`);
  process.exit(1);
}

try {
  console.log(`Installing Klenvo v${version}...`);

  copyFile(path.join(repoRoot, "hooks", "audit-slop.mjs"), auditScript);
  installCommands(path.join(home, ".klenvo", "commands"));
  installCommands(path.join(home, ".claude", "commands", "klenvo"));

  // ~/.agents/skills is the shared folder; Claude Code reads its own
  for (const dir of [".agents", ".claude"]) {
    copyFile(path.join(repoRoot, "skills", "klenvo", "SKILL.md"), path.join(home, dir, "skills", "klenvo", "SKILL.md"));
  }
  console.log("Installed the skill (~/.agents/skills, ~/.claude/skills) and the Claude commands.");

  for (const name of selectedAgents) {
    try {
      AGENTS[name].install();
      console.log(`Added the automatic edit check for ${name}.`);
    } catch (err) {
      console.error(`Could not add the edit check for ${name}: ${err.message}`);
      process.exitCode = 1;
    }
  }
  if (selectedAgents.length === 0) {
    console.log(`No agent with installable hooks was found. Choose one with --agents=${Object.keys(AGENTS).join(",")}`);
  }
  console.log("For automatic checks in Claude Code and Codex, install Klenvo as a plugin.");
} catch (err) {
  console.error(`Klenvo installation failed: ${err.message}`);
  process.exitCode = 1;
}
