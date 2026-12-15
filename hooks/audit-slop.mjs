#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import vm from "node:vm";
import { spawnSync } from "node:child_process";

const BUILTIN_PRESETS = {
  fintech: [
    {
      id: "fintech-float-money",
      pattern: /\b(float|double|float32|float64)\s+(amount|price|balance|fee|total|subtotal|tax|currency)\b|\b(amount|price|balance|fee|total|subtotal|tax)\s*:\s*(number|float|double|f32|f64)\b|\b(amount|price|balance|fee|total|subtotal|tax)\s+(float32|float64|float|double)\b/i,
      message: "[fintech:float-money] Avoid floating-point types for monetary fields. Use integer minor units (cents) or Decimal/Numeric."
    },
    {
      id: "fintech-idempotency",
      pattern: /\b(post|put|patch)\s*\(\s*["']\/(transfer|payment|charge|payout|withdraw|refund)/i,
      message: "[fintech:idempotency] Financial mutation endpoints must enforce an Idempotency-Key header to prevent duplicate charges."
    }
  ],
  iot: [
    {
      id: "iot-loop-heap-alloc",
      pattern: /\bvoid\s+loop\s*\(\s*\)[\s\S]{0,600}\b(malloc|calloc|realloc|new\s+[A-Za-z_]\w*|String\s+[a-zA-Z_]\w*|Vec::new)\b/,
      message: "[iot:loop-heap-alloc] Dynamic heap allocation inside loop() causes memory fragmentation on microcontrollers. Pre-allocate static buffers."
    },
    {
      id: "iot-blocking-delay",
      pattern: /\bvoid\s+loop\s*\(\s*\)[\s\S]{0,600}\bdelay\s*\(\s*([1-9]\d{2,})\s*\)/,
      message: "[iot:blocking-delay] Blocking delay() >= 100ms inside loop() stalls sensors and network watchdogs. Use non-blocking millis() timers."
    }
  ],
  gamedev: [
    {
      id: "gamedev-frame-alloc",
      pattern: /\b(Update|FixedUpdate|Tick|_process|_physics_process|requestAnimationFrame)\s*\([^)]*\)[\s\S]{0,600}\b(new\s+(THREE\.)?(Vector[234]|Quaternion|Matrix4|Raycaster|Color|List|Dictionary)|GetComponent\s*<|GameObject\.Find)\b/,
      message: "[gamedev:frame-alloc] Per-frame object allocation or scene lookup inside game loop causes GC spikes. Cache references in Start()/Awake()/BeginPlay()."
    }
  ],
  devops: [
    {
      id: "devops-curl-bash",
      pattern: /curl\s+[^|\n]+\|\s*(sudo\s+)?(bash|sh|zsh)\b/i,
      message: "[devops:curl-bash] Piping remote scripts directly into a shell is unsafe. Download, verify checksum/signature, then execute."
    },
    {
      id: "devops-chmod-777",
      pattern: /\bchmod\s+(-R\s+)?777\b/,
      message: "[devops:chmod-777] World-writable 777 permissions expose files to arbitrary modification. Use least-privilege modes (755/644/600)."
    },
    {
      id: "devops-latest-tag",
      pattern: /^\s*FROM\s+[a-zA-Z0-9._/-]+:latest\b/im,
      message: "[devops:latest-tag] Pin container base images to an explicit version or SHA256 digest instead of :latest."
    }
  ],
  data: [
    {
      id: "data-hardcoded-path",
      pattern: /\b(read_csv|read_parquet|read_excel|open|load)\s*\(\s*["'](C:\\|D:\\|\/Users\/|\/home\/)/i,
      message: "[data:hardcoded-path] Hardcoded local machine file path detected. Use relative project paths or environment variables."
    },
    {
      id: "data-unseeded-split",
      pattern: /\btrain_test_split\s*\((?![^)]*random_state\s*=)[^)]+\)/,
      message: "[data:unseeded-split] train_test_split() without random_state produces non-reproducible datasets."
    }
  ],
  web3: [
    {
      id: "web3-tx-origin",
      pattern: /\btx\.origin\b/,
      message: "[web3:tx-origin] Never use tx.origin for authorization (phishing vulnerability). Use msg.sender instead."
    },
    {
      id: "web3-floating-pragma",
      pattern: /^\s*pragma\s+solidity\s+[\^~>=]/m,
      message: "[web3:floating-pragma] Lock Solidity compiler pragma to an exact version (e.g., pragma solidity 0.8.24;) for deterministic bytecode."
    }
  ]
};

function inferPresetsFromFile(normalizedPath, codeOnlyContent) {
  const detected = new Set();
  const base = path.basename(normalizedPath);

  if (
    /\.(cs|gd|glsl|hlsl|wgsl)$/i.test(normalizedPath) ||
    /\b(THREE\.|BABYLON\.|UnityEngine|Godot|Phaser|requestAnimationFrame|FixedUpdate|_physics_process)\b/.test(codeOnlyContent)
  ) {
    detected.add("gamedev");
  }

  if (
    /\.ino$/i.test(normalizedPath) ||
    (/\bvoid\s+setup\s*\(\s*\)/.test(codeOnlyContent) && /\bvoid\s+loop\s*\(\s*\)/.test(codeOnlyContent))
  ) {
    detected.add("iot");
  }

  if (/\.sol$/i.test(normalizedPath) || /\bpragma\s+solidity\b/.test(codeOnlyContent)) {
    detected.add("web3");
  }

  if (
    /^Dockerfile/i.test(base) ||
    /\.(sh|bash|zsh|tf|hcl)$/i.test(normalizedPath) ||
    /\b(curl\s+[^|\n]+\||chmod\s+|FROM\s+[a-zA-Z0-9._/-]+:)/i.test(codeOnlyContent)
  ) {
    detected.add("devops");
  }

  if (
    /\.ipynb$/i.test(normalizedPath) ||
    /\b(train_test_split|pd\.read_csv|pl\.read_parquet|sklearn)\b/.test(codeOnlyContent)
  ) {
    detected.add("data");
  }

  if (BUILTIN_PRESETS.fintech.some((rule) => rule.pattern.test(codeOnlyContent))) {
    detected.add("fintech");
  }

  return detected;
}

const CUSTOM_RULE_TIMEOUT_MS = 100;
const skippedCustomRules = new Set();

// Custom patterns are untrusted: run them with a hard time limit so a slow or
// invalid pattern skips that one rule instead of hanging or crashing the hook.
function testCustomRule(rule, text) {
  const key = JSON.stringify([rule.id, rule.pattern, rule.flags]);
  if (skippedCustomRules.has(key)) return false;
  try {
    return vm.runInNewContext(
      "new RegExp(pattern, flags).test(text)",
      { pattern: String(rule.pattern), flags: String(rule.flags || "m"), text },
      { timeout: CUSTOM_RULE_TIMEOUT_MS }
    );
  } catch (err) {
    skippedCustomRules.add(key);
    console.error(`Klenvo: custom rule "${rule.id}" skipped: ${err.message}`);
    return false;
  }
}

const SECRET_NAME =
  "(api[_-]?key|secret[_-]?key|client[_-]?secret|jwt[_-]?secret|private[_-]?key|access[_-]?token|auth[_-]?token|password)";
// Also covers quoted JSON keys and TypeScript annotations: apiKey: string = "..."
const QUOTED_SECRET = new RegExp(SECRET_NAME + "[\"']?\\s*(?::\\s*string\\s*)?[:=]\\s*[\"']([A-Za-z0-9_\\-./+=]{12,})[\"']", "gi");
const UNQUOTED_SECRET = new RegExp(
  "^[ \\t]*(?:export[ \\t]+)?[\\w-]*" + SECRET_NAME + "[ \\t]*[:=][ \\t]*([A-Za-z0-9_\\-./+=]{12,})[ \\t]*(?:#.*)?$",
  "gim"
);

// Separates real credentials from placeholders, env variable names, paths, and translation keys
function looksLikeSecret(name, value) {
  if (/^(your|example|placeholder|changeme|dummy|test[_-]|xxx)/i.test(value)) return false;
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(value)) return false;
  // Base64 and JWT values: long, with mixed case and digits
  if (/[./+=]/.test(value)) return value.length >= 24 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value);
  // Without a digit, only names that are rarely used for labels or cookie names count
  return /\d/.test(value) || /_|^password$/i.test(name);
}

function hasSecret(text, pattern, requireDigit) {
  for (const [, name, value] of text.matchAll(pattern)) {
    if (looksLikeSecret(name, value) && (!requireDigit || /\d/.test(value))) return true;
  }
  return false;
}

// True when git ignores the file. A tracked file is never reported as ignored.
function isGitIgnored(filePath) {
  const res = spawnSync("git", ["check-ignore", "-q", "--", filePath], {
    cwd: path.dirname(filePath),
    stdio: "ignore",
    windowsHide: true,
    timeout: 2000
  });
  return res.status === 0;
}

function loadConfig(startDir) {
  let dir = startDir;
  for (let i = 0; i < 10; i++) {
    const rcPath = path.join(dir, ".klenvorc.json");
    if (fs.existsSync(rcPath)) {
      try {
        const config = JSON.parse(fs.readFileSync(rcPath, "utf8").replace(/^\uFEFF/, ""));
        return config && typeof config === "object" ? config : {};
      } catch (err) {
        console.error(`Klenvo: ignoring invalid ${rcPath}: ${err.message}`);
        return {};
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return {};
}

function stripIgnoredCode(rawContent) {
  const lines = rawContent.split(/\r?\n/);
  let inIgnoreBlock = false;
  let ignoreNextLine = false;
  const kept = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (/klenvo-ignore-start/i.test(trimmed)) {
      inIgnoreBlock = true;
      continue;
    }
    if (/klenvo-ignore-end/i.test(trimmed)) {
      inIgnoreBlock = false;
      continue;
    }
    if (inIgnoreBlock) continue;

    if (ignoreNextLine) {
      ignoreNextLine = false;
      continue;
    }

    if (/klenvo-ignore/i.test(trimmed)) {
      if (/^(\/\/|#|\/\*|<!--|--|;|%|')\s*klenvo-ignore\b/i.test(trimmed)) {
        ignoreNextLine = true;
      }
      continue;
    }

    kept.push(line);
  }

  return kept.join("\n");
}

function applySafeAutoFixes(rawContent, disabledRules) {
  // The capture group keeps each original line ending at the odd indexes
  const lines = rawContent.split(/(\r?\n)/);
  let inIgnoreBlock = false;
  let ignoreNextLine = false;

  const fixedLines = lines.map((line, index) => {
    if (index % 2 === 1) return line;
    const trimmed = line.trim();
    if (/klenvo-ignore-start/i.test(trimmed)) {
      inIgnoreBlock = true;
      return line;
    }
    if (/klenvo-ignore-end/i.test(trimmed)) {
      inIgnoreBlock = false;
      return line;
    }
    if (inIgnoreBlock) return line;

    if (ignoreNextLine) {
      ignoreNextLine = false;
      return line;
    }

    if (/klenvo-ignore/i.test(trimmed)) {
      if (/^(\/\/|#|\/\*|<!--|--|;|%|')\s*klenvo-ignore\b/i.test(trimmed)) {
        ignoreNextLine = true;
      }
      return line;
    }

    let updated = line;
    if (!disabledRules.has("ai-colors")) {
      updated = updated
        .replace(/from-indigo-\d{2,3}/g, "from-zinc-900")
        .replace(/via-purple-\d{2,3}/g, "via-zinc-800")
        .replace(/to-pink-\d{2,3}/g, "to-zinc-700")
        .replace(/bg-slate-900/g, "bg-zinc-950")
        .replace(/#6366f1(?![0-9a-fA-F])/gi, "#18181B")
        .replace(/#8b5cf6(?![0-9a-fA-F])/gi, "#27272A")
        .replace(/#a855f7(?![0-9a-fA-F])/gi, "#3F3F46")
        .replace(/#0f172a(?![0-9a-fA-F])/gi, "#111111");
    }

    if (!disabledRules.has("heavy-elevation")) {
      updated = updated
        .replace(/\bshadow-2xl\b/g, "shadow-xs border border-zinc-200")
        .replace(/\bbackdrop-blur-xl\b/g, "backdrop-blur-xs");
    }

    return updated;
  });

  return fixedLines.join("");
}

function checkLoopGuard(filePath) {
  try {
    const hash = crypto.createHash("sha1").update(filePath).digest("hex").slice(0, 12);
    const guardFile = path.join(os.tmpdir(), `klenvo-loop-${hash}.json`);
    const now = Date.now();
    let state = { count: 0, ts: now };
    if (fs.existsSync(guardFile)) {
      const parsed = JSON.parse(fs.readFileSync(guardFile, "utf8"));
      if (now - parsed.ts < 60_000) {
        state = parsed;
      }
    }
    state.count += 1;
    state.ts = now;
    fs.writeFileSync(guardFile, JSON.stringify(state), "utf8");
    return state.count > 2;
  } catch {
    return false;
  }
}

function collectFilesRecursive(dirPath, acc = []) {
  const ignoreDirs = new Set([".git", "node_modules", ".next", "dist", "build", ".venv", "venv", "target", "__pycache__"]);
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(full, acc);
    } else if (entry.isFile()) {
      acc.push(full);
    }
  }
  return acc;
}

const args = process.argv.slice(2);
const isFix = args.includes("--fix");
const isStrict = args.includes("--strict");
const isScore = args.includes("--score");
const targetArg = args.find((a) => !a.startsWith("--"));
const agentName = args.find((a) => a.startsWith("--agent="))?.slice("--agent=".length) || "";

function auditSingleFile(filePath) {
  const normalizedPath = path.resolve(filePath);
  if (!fs.existsSync(normalizedPath) || !fs.statSync(normalizedPath).isFile()) {
    return { warnings: [], fixed: false, skipped: true };
  }

  const baseName = path.basename(normalizedPath);
  if (
    baseName === "audit-slop.mjs" ||
    baseName === "SKILL.md" ||
    baseName === ".klenvorc.json" ||
    baseName === "package-lock.json" ||
    /\.test\.(mjs|js|ts)$/.test(baseName) ||
    /\.(png|jpg|jpeg|gif|webp|ico|svg|woff2?|ttf|eot|pdf|zip|lock|glb|gltf|fbx|obj|mp3|wav|ogg|mp4|webm)$/i.test(baseName)
  ) {
    return { warnings: [], fixed: false, skipped: true };
  }

  // Skip oversized generated bundles (> 1 MB) to guarantee sub-50ms hook latency
  const stat = fs.statSync(normalizedPath);
  if (stat.size > 1_048_576) {
    return { warnings: [], fixed: false, skipped: true };
  }

  const config = loadConfig(path.dirname(normalizedPath));
  const disabledRules = new Set(Array.isArray(config.disable) ? config.disable : []);

  let rawContent = "";
  try {
    rawContent = fs.readFileSync(normalizedPath, "utf8");
  } catch {
    return { warnings: [], fixed: false, skipped: true };
  }

  // Skip binary files containing null bytes
  if (rawContent.includes("\u0000")) {
    return { warnings: [], fixed: false, skipped: true };
  }

  let fixed = false;
  // U+FFFD means the file is not valid UTF-8; rewriting it would corrupt it
  if (isFix && !rawContent.includes("\uFFFD")) {
    const fixedContent = applySafeAutoFixes(rawContent, disabledRules);
    if (fixedContent !== rawContent) {
      fs.writeFileSync(normalizedPath, fixedContent, "utf8");
      rawContent = fixedContent;
      fixed = true;
    }
  }

  const content = stripIgnoredCode(rawContent);
  const warnings = [];
  const isMarkdown = /\.md$/i.test(normalizedPath);
  const isConfigDataFile = /\.(json|yaml|yml|toml|ini|xml|csv|env)$/i.test(normalizedPath) || baseName.startsWith(".env");

  if (
    !disabledRules.has("ai-colors") &&
    /(from-indigo-\d{2,3}|via-purple-\d{2,3}|to-pink-\d{2,3}|bg-slate-900|#6366f1(?![0-9a-fA-F])|#8b5cf6(?![0-9a-fA-F])|#a855f7(?![0-9a-fA-F])|#0f172a(?![0-9a-fA-F]))/i.test(
      content
    )
  ) {
    warnings.push(
      "[ai-colors] Default AI purple/indigo/slate-900 palette detected. Use grounded neutral surfaces (#FAF9F6, #FFFFFF, #111111) + 1 intentional accent."
    );
  }

  if (!disabledRules.has("heavy-elevation") && /\b(shadow-2xl|backdrop-blur-xl)\b/.test(content)) {
    warnings.push(
      "[heavy-elevation] Heavy AI-template shadow/glassmorphism detected. Use crisp 1px borders or subtle shadow-xs."
    );
  }

  if (
    !disabledRules.has("ai-copy") &&
    /\b(unleash|seamless(?:ly)?|elevate your|revolutionize|next-gen|cutting-edge|empower your|john doe|jane doe|acme corp)\b/i.test(
      content
    )
  ) {
    warnings.push(
      "[ai-copy] Generic LLM placeholder copy detected. Write domain-authentic copy and realistic regional sample data."
    );
  }

  if (!isMarkdown && !disabledRules.has("emoji-spam")) {
    const emojiMatches = content.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu);
    if (emojiMatches && emojiMatches.length >= 3) {
      warnings.push(
        `[emoji-spam] ${emojiMatches.length} emojis detected in UI/code. Use clean SVG vector icons (Lucide/Heroicons) instead.`
      );
    }
  }

  // Strip block comments (/* ... */, <!-- ... -->) and single-line comments before code-logic rules
  const codeOnlyContent = content
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^\s*(\/\/|#|--|;|%).*$/gm, "");

  if (
    !isConfigDataFile &&
    !disabledRules.has("n-plus-one") &&
    /\b(for|while|foreach|loop|Enum\.each|Enum\.map|\.map|\.forEach)\b[\s\S]{0,240}\b(db\.Query|db\.Exec|\.findOne|\.findUnique|\.findFirst|SELECT\s+|(repo|repository|store|dao)\.(get|fetch|find|load|query)\w*\s*\()/i.test(
      codeOnlyContent
    )
  ) {
    warnings.push(
      "[n-plus-one] Potential database/repository query inside a loop. Batch requests using WHERE IN / JOIN."
    );
  }

  if (!disabledRules.has("hardcoded-secret")) {
    const isEnvFile = baseName.startsWith(".env") || /\.env$/i.test(baseName);
    const isEnvTemplate = isEnvFile && /\.(example|sample|template|dist)$/i.test(baseName);
    const allowsUnquoted = (isEnvFile && !isEnvTemplate) || /\.(ya?ml|ini|properties)$/i.test(baseName);
    // Unquoted values (.env, YAML, INI) must contain a digit, so plain words do not match
    const found = hasSecret(content, QUOTED_SECRET, false) || (allowsUnquoted && hasSecret(content, UNQUOTED_SECRET, true));

    // A git-ignored .env is the right place for secrets, so it is not reported
    if (found && !(isEnvFile && isGitIgnored(normalizedPath))) {
      warnings.push(
        isEnvFile
          ? "[hardcoded-secret] Credential in an env file that git does not ignore. Add the file to .gitignore and commit only a placeholder template."
          : "[hardcoded-secret] Potential hardcoded credential detected. Move secrets to environment variables."
      );
    }
  }

  if (
    !isConfigDataFile &&
    !disabledRules.has("empty-catch") &&
    (/catch\s*(\([^)]*\)|\[[^\]]*\])?\s*\{\s*\}/m.test(codeOnlyContent) ||
      /except\s*.*:\s*pass\b/m.test(codeOnlyContent) ||
      /rescue\s*.*\n\s*end\b/m.test(codeOnlyContent) ||
      /rescue\s+_?\s*->\s*(nil|:ok)\b/m.test(codeOnlyContent))
  ) {
    warnings.push(
      "[empty-catch] Empty or swallowed error handler detected. Handle or log errors with actionable context."
    );
  }

  // Merge explicit presets from .klenvorc.json with zero-config auto-detected domain presets
  const activePresets = new Set(Array.isArray(config.presets) ? config.presets : []);
  if (config.autoDetect !== false && !isConfigDataFile && !isMarkdown) {
    for (const autoPreset of inferPresetsFromFile(normalizedPath, codeOnlyContent)) {
      activePresets.add(autoPreset);
    }
  }

  for (const presetName of activePresets) {
    if (!Object.hasOwn(BUILTIN_PRESETS, presetName)) continue;
    const presetRules = BUILTIN_PRESETS[presetName];
    for (const rule of presetRules) {
      if (disabledRules.has(rule.id)) continue;
      if (rule.pattern.test(codeOnlyContent)) {
        warnings.push(rule.message);
      }
    }
  }

  // Custom regex rules (time-limited)
  const customRules = Array.isArray(config.rules) ? config.rules : [];
  for (const rule of customRules) {
    if (!rule || !rule.id || !rule.pattern || disabledRules.has(rule.id)) continue;
    if (testCustomRule(rule, codeOnlyContent)) {
      warnings.push(`[custom:${rule.id}] ${rule.message || "Custom Klenvo rule triggered."}`);
    }
  }

  return { warnings, fixed, skipped: false };
}

// Agents report edits as a file path or, for apply_patch, as patch text with several files
function getEditedFiles(payload) {
  let input = payload?.tool_input ?? payload?.toolArgs ?? payload?.tool_info ?? payload;
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      input = { patch: input };
    }
  }
  if (!input || typeof input !== "object") return [];

  const direct = input.file_path || input.target_file || input.filePath || input.path;
  const files = typeof direct === "string" ? [direct] : [];
  if (files.length === 0) {
    for (const patch of [input.command, input.input, input.patch]) {
      if (typeof patch !== "string") continue;
      for (const match of patch.matchAll(/^\*\*\* (?:Add File|Update File|Move to): (.+?)\r?$/gm)) files.push(match[1].trim());
    }
  }

  const baseDir = typeof payload.cwd === "string" ? payload.cwd : process.cwd();
  return [...new Set(files.map((file) => path.resolve(baseDir, file)))];
}

// Each agent reads hook feedback in its own format; anything else is dropped or breaks its parser
function sendHookFeedback(payload, message) {
  const event = payload.hook_event_name;
  if (agentName === "cursor") {
    console.log(JSON.stringify({ additional_context: message }));
  } else if (agentName === "copilot") {
    console.log(JSON.stringify({ additionalContext: message }));
  } else if (agentName === "windsurf") {
    console.error(message);
    process.exitCode = 2;
  } else if (event === "PostToolUse" || event === "AfterTool") {
    // Claude Code, Codex (PostToolUse) and Gemini CLI (AfterTool)
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: message } }));
  } else {
    console.log(message);
  }
}

function runHook() {
  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return;
  }
  if (!payload || typeof payload !== "object") return;

  const alerts = [];
  for (const file of getEditedFiles(payload)) {
    const { warnings } = auditSingleFile(file);
    if (warnings.length > 0 && !checkLoopGuard(file)) alerts.push(formatAlert(file, warnings));
  }
  if (alerts.length > 0) sendHookFeedback(payload, alerts.join("\n"));
}

function formatAlert(filePath, warnings) {
  return `Klenvo Guardrail Alert in ${filePath}:\n` + warnings.map((w) => `  - ${w}`).join("\n");
}

function main() {
  if (targetArg && !fs.existsSync(targetArg)) {
    console.error(`Klenvo: path not found: ${targetArg}`);
    process.exit(2);
  }

  if (isScore) {
    const rootDir = path.resolve(targetArg || ".");
    const files = fs.statSync(rootDir).isDirectory() ? collectFilesRecursive(rootDir) : [rootDir];
    let totalFiles = 0;
    let skippedFiles = 0;
    let totalIssues = 0;

    for (const f of files) {
      const res = auditSingleFile(f);
      if (res.skipped) {
        skippedFiles += 1;
        continue;
      }
      totalFiles += 1;
      totalIssues += res.warnings.length;
    }

    if (totalFiles === 0) {
      console.log(`Klenvo Cleanliness Score: not available. No files to check (${skippedFiles} skipped).`);
      return;
    }

    const penalty = Math.min(100, Math.round((totalIssues / totalFiles) * 25));
    const score = Math.max(0, 100 - penalty);
    const grade = score >= 95 ? "A+" : score >= 85 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D";

    console.log(`Klenvo Cleanliness Score: ${score}/100 (Grade ${grade})`);
    console.log(`Checked ${totalFiles} file(s), skipped ${skippedFiles}, found ${totalIssues} guardrail issue(s).`);
    return;
  }

  if (targetArg && fs.statSync(targetArg).isDirectory()) {
    const rootDir = path.resolve(targetArg);
    const files = collectFilesRecursive(rootDir);
    let fixedCount = 0;
    let issueCount = 0;
    let skippedCount = 0;

    for (const f of files) {
      const res = auditSingleFile(f);
      if (res.skipped) skippedCount += 1;
      if (res.fixed) fixedCount += 1;
      issueCount += res.warnings.length;
      if (res.warnings.length > 0) {
        const alert = formatAlert(path.relative(rootDir, f), res.warnings);
        if (isStrict) console.error(alert);
        else console.log(alert);
      }
    }

    console.log(
      isFix
        ? `Klenvo Batch Fix complete: ${fixedCount} file(s) updated, ${issueCount} manual issue(s) remaining.`
        : `Klenvo Audit complete: checked ${files.length - skippedCount} file(s), skipped ${skippedCount}, found ${issueCount} guardrail issue(s).`
    );
    process.exitCode = isStrict && issueCount > 0 ? 1 : 0;
    return;
  }

  if (!targetArg) {
    if (!process.stdin.isTTY) runHook();
    return;
  }

  const { warnings } = auditSingleFile(targetArg);
  if (warnings.length === 0) return;

  const output = formatAlert(targetArg, warnings);
  if (isStrict) {
    console.error(output);
    process.exitCode = 1;
  } else {
    console.log(output);
  }
}

main();
