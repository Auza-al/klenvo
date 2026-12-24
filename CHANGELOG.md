# Changelog

## 1.1.4 - 2026-12-24

### Fixed
- The Claude manifest now points to the Klenvo icon, so the Claude directory can show it.

## 1.1.3 - 2026-12-16

### Changed
- The README lists what Klenvo runs, reads, and stores, with examples, troubleshooting, and a support link.
- The skill tells the agent to report Klenvo changes and to ask when a flagged value may be intentional.
- `/klenvo:fix` checks for uncommitted changes before it edits files.

## 1.1.2 - 2026-12-16

### Added
- Plugin icon for Claude and Codex.

## 1.1.1 - 2026-12-16

### Fixed
- `hardcoded-secret` detects camelCase and hyphenated names (`apiKey`, `accessToken`, `api-key`), client secrets, auth tokens, and values with dots or Base64 characters such as JWTs.
- `hardcoded-secret` no longer reports environment variable names used as values.
- The score and audit totals count only checked files. Skipped files, such as images and tests, no longer raise the score.

## 1.1.0 - 2026-12-16

### Added
- Automatic edit checks for Gemini CLI, GitHub Copilot CLI, and Windsurf.
- `--agents` option in the installer. By default it sets up only the agents it finds.
- The skill tells agents without hooks to run the audit themselves.

### Fixed
- Codex edits are checked: files are read from `apply_patch` input.
- The Codex marketplace entry includes the required install policy, and commands also work when Codex converts them to skills.
- Cursor alerts reach the agent through `postToolUse`. The old `afterFileEdit` entry is replaced.
- Hook alerts now reach Claude through `additionalContext`.
- Auditing a directory now checks its files, so `--strict .` fails when issues exist. A missing path exits with code 2.
- `fintech` detects Go-style fields (`Amount float64`).
- `iot` detects `new char[10]` and `String` variables with names longer than one letter.
- `hardcoded-secret` detects quoted JSON keys and unquoted values in `.env`, YAML, INI, and properties files. A `.env` ignored by git is not reported.
- Slow or invalid custom rules are skipped instead of hanging or crashing the hook.
- `--fix` keeps the original line endings and skips files that are not valid UTF-8.
- The installer works on Windows, keeps an invalid Cursor `hooks.json` unchanged, and reports failures.
- Commands installed outside the plugin point to the installed audit script.

### Changed
- `hooks/hooks.json` is no longer declared twice in `plugin.json`.
- CI also runs on Windows.
- README no longer claims unbounded `SELECT` or cross-file N+1 detection.
