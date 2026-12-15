---
description: Run Klenvo guardrail audit across the current project and fix all detected AI slop.
---

Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/audit-slop.mjs" .` in the project root (replace `.` with a file or directory to narrow the audit), list the reported Klenvo guardrail issues, and refactor the code so it passes cleanly with zero AI fingerprints.

If that script path does not resolve, use `hooks/audit-slop.mjs` in the root of the Klenvo plugin folder that contains this file.
