---
name: klenvo
description: Design and engineering guardrails for UI, backend, database, game, embedded, payment, data, smart contract, and infrastructure code. Use when creating or changing such code, when a Klenvo Guardrail Alert appears, or when the user asks for a Klenvo audit, fix, or score.
---

# Klenvo — Zero-AI-Fingerprint Design & Engineering Guardrails

Klenvo eliminates generic "AI slop" in both visual interfaces and software architecture, replacing LLM clichés with human-crafted precision, clean separation of concerns, and domain-authentic execution.

## How to Apply These Guardrails
- **Match the project:** Apply the rules for the domain at hand, such as game, payment, embedded, Docker, or Solidity code. No configuration is needed.
- **User choices come first:** If the user or another active skill asks for a specific visual style, follow it. Protect intentional values that Klenvo would flag with `klenvo-ignore`.
- **Be open about changes:** In your summary, mention fixes you made because of a Klenvo alert and any `klenvo-ignore` comments you added. Ask the user when it is unclear whether a flagged value is intentional.

## Checking Edits in Any Agent
- **Automatic alerts:** Some agents run `audit-slop.mjs` after each edit and show "Klenvo Guardrail Alert". Fix the reported issues.
- **No automatic alerts:** After editing code or UI files, run the audit yourself with `node <audit-slop.mjs> <file or directory>` before finishing. The script is `hooks/audit-slop.mjs` in the plugin's root folder in a plugin install, or at `~/.klenvo/bin/audit-slop.mjs` after the installer. If neither exists, apply the rules below by hand.

---

## 1. Visual & UI Guardrails

### User Design Priority & Reference Fidelity
- **Follow Explicit User Designs 100%:** Whenever the user provides an explicit design reference—whether via text specs, Figma tokens, URLs, or attached screenshots/images ("build a site like this")—extract and follow the reference's exact color palette, layout, and typography 100%, even if the reference contains purple, indigo, or dark gradients.
- **Preserve Reference Tokens on Hook Alerts:** If `audit-slop.mjs` flags a color or shadow token extracted from the user's own design or visual reference, do NOT overwrite the user's intended palette—preserve it intact by adding a `klenvo-ignore` comment on that line (or `klenvo-ignore-start` / `klenvo-ignore-end` around the custom block).
- **Default Neutral Grounding:** Only apply Klenvo's neutral surface defaults when the user leaves visual styling open-ended without a visual reference.

### Grounded Surfaces & Restraint
- **Surfaces:** Use warm or crisp neutrals (`#FAF9F6`, `#FFFFFF`, `#F4F4F5`, `#111111`, `#18181B`) paired with **at most one** intentional brand accent color.
- **Forbidden Default Palettes:** Never default to indigo/purple/pink gradients (`from-indigo-500 via-purple-500 to-pink-500`), `#6366f1`, `#8b5cf6`, or `bg-slate-900` dark-mode clichés unless explicitly part of the user's brand/reference.
- **Borders Over Heavy Shadows:** Define card and container hierarchy with crisp `1px` borders (`border-zinc-200` / `border-zinc-800`) or subtle `shadow-xs`. Never stack `shadow-2xl` or `backdrop-blur-xl`.
- **Tabular Numerals:** Always apply `font-variant-numeric: tabular-nums` (`tabular-nums`) on financial figures, tables, prices, metrics, timers, and dashboards.
- **Vector Icons Over Emoji:** Never scatter Unicode emojis in production UI buttons, cards, or headings. Use clean SVG vector icons (e.g., Lucide, Heroicons, Phosphor).
- **Domain-Authentic Copy:** Never write generic LLM filler ("Unleash", "Seamlessly", "Elevate your workflow", "Revolutionize", "Next-gen", "John Doe", "Acme Corp"). Write grounded, factual copy tailored to the user's domain and locale.

---

## 2. Software Architecture & Engineering Guardrails

- **Clean Layer Separation:** Separate HTTP/UI handlers, business logic/services, and database repositories. Never embed raw SQL queries inside UI components or route handlers.
- **Eliminate N+1 Queries:** Never execute database or repository queries inside loops (`for`, `while`, `.map`, `.forEach`, `Enum.each`). Batch lookups using `WHERE IN`, `JOIN`, or DataLoader patterns.
- **Explicit Error Handling:** Never leave `catch {}`, `except: pass`, or ignored error returns empty. Log or propagate errors with actionable context.
- **Zero Hardcoded Secrets:** Never hardcode API keys, tokens, JWT secrets, or passwords in source files. Load credentials via environment variables.
- **Safe Monetary & Domain Types:** In financial logic, represent currency in integer minor units (cents/rupiah) or fixed-point `Decimal`—never IEEE-754 `float`/`double`.

---

## 3. Escape Hatches & Optional Configuration

- **Inline Suppression:** Add `// klenvo-ignore` (or `# klenvo-ignore`, `-- klenvo-ignore`, `/* klenvo-ignore */`) on any intentional line, or wrap blocks with `klenvo-ignore-start` and `klenvo-ignore-end`.
- **Optional `.klenvorc.json`:** Domain presets (`fintech`, `iot`, `gamedev`, `devops`, `data`, `web3`) are detected automatically, but projects can also pin `"presets"`, set `"autoDetect": false`, disable rules (`"disable": ["ai-colors"]`), or add custom regex rules (`"rules": [...]`).
