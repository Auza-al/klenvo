---
description: Calculate the Klenvo Cleanliness Score (0-100) for the current repository.
---

Run `node "${CLAUDE_PLUGIN_ROOT}/hooks/audit-slop.mjs" --score .` and present the repository cleanliness score, grade, and top improvement opportunities.

If that script path does not resolve, use `hooks/audit-slop.mjs` in the root of the Klenvo plugin folder that contains this file.
