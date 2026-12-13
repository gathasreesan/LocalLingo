# AGENTS.md

## Mandatory handover protocol — Codex and Antigravity
1. Before editing, read this file and [HANDOVER.md](HANDOVER.md). Only one coding agent may write at a time. If another agent is active, coordinate the transfer first.
2. Run `git status --short`. Preserve tracked, untracked and ignored local work. Never commit, push, revert, discard or overwrite existing work without permission.
3. Resume the documented checkpoint. Inspect relevant files and reconcile any drift. Do not repeat completed work or the whole audit.
4. Before starting a task, record the active agent, date, objective and next checkpoint in HANDOVER.md. Keep permanent instructions here current when architecture or rules change.
5. After each independently testable checkpoint, update HANDOVER.md with completed work, paths, commands, actual results, untested items, issues and the next action with acceptance criteria. Keep it short and replace obsolete state.
6. **Before quota runs low**, stop at a recoverable boundary. Record partial changes, failing or running checks, exact continuation steps and ownership transfer. Never wait for exhaustion. Do not report unfinished work as complete or invent results.
7. Reverse the roles on every transfer. Antigravity hands back to Codex and Codex hands back to Antigravity. Release the repository to the next writer after saving the handover.

## Project
LocalLingo — Offline, domain-aware translation and reusable proposal localization engine for SolYield.
SolYield AI Hackathon Challenge 1, Offline AI Translation & Intelligent Content Localization. See `starter-kit/README.txt` for the supplied brief. The scoring phases below are separate from the project's lettered milestones.

## Required Languages & Directions
- Languages: English (`en`), Malayalam (`ml`), Hindi (`hi`)
- Directions: `en-ml`, `ml-en`, `en-hi`, `hi-en`
- Also preserve `ml-hi` and `hi-ml`. Prioritize the four scored directions.

## Current architecture
- `index.html`, `src/main.js`, `src/app/state.js`, `src/styles.css` bootstrap five vanilla JS views under `src/views/`. Vite serves static assets and copies the starter kit and benchmark reports into `dist/`.
- **Translator** (`translatorView.js`) selects direction, engine and context, compares outputs, reviews edits and exports finalized JSON. `src/translator/engine.js` provides the reusable API, serializes inference and model changes, reuses shared bundles and publishes live status. Use both model families when reporting residency. Rendering without inference does not prove models are unloaded.
- **Proposal Studio** (`proposalView.js`) edits and reviews variants and regional dictionaries, previews and exports. `src/proposals/{templates,renderer,formatting}.js` separate generation and approval from deterministic rendering and calculations.
- **Glossary & Context** (`glossaryView.js`) edits terminology and category labels, approves dictionaries and imports/exports JSON. `src/localization/` handles protection, disambiguation, glossary matching, validation and risk. `regionalTerms.js` fills missing drafts and supplies proposal labels. Preserve user choices and exact technical terms.
- **Language Packs** (`packsView.js`) uses `src/packs/{catalog,manager}.js` and `public/packs/catalog.json` for local assets, checksums, activation, removal, shared references and persistence. The starter catalog is read-only.
- **Evaluation Dashboard** (`evaluationView.js`) displays saved reports from `benchmarks/`. `src/evaluation/{runner,metrics}.js` and `tests/` implement evaluation and regression checks. The stream helper shares `src/translator/sentences.js` with the engine. Hold unfinished tails until a confirmed boundary or end of input. Historical reports are not current test runs.

### Inference and review invariants
- `src/translator/modelRegistry.js` recommends IndicTrans2 INT8 for all six direct routes. Two shared 200M English/Indic bundles and one 320M Indic/Indic bundle use `indictransRunner.js`, `indicProcessor.js`, dual tokenizers, external ONNX data and local WASM. MarianMT uses four OPUS-MT models via Transformers.js and English pivot for regional pairs. Assets live in `public/models/` and `public/ort/`. Report actual engine, pivot and fallback. Never switch silently.
- Preserve sentence boundaries, protected spans and conditions. Reject incomplete generation or oversized segments. Validate raw context-off and enhanced output. Structural success never proves meaning. `src/localization/semanticRisk.js` calls `quantityRisk.js` for targeted change amounts, endpoints, limits and technical direction checks. Proposal review must cover current discrepancies as well as current content. Keep precautionary notices informational with required verification, suspected discrepancies amber and structural or critical failures red.
- Preserve source, generated text and reviewed edits separately. Revalidate edits without inference. Invalidate stale approval on source, output, context or protected-term changes. Block structural failures and pending review from finalized export. Keep explicit source fallback distinct.
- Regional proposals require separate dictionary approval, structural validation and explicit template review. Never auto-approve drafts. Persist variants and dictionaries independently via localStorage and JSON. Invalidate affected approvals on edits and refresh both workspaces. Changing customers requires a new preview, not new inference. Revalidate current approved inputs at export. Preserve manual edits and confirm conflicting replacements.

## Official Challenge Requirements

### Phase 1 (25 marks)
- Import supplied proposal and customer JSON.
- Translate static content and category labels.
- Preserve placeholders and canonical IDs.
- Edit, preview, export, and reopen translated templates and dictionaries separately.
- Reuse approved translations with different customer data without inference.
- Support conditional battery sections, repeating service rows, and discount/tax calculations.
- Preserve original data and manual edits.
- Format currency without conversion.
- Render saved proposals with the model unloaded.

### Phase 2 (50 marks)
- Arbitrary unseen short and multi-sentence text translation in all four directions (`en-ml`, `ml-en`, `en-hi`, `hi-en`).
- Editable solar/electrical, battery, service, billing, and general dictionaries.
- Context-on versus context-off comparison.
- Protect critical values, units, IDs, dates, names, negation, conditions, and energy-flow direction.
- Flag altered information and allow correction or explicit source fallback.
- Measure uncached end-to-end latency.

### Common Engineering (25 marks)
- Independently installable/removable Malayalam and Hindi packs (shared model weights allowed).
- Pack manifests with paths, dependencies, versions, sizes, SHA-256, and licences.
- Reusable translation API returning text, warnings, and metrics.
- Fully offline browser inference.
- Commercial use and closed-source redistribution permitted.
- Document React Native Android/iOS integration with Expo development builds and Hermes.

### Out of Scope
- No UI design marks. No chatbot, database, authentication, audio, or native mobile demo needed.

## Starter-Kit Schema & Rules (Verified)

### Official Schema
- **Templates (`starter-kit/templates/*.json`):** Five English templates (`annual_maintenance`, `asset_care`, `performance_service`, `safety_service`, `service_renewal`) sharing `schemaVersion: 1`, `templateId`, `sourceLocale: "en"`, `title`, `variables` (`type`: `literal | number | enum | date`, `source`, optional `dictionary`), and `blocks`:
  - `text`: `{ id, type, sourceText }`
  - `conditionalText`: `{ id, type, sourceText, visibleWhen: { field, equals } }` (renders only when customer field equals `equals`, e.g., `hasBattery === true`)
  - `serviceTable`: `{ id, type, sourceText, repeatFrom: "services", columns }` (`serviceId` enum, `quantity` number, `unitPrice` currency, `lineTotal` calculated currency)
  - `totals`: `{ id, type, labels: { subtotal, discount, tax, total } }`
- **Customers (`starter-kit/customers/customer_01..10.json`):** `{ schemaVersion, proposalId, customerId, customerName, siteId, plantCapacityKWp, plantCategory, mountingType, serviceFrequency, hasBattery, batteryCapacityKWh, currency ("INR" | "AUD"), discountPercent, taxPercent, validUntil, services: [{ serviceId, quantity, unitPrice }] }`.
- **Dictionaries (`starter-kit/dictionaries/`, `starter-kit/packs/<locale>/`):**
  - `categories.json`: `plantCategory`, `mountingType`, `serviceFrequency`, `serviceId`. Pack files (`ml`, `hi`) seed `plantCategory` only; remaining entries must be generated/edited locally.
  - `glossary.json`: `{ term, definition, preferredTranslations, preserveExact, domains }` across `solar`, `battery_management`, `service`, `billing`, `general`.
  - `context_examples.json`: Disambiguation guidance (`string`, `plant`, `charge`, `export`, `trip`, `generation`, `cell`).

### Calculation & Formatting Rules
- Exclude `battery_inspection` row from `services` whenever `hasBattery === false` (even if present in data).
- `lineTotal = round2(quantity * unitPrice)`
- `subtotal = sum(included lineTotals)`
- `discount = round2(subtotal * discountPercent / 100)`
- `tax = round2((subtotal - discount) * taxPercent / 100)`
- `total = round2(subtotal - discount + tax)` (consistent decimal rounding, half-up recommended).
- Format numbers, dates, and currency (`INR`, `AUD`) deterministically by locale **without** foreign-exchange conversion.

### Placeholder & Critical Information Protection
- Preserve `{{variable}}` placeholders verbatim in translated templates (word order may adapt to target grammar).
- Keep `literal` values (`customerName`, `proposalId`, `siteId`) unchanged; resolve `enum` via dictionary by canonical ID.
- In free-text translation, protect numbers, signs (`-2.5 kW`), units (`kW`, `kWp`, `kWh`, `%`), IDs (`INV-03`, `039`), dates, negation/prohibition, conditions, and energy-flow direction (`grid import` vs `grid export`). In optional chunk mode, buffer incomplete expressions (e.g., sentence-level) so protected values are never split or dropped.

### Translation Reuse & State Preservation
- Store approved template variants by `(templateId, sourceVersion/schemaVersion, locale)` separate from customer JSON; never overwrite manual edits.
- Reuse approved template + dictionary variants with any customer JSON without running model inference, and render saved proposals even when the model is unloaded.
- Preserve all original files under `starter-kit/` unmodified.

### Language Pack Requirements
- Implement `en` <-> `ml` and `en` <-> `hi` (`ta` and `sw` optional/not required).
- Maintain `public/packs/catalog.json` with real artifact paths, dependencies, versions, byte sizes, SHA-256 checksums, and commercial-compatible licences.
- Support local pack import, activation, and removal independently per locale; reuse shared Indic model weights without duplication; retain shared dependencies while still required by another active pack; preserve saved translations/dictionaries; emit explicit warnings when a required pack is missing (never call cloud APIs).

### Evaluation Constraints
- Use `en`, `ml`, and `hi` inputs only.
- **Strictly forbidden:** Never feed evaluation target translations (`T01..T05` parallel regional/English outputs) or `expectedChecks` from `starter-kit/evaluation/free_text_samples.json` into inference, nor hardcode translations.
- For `T04`, run the identical English text under `solar` context, `general` (`sewing instructions`) context, and no context.
- Report `en->ml`, `ml->en`, `en->hi`, `hi->en` separately with baseline (context-off) vs. customized (context-on) metrics on identical inputs.

## Historical model investigation (not the deployed inventory)
Use the current registry, catalog and lockfile for installed versions and sizes. Verify redistribution rights for every shipped artifact.
- **Primary candidate:** AI4Bharat IndicTrans2 distilled 200M (`ai4bharat/indictrans2-en-indic-dist-200M`, `ai4bharat/indictrans2-indic-en-dist-200M`, MIT license). No official ONNX exports; community INT8 ONNX exports (`hari31416/indictrans2-*-dist-200M-ONNX-int8`) are ~453 MB (`en-indic`) and ~320 MB (`indic-en`). Not natively supported in `@huggingface/transformers` 4.3.2 (`AutoModel` / `AutoTokenizer`): requires custom `onnxruntime-web` decoder loop, dual tokenizers (`tokenizer_src.json`, `tokenizer_tgt.json`), external `.onnx.data` handling, and JS port of `IndicProcessor` (script unification/Devanagari transliteration for `mal_Mlym`, punctuation/number/URL handling).
- **Fallback candidates:**
  - `facebook/nllb-200-distilled-600M` (`Xenova/nllb-200-distilled-600M`): **Rejected** — CC-BY-NC-4.0 (non-commercial).
  - `Helsinki-NLP/opus-mt-*` (Apache-2.0) via Transformers.js-compatible ONNX (`Xenova/opus-mt-en-hi`, `Xenova/opus-mt-hi-en`, `akm9191/opus-mt-en-ml-int8-onnx`, `akm9191/opus-mt-ml-en-int8-onnx`; ~85–150 MB each, MarianMT natively supported in Transformers.js 4.3.2).
  - `facebook/m2m100_418M` / `Xenova/m2m100_418M` (MIT license, ~615–640 MB quantized, natively supported in Transformers.js 4.3.2).
- **EN->ML Offline PoC Benchmark (Manual Test):** `akm9191/opus-mt-en-ml-int8-onnx` (`Apache-2.0`, ~81.3 MiB) running in-browser via `@huggingface/transformers` 4.3.2 WASM with external network blocked (`allowRemoteModels = false`): end-to-end latency `232.9 ms`, inference `232.7 ms`, with known solar terminology errors (expected without Phase 2 domain glossary/protection).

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
- Preserve safety guards and existing test assertions. Add targeted regression coverage. Avoid unrelated refactors, framework swaps, downloads and model changes. Never alter the starter kit or claim desktop timings as mobile results.

## Commands (PowerShell, repository root)
- Development and static preview: `npm.cmd run dev`, `npm.cmd run build`, `npm.cmd run preview`.
- Node suites: `npm.cmd run test:unit`, `npm.cmd run test:proposals`, `npm.cmd run test:packs`, `npm.cmd run test:eval`. Pack tests hash real assets.
- Rebuild before browser checks, which use Chrome and `dist/`. Run sequentially: `npm.cmd run test:regression` (six directions), `npm.cmd run test:e2e` (workspaces), `npm.cmd test` (offline checks only). Verify the final production build.
- `npm.cmd run benchmark` and `node tests/benchmark-indictrans2-6dir.mjs` write reports. Run only for intentional benchmark refreshes. After rebuilding, `npm.cmd run benchmark -- --chunks-only` refreshes just the optional stream evidence in the existing evaluation JSON and CSV. Keep the original suite timestamp and compare cold and reused sessions separately.
