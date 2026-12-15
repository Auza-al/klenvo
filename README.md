# Klenvo

Klenvo gives AI coding agents real-time design and software engineering guardrails across Web, Mobile, Desktop, Backend, GameDev, 3D, Embedded IoT, Fintech, Data, Web3, and DevOps workflows. Eliminate AI visual fingerprints, enforce grounded neutral surfaces, apply tabular numeric alignment, separate architectural layers, and write domain-accurate copy without generic LLM clichés. Automatically detect N+1 database queries inside loops, swallowed error handlers, hardcoded credentials, floating-point monetary arithmetic, microcontroller heap allocations, and per-frame game loop bottlenecks, with zero manual configuration required.

All code audits, pattern replacements, and repository scoring execute locally on Node.js with zero external dependencies. No source code, prompts, or repository telemetry are ever transmitted to external servers.

## Supported Agents

The audit script needs Node.js 20 or newer.

| Agent | Skill | Automatic check after each edit | Install with |
| --- | --- | --- | --- |
| Claude Code | Yes | Yes | Plugin |
| OpenAI Codex | Yes | Yes, after you review and trust the hook | Plugin |
| Cursor | Yes | Yes | Installer |
| Gemini CLI | Yes | Yes | Installer |
| GitHub Copilot CLI | Yes | Yes | Installer |
| Windsurf (Cascade) | No | Yes | Installer |
| Devin Desktop, Antigravity, OpenCode | Yes | No, the skill tells the agent to run the audit | Installer |
| Any other agent | If it reads `~/.agents/skills` | No | Installer, or run the CLI in a pre-commit hook or CI |

## Installation

### Option 1: One-Click Plugin Add (Claude Desktop/Code & OpenAI Codex — No Terminal Required)

**Claude Desktop / Claude Code:**
1. Open **Plugins** in Claude Desktop (or run `/plugin marketplace add Auza-al/klenvo` in Claude Code).
2. Add the GitHub repository URL: `https://github.com/Auza-al/klenvo`.
3. Click **Add** on the **Klenvo** plugin card.

Or run this in Claude Code 2.1.275 or later:

```text
/plugin install klenvo --marketplace Auza-al/klenvo
```

**OpenAI Codex Desktop / Codex CLI:**
1. Open **Plugins** in the Codex App (or run `/plugins` in Codex CLI and add `Auza-al/klenvo`).
2. Click **Add** on the **Klenvo** plugin card.
3. Review and trust the Klenvo hook when Codex asks. Until then, Codex skips it.

Or run:

```bash
codex plugin marketplace add Auza-al/klenvo
codex plugin add klenvo@klenvo-marketplace
```

### Option 2: Installer (Cursor, Gemini CLI, GitHub Copilot CLI, Windsurf, and Others)

**macOS / Linux:**
```bash
git clone https://github.com/Auza-al/klenvo.git
cd klenvo && chmod +x scripts/*.sh && ./scripts/install.sh
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/Auza-al/klenvo.git
cd klenvo; .\scripts\install.ps1
```

If PowerShell blocks the script, run `node scripts/install.mjs` instead. Both scripts call this same installer.

The installer copies the skill to `~/.agents/skills` and `~/.claude/skills`, adds the Claude commands, and adds the edit check to each supported agent it finds. Other settings in those files are kept. To choose the agents yourself:

```bash
node scripts/install.mjs --agents=cursor,gemini,copilot,windsurf
```

### Any Other Agent

Run the audit from a pre-commit hook or CI. It exits with code 1 when it finds issues:

```bash
node ~/.klenvo/bin/audit-slop.mjs --strict .
```

## Zero-Config Autonomous Domain Detection

Klenvo automatically detects your project domain from file extensions and code patterns without requiring `.klenvorc.json`:
* **`fintech`**: Flags floating-point types on monetary fields (`amount`, `price`, `balance`) and reminds mutation endpoints to enforce `Idempotency-Key`.
* **`iot`**: Flags dynamic heap allocation (`malloc`, `new`, `String`, `Vec::new`) and blocking `delay()` calls inside microcontroller `loop()` functions.
* **`gamedev`**: Flags per-frame object allocations (`new Vector3`, `new Raycaster`) and uncached scene lookups (`GetComponent`, `GameObject.Find`) inside `Update()`, `Tick()`, `_process()`, or `requestAnimationFrame()`.
* **`devops`**: Flags `curl | bash`, `chmod 777`, and unpinned `:latest` container base images.
* **`data`**: Flags hardcoded local machine paths in file I/O and unseeded `train_test_split()` calls.
* **`web3`**: Flags `tx.origin` authorization checks and floating Solidity compiler pragmas (`^`, `~`, `>=`).

## Configuration and Suppression

Add `klenvo-ignore` to keep an intentional line, or wrap a block:

```js
const brand = "#123456"; // klenvo-ignore

// klenvo-ignore-start
const theme = loadBrandTheme();
// klenvo-ignore-end
```

A comment line that contains only `klenvo-ignore` skips the next line.

An optional `.klenvorc.json` in the project root (or any parent folder) changes the rules:

```json
{
  "presets": ["fintech"],
  "autoDetect": true,
  "disable": ["emoji-spam"],
  "rules": [
    {
      "id": "no-console",
      "pattern": "console\\.log\\(",
      "flags": "m",
      "message": "Use the project logger."
    }
  ]
}
```

A custom rule that is invalid or runs longer than 100 ms is skipped for that run.

## CLI Usage

```bash
node hooks/audit-slop.mjs .            # list issues
node hooks/audit-slop.mjs --score .
node hooks/audit-slop.mjs --fix .
node hooks/audit-slop.mjs --strict .   # exit code 1 when issues are found
node --test
```
