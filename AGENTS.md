# AGENTS.md

## Project
LocalLingo — Offline Translation and Intelligent Localization Engine for SolYield.

## Stack
- Vanilla HTML, CSS, JavaScript
- Vite 8.4.2
- Transformers.js 4.3.2 (`@huggingface/transformers`)
- ONNX Runtime Web

## Constraints
- All AI inference must run locally in the browser.
- No remote inference, paid APIs, or proprietary AI engines.
- Models and dependencies must permit commercial use and redistribution.
- All runtime and model assets must be available offline.
- Local server serves static assets only.
- Target hardware: Windows, 16 GB RAM, Intel Iris Xe.
- Use `npm.cmd` in PowerShell.

## Development Instructions
- Prioritize functionality, accuracy, and performance.
- Keep code modular and maintainable.
- Avoid unnecessary dependencies and subagents.
- Do not scan `node_modules` or model binaries unnecessarily.
- Verify functionality after every major change.
- Never fabricate test results.
- Keep responses concise: changes, results, and blockers.
