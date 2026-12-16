---
description: Automatically fix safe AI slop patterns (colors, heavy shadows) across the repository.
---

This command edits files in place. First check for uncommitted changes and, if there are any, ask the user whether to continue. Ask before replacing colors that look like an intentional brand palette.

Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/audit-slop.mjs" --fix .` in the project root, summarize which files were updated, and resolve any remaining manual guardrail alerts.

If that script path does not resolve, use `hooks/audit-slop.mjs` in the root of the Klenvo plugin folder that contains this file.
