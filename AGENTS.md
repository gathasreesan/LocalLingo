# AGENTS.md

## Project
LocalLingo — Offline, domain-aware translation and reusable proposal localization engine for SolYield.

## Required Languages & Directions
- Languages: English (`en`), Malayalam (`ml`), Hindi (`hi`)
- Directions: `en-ml`, `ml-en`, `en-hi`, `hi-en`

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
- Complete `packs/catalog.json` with real artifact paths, dependencies, versions, byte sizes, SHA-256 checksums, and commercial-compatible licences.
- Support local pack import, activation, and removal independently per locale; reuse shared Indic model weights without duplication; retain shared dependencies while still required by another active pack; preserve saved translations/dictionaries; emit explicit warnings when a required pack is missing (never call cloud APIs).

### Evaluation Constraints
- Use `en`, `ml`, and `hi` inputs only.
- **Strictly forbidden:** Never feed evaluation target translations (`T01..T05` parallel regional/English outputs) or `expectedChecks` from `starter-kit/evaluation/free_text_samples.json` into inference, nor hardcode translations.
- For `T04`, run the identical English text under `solar` context, `general` (`sewing instructions`) context, and no context.
- Report `en->ml`, `ml->en`, `en->hi`, `hi->en` separately with baseline (context-off) vs. customized (context-on) metrics on identical inputs.

## Model Investigation Findings (Verified)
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
