# Klenvo

Klenvo gives AI coding agents real-time design and software engineering guardrails across Web, Mobile, Desktop, Backend, GameDev, 3D, Embedded IoT, Fintech, Data, Web3, and DevOps workflows. Eliminate AI visual fingerprints, enforce grounded neutral surfaces, apply tabular numeric alignment, separate architectural layers, and write domain-accurate copy without generic LLM clichés. Automatically detect N+1 database queries inside loops, swallowed error handlers, hardcoded credentials, floating-point monetary arithmetic, microcontroller heap allocations, and per-frame game loop bottlenecks, with zero manual configuration required.

Audits, fixes, and scores run locally on Node.js with no external dependencies. Klenvo makes no network requests and collects no telemetry. See [What Klenvo Runs and Stores](#what-klenvo-runs-and-stores).

## Examples

Ask your agent:

- **Build with the guardrails:** "Build a pricing page for my accounting app." The agent follows the Klenvo skill and receives an alert if an edit adds a default purple gradient, placeholder copy, or a heavy shadow.
- **Audit a project:** `/klenvo:audit`, or "Run the Klenvo audit on `src/` and fix the issues it reports."
- **Check a score:** `/klenvo:score`, or "What is the Klenvo score of this repository, and what should I improve first?"
- **Check payment code:** "Review `payments.ts` with Klenvo." It reports floating-point money fields and hardcoded credentials.

An alert looks like this:

```text
Klenvo Guardrail Alert in src/Hero.tsx:
  - [heavy-elevation] Heavy AI-template shadow/glassmorphism detected. Use crisp 1px borders or subtle shadow-xs.
```

## What Klenvo Runs and Stores

**After each file edit**, the plugin hook runs `hooks/audit-slop.mjs` with Node.js. The script:

- Reads the edited file and the nearest `.klenvorc.json` in its folder or a parent folder.
- Runs `git check-ignore` only when it finds a possible credential in an `.env` file, to see whether Git ignores that file.
- Writes a small counter file, `klenvo-loop-<hash>.json`, to the system temporary folder. It holds a count and a time, and it stops repeated alerts for the same file.
- Returns the file path and the rule messages to your agent. A credential alert never includes the credential.

The hook does not change your files. Files change only when you run `--fix` or `/klenvo:fix`, or when your agent edits them in response to an alert.

**The optional installer** (`scripts/install.mjs`) runs only when you start it. It copies files to `~/.klenvo`, `~/.agents/skills/klenvo`, `~/.claude/skills/klenvo`, and `~/.claude/commands/klenvo`, and adds one hook entry to the settings of each supported agent it finds (Cursor, Gemini CLI, GitHub Copilot CLI, and Windsurf).

**Privacy:** Klenvo sends no data to its developer or any other server. Your agent handles the alerts under its own privacy policy.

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

## Automatic Domain Detection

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

## Troubleshooting

- **No alerts appear:** Check that `node --version` prints 20 or newer, then restart your agent. In Codex, review and trust the hook first.
- **Alerts stop for one file:** After two alerts for the same file, Klenvo stays quiet until 60 seconds pass without another one.
- **An alert is wrong:** Add `klenvo-ignore` to the line, or turn the rule off in `.klenvorc.json`. Klenvo matches text patterns, so false positives and missed issues are possible.
- **`--fix` changed a brand color:** Restore the file from Git, then protect the line with `klenvo-ignore`. Commit your work before you run `--fix`.
- **A file is never checked:** Klenvo skips images, fonts, test files, lockfiles, binary files, and files over 1 MB.

## Support

Report bugs, false positives, and security concerns in [GitHub Issues](https://github.com/Auza-al/klenvo/issues). Do not include real credentials.

## CLI Usage

```bash
node hooks/audit-slop.mjs .            # list issues
node hooks/audit-slop.mjs --score .
node hooks/audit-slop.mjs --fix .
node hooks/audit-slop.mjs --strict .   # exit code 1 when issues are found
node --test
```
