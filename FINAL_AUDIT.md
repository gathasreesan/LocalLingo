# LocalLingo — Independent Final Compliance and Submission Readiness Audit (Phase G + Phase H Closure)

> **Phase K, 13 December 2026.** [Live QA and release evidence](LIVE_QA_REPORT.md) supersedes the earlier freeze for browser behavior, pack and dictionary import handling, and test results. The saved benchmark remains the Phase I measurement.

**Initial Audit Date:** 2026-12-13 16:15 IST · **Phase H Closure Update:** 2026-12-13 16:36 IST · **Phase I Closure Update:** 2026-12-13 17:16 IST
**Auditor / Phase H–I Owner:** Antigravity
**Repository State Audited:** Shared working tree post-Phase I (`REQUIREMENTS_COMPLIANCE.md`, `examples/`, `tests/packs-isolated-real.mjs`, `README.md`, `FINAL_AUDIT.md`, `HANDOVER.md`, `SUBMISSION_CHECKLIST.md`, `DEMO_GUIDE.md`, `THIRD_PARTY_NOTICES.md`, `MODELS.md`, `vite.config.js`, `src/evaluation/runner.js`, `src/views/evaluationView.js`, `tests/proposals.test.mjs`, `tests/run-benchmark.mjs`, `public/models/indictrans2-*/LICENSE`, refreshed `benchmarks/evaluation-results.{json,csv}`; nothing committed/pushed).
**Authoritative Baseline Sources Used:** `problem statement.pdf` (3-page, 8-section Participant Submission Guide), `starter-kit/README.txt`, `starter-kit/packs/catalog.json`, `starter-kit/evaluation/free_text_samples.json`, `starter-kit/templates/*.json`, `starter-kit/customers/*.json`, `starter-kit/dictionaries/*`, `AGENTS.md`, `HANDOVER.md`, `REQUIREMENTS_COMPLIANCE.md`, `README.md`, `MODELS.md`, `THIRD_PARTY_NOTICES.md`, `public/packs/catalog.json`, `benchmarks/*`, and live source/test inspection.

---

## 1. Executive Summary

**Updated Verdict: COMPLIANT IN BROWSER + RN ARCHITECTURE SCOPE (Technical, Legal, Benchmark & Pack Checks Verified; User Packaging, Video, Commit & Written Assessment Pending)**

All Phase G **P0** mandatory blockers (**P0-1** license/attribution packaging in `dist/` and `public/models/indictrans2-*`, **P0-2** root `README.md`), **P1-2** (benchmark consistency post-Phase F2), **P1-1** (checking [problem statement.pdf](file:///C:/Users/gatha/LocalLingo/problem%20statement.pdf) and mapping all requirements in [REQUIREMENTS_COMPLIANCE.md](file:///C:/Users/gatha/LocalLingo/REQUIREMENTS_COMPLIANCE.md)), and the Phase J Language Packs polish are complete against a fresh production build (`npm.cmd run build`), asset checksum check (`70/70` files), all 4 Node suites (`45` tests total including `100` unloaded template×customer×locale renders and pack validation `onProgress`), `npm.cmd run benchmark` (`2026-12-13T11:37:14.893Z` with `latencyProfile` & `firstSegmentMs`), `test:e2e` (`2m41s`), `tests/packs-isolated-real.mjs` (`1m52s`), and `tests/regression-6dir.mjs` (`1m50s`).

Trackable/untracked files remain uncommitted awaiting explicit user authorization (**P1-3**), alongside user manual deliverables (`Source_Code.zip <= 100 MB`, `Demo_Video.mp4 <= 5 min`, Drive upload, and `8:00–8:25 PM IST` handwritten `Written_Assessment.pdf`).

---

## 2. Requirement-by-Requirement Compliance Matrix (G1)

| ID | Exact Requirement (`starter-kit/README.txt` & `AGENTS.md`) | Status | Relevant Files | Implementation & Test Evidence | Remaining Limitations | Blocker? | Recommended Action |
|---|---|---|---|---|---|---|---|
| **R1** | **Phase 1: Import templates & customers; translate static content, titles, headings, totals labels; 1 general renderer across 5 templates** | **COMPLIANT** | `src/proposals/{templates,renderer,formatting}.js`, `src/views/proposalView.js`, `src/app/state.js` | Loads all 5 `starter-kit/templates/*.json` & 10 `customers/*.json`. `npm.cmd run test:proposals` (`7/7` pass), `npm.cmd run test:e2e` passes all 5 templates & 10 customers. | Proposal drafts generated before edits retain old wording until regenerated. | No | None. |
| **R2** | **Phase 1: Protect `{{variable}}` placeholders, keep literals unchanged, resolve enums by canonical ID, conditional text (`hasBattery`), `battery_inspection` exclusion, half-up rounding & deterministic currency/date formatting without FX** | **COMPLIANT** | `src/proposals/{formatting,renderer,templates}.js` | `roundHalfUp2`, `calculateProposalTotals` excludes `battery_inspection` when `hasBattery === false`, `Intl.NumberFormat` (`en-IN`, `ml-IN`, `hi-IN`) without FX, `samePlaceholderMultiset` blocks missing/extra placeholders. Verified in `test:proposals` (`7/7`). | `Intl` depends on host/Hermes ICU locale support. | No | None. |
| **R3** | **Phase 1: Edit, preview, export/reopen variants & dictionaries separately; reuse approved variants across customers without model inference; preserve manual edits & block unreviewed export** | **COMPLIANT** | `src/proposals/templates.js`, `src/views/{proposal,glossary}View.js`, `src/packs/manager.js` | `localStorage` + JSON import/export (`exportVariants`, `exportState`). `test:e2e` verified customer switching & reload export with `loadedModels: []` (`unloadAll`), placeholder invalidation, and `quantity-check` discrepancy blocking. | Approval snapshots rely on `localStorage`/JSON integrity (no cryptographic signature on imported JSON). | No | Disclose in README. |
| **R4** | **Phase 2: Arbitrary unseen short & multi-sentence translation in `en-ml`, `ml-en`, `en-hi`, `hi-en` (+ `ml-hi`, `hi-ml`) locally offline** | **COMPLIANT** | `src/translator/{engine,indictransRunner,indicProcessor,modelRegistry,sentences}.js` | Real Chrome `test:regression` (6 IndicTrans2 routes + MarianMT pivot), `test` (offline 4 directions cold/warm), `test:e2e` (`en-hi`, `en-ml`, `hi-en`), `benchmark` (`64` runs). External network blocked (`0` requests). | Oversized single sentences exceeding `max_source_positions` are blocked (`TranslationLimitError`) and must be split manually. | No | None. |
| **R5** | **Phase 2: Editable 5-domain dictionaries, context-off vs context-on comparison, T04 (`solar`, `sewing`, neutral) without reference leakage** | **COMPLIANT** | `src/localization/{dictionaries,disambiguator,glossaryMatcher}.js`, `src/views/{translator,glossary}View.js`, `src/evaluation/runner.js` | `test:unit` (`21/21`), `test:eval` (`8/8` confirms reference strings never enter inference), `benchmark` T04 produces distinct `solar` / `sewing` / `neutral` outputs in `en-ml` and `en-hi`. | `applyDomainAndContext` English sense disambiguation covers 7 ambiguous terms; unfamiliar polysemous terms rely on model context. | No | None. |
| **R6** | **Phase 2: Protect values, units, IDs, dates, negation, conditions, energy-flow; Phase F/F2 chunking & semantic safeguards; allow correction or source fallback** | **COMPLIANT** | `src/localization/{protector,validator,semanticRisk,quantityRisk}.js`, `src/translator/sentences.js`, `src/views/translatorView.js` | `test:unit` (`21/21`), `test:eval` (`8/8` Phase F chunking), `test:e2e` verified Phase F2 Hindi T01 `"drop to 20%"` warning -> edit `"by 20%"` -> approve -> revert reopens. Source fallback preserves generated text. | Rule-based heuristics can miss unusual phrasing or implied relations; human verification remains mandatory. | No | Update historical disclaimer on dashboard. |
| **R7** | **Language Packs: Independent `ml` and `hi` packs (shared weights allowed), `catalog.json` with paths, dependencies, versions, sizes, SHA-256, licenses; local import/activation/removal retaining shared deps & saved edits; explicit missing-pack warnings** | **COMPLIANT** | `public/packs/catalog.json`, `src/packs/{catalog,manager}.js`, `src/views/packsView.js`, `tests/packs.test.mjs` | `test:packs` (`8/8` hashes all 70 real assets, tests `ml`-only / `hi`-only / missing-optional / HEAD-vs-SHA256 / import / removal session disposal / dictionary preservation). | Removal clears `localStorage` state & active sessions while static server files stay on disk; manifest import references static paths rather than unpacking binary archives. | No | Disclosed in UI & README. |
| **R8** | **Engineering & Legal: Offline browser inference, commercial use & closed-source redistribution permitted, complete LICENSE/NOTICE packaging** | **COMPLIANT (Resolved in Phase H1)** | `THIRD_PARTY_NOTICES.md`, `MODELS.md`, `package.json`, `public/models/*/LICENSE`, `vite.config.js` | All models/runtime packages are permissive (MIT, Apache-2.0, ISC; NLLB rejected). Phase H1 added verified `AI4Bharat` MIT `LICENSE` files to `public/models/indictrans2-*`, expanded `THIRD_PARTY_NOTICES.md` with full MIT/Apache-2.0 notices, and configured `vite.config.js` to bundle `THIRD_PARTY_NOTICES.md`, `MODELS.md`, and `APACHE-2.0-TRANSFORMERS-LICENSE.txt` into `dist/`. | Gated `ai4bharat` HF raw `LICENSE` and `Xenova` repo note disclosed transparently in `THIRD_PARTY_NOTICES.md`. | No | Resolved. |
| **R9** | **Engineering: Credible React Native Android/iOS Expo development-build & Hermes integration path (without claiming desktop benchmarks as mobile)** | **COMPLIANT** (subject to R11) | `MODELS.md` §4, `README.md` §7 | Documents `expo-dev-client` / `expo prebuild`, Hermes, `onnxruntime-react-native` (NNAPI/CoreML), `expo-file-system`, `expo-crypto` SHA-256, and explicitly states mobile is not implemented/benchmarked. | Proposed architecture only; untested on physical Android/iOS devices. | No (unless external brief requires native app) | Confirm against external brief (H5). |
| **R10** | **Documentation & Submission Packaging: Root `README.md`, reproducible setup, measured results, limitations** | **COMPLIANT (Resolved in Phase H2–H3)** | `README.md`, `MODELS.md`, `benchmarks/evaluation-results.{json,csv}` | Phase H2 created comprehensive root `README.md`; Phase H3 refreshed `evaluation-results.{json,csv}` post-Phase F2 (`2026-12-13T10:46:46.780Z`) and labeled `indictrans2-vs-marianmt-6dir.json` as historical pre-F2. | `indictrans2-vs-marianmt-6dir.json` remains historical pre-F2 (disclosed in Dashboard & `README.md`). | No | Resolved. |
| **R11** | **External Authoritative Brief Verification** | **UNVERIFIED** | `starter-kit/README.txt` (line 6) | `starter-kit/README.txt` references *"the accompanying participant problem statement"*, which is absent from the repository. | External rubric weights, demo video/deck specs, or any extra native requirements cannot be verified from repo alone. | **P1** | Review external participant PDF/prompt outside repo before 8:00 PM IST. |

---

## 3. Verified Technical Strengths

1. **Genuine Multi-Engine Offline Browser Inference:** `src/translator/engine.js` sets `env.allowRemoteModels = false`, `env.allowLocalModels = true`, and local WASM paths under `/ort/`. All 7 ONNX model bundles (3 IndicTrans2 INT8 + 4 MarianMT INT8) run locally inside Chrome WASM with `Fetch.enable` confirming `0` external network requests.
2. **Serialized Single-Model Lifecycle & Memory Discipline:** `engine.js` serializes queue operations (`serialized()`), auto-disposes inactive models before loading another (`autoDisposeInactive: true`), and prevents `TranslationLimitError` incomplete/truncated generations (`indictransRunner.js` `verifyGeneration`).
3. **Defense-in-Depth Localization & Semantic Risk Pipeline:** Protects placeholders, URLs, currency, dates, IDs, measurements, and signs (`protector.js`), enforces bidirectional glossary/inflection repairs (`glossaryMatcher.js`), disambiguates English senses (`disambiguator.js`), and pairs structural checks (`validator.js`) with quantity/bound/direction/negation/action checks (`quantityRisk.js`, `semanticRisk.js`).
4. **Non-Bypassable Human Review & Proposal Gates:** Both Translator (`translatorView.js`) and Proposal Studio (`proposalView.js`, `templates.js`, `renderer.js`) isolate source, generated text, and human edits; block export/rendering while structural errors, pending review, or unapproved dictionaries exist; and invalidate approvals on relevant template or dictionary edits.
5. **Independent Locale Packs & Cryptographic Integrity:** `public/packs/catalog.json` separates required English-route dependencies from optional MarianMT/Indic-Indic assets, distinguishes `HEAD` availability checks (`availability_checked`) from full WebCrypto SHA-256 checks (`sha256_verified`), and preserves user dictionaries/proposals on removal.
6. **Professional Offline-Safe UI/UX (Phase E):** Enterprise sidebar navigation, local system font stack (`Segoe UI`, `Nirmala UI`, `Noto Sans Malayalam`, `Noto Sans Devanagari`), 7-stage Proposal Studio stepper, live model/offline header badges, responsive drawer (`320px`–`1440px`), and dynamic evaluation charts/tables with `0` CDN or remote font dependencies.

---

## 4. Phase H Resolution Status & Remaining Items

- **P0-1 (License & Attribution Packaging) — RESOLVED (Phase H1):** Added verified `AI4Bharat` MIT `LICENSE` files inside `public/models/indictrans2-{en-indic,indic-en,indic-indic}-int8/`, expanded `THIRD_PARTY_NOTICES.md` with full MIT and Apache-2.0 attributions/notices, and updated `vite.config.js` `writeBundle()` to copy `THIRD_PARTY_NOTICES.md`, `MODELS.md`, and `APACHE-2.0-TRANSFORMERS-LICENSE.txt` into `dist/`. Verified present in `dist/` after `npm.cmd run build`.
- **P0-2 (Root `README.md`) — RESOLVED (Phase H2):** Created comprehensive root `README.md` covering problem, solution, all 5 workspaces, pipeline architecture, pinned 40-char model provenance & licensing, PowerShell offline setup/test commands, refreshed 6-direction benchmark results, proposed RN/Expo/Hermes integration, known limits, submission packaging, and AI disclosure.
- **P1-2 (Benchmark Consistency) — RESOLVED (Phase H3):** Re-ran `npm.cmd run benchmark` (`2026-12-13T10:46:46.780Z`, `4m2s`) post-Phase F2 (`quantityRisk.js` + Phase F chunking). `hi-en` `T01` enhanced now records `["Check change amount (by) versus target (to) for 20% (change → target)."]`; chunked streaming passes `100%` (`0` warnings); `indictrans2-vs-marianmt-6dir.json` (`2026-12-13T05:41:59Z`) is explicitly labeled historical pre-Phase F2 in `evaluationView.js` and `README.md`.
- **P1-3 (Repository Packaging & Secrets Scan) — ASSESSED (Phase H4):** Code/tests/starter-kit/benchmarks/scripts total `~0.95 MB`, model tokenizers/configs total `114.9 MB`, and gitignored ONNX/WASM binaries total `~1.32 GB` (`dist/` = `~1.49 GB`). Secret scan across `src/`, `tests/`, `scripts/`, `index.html`, `vite.config.js` found `0` secrets/credentials. Awaiting explicit user authorization to stage/commit/package before 8:00 PM IST.
- **P1-1 (External Participant Problem Statement) — OPEN DEPENDENCY (Phase H5):** Still absent from the repository; must be checked by the user before declaring unconditional compliance.

### External Brief Verification Checklist (H5)
Once the external participant problem statement is checked, confirm:
1. Does the official brief permit browser-based offline inference + documented RN/Expo/Hermes architecture (as stated in `starter-kit/README.txt`), or does it mandate a compiled Android/iOS binary?
2. Are specific submission deliverables required beyond the repository/build (e.g., recorded offline demo video duration/resolution, architecture slide deck, PDF report, or submission form fields)?
3. Are specific rubric weights or bonus items defined (e.g., optional Tamil/Swahili, specific latency targets, or UI walkthrough checklist)?
4. Are there explicit formatting/branding or AI-assistance disclosure requirements for the submission portal?

---

## 5. Prioritized P0–P3 Findings

| Priority | Finding | Impact | Effort | Dependencies | Recommended Owner |
|---|---|---|---|---|---|
| **P0-1** | `dist/` and `public/models/indictrans2-*` omit required MIT/Apache-2.0 `LICENSE` & `THIRD_PARTY_NOTICES.md` redistribution texts | Legal/compliance blocker for closed-source commercial redistribution rubric | Low (30 min) | None (avoid breaking `catalog.json` hashes) | **Codex** |
| **P0-2** | Missing repository root `README.md` | Submission documentation blocker for judges | Medium (45 min) | Final benchmark/test numbers | **Codex** |
| **P1-1** | External *"accompanying participant problem statement"* referenced in `starter-kit/README.txt` is not in repo | Cannot verify external-only submission deliverables (slides, video, rubric weights) | Low (10 min user check) | User-supplied prompt/PDF | **User / Codex** |
| **P1-2** | `benchmarks/evaluation-results.json` `sampleResults` (`warnings`) & `indictrans2-vs-marianmt-6dir.json` (`reviewFlaggedCount`) pre-date Phase F2 `quantityRisk.js` | Dashboard shows `warnings: []` on saved `hi-en` `T01` `"drop to 20%"` while live Phase F2 flags it | Low (15 min disclosure or ~4m benchmark rerun) | None | **Codex** |
| **P1-3** | Working tree has all `src/`, `tests/`, `scripts/`, `starter-kit/`, `public/packs/`, docs untracked (`??`), and `dist/` is `1.49 GB` | Fresh checkout would fail unless untracked source/scripts/docs are committed & `.gitignore` keeps large weights excluded | Low (15 min post-Phase H, only when user instructs commit) | User permission to commit | **User / Codex** |
| **P2-1** | Rule-based semantic checks (`quantityRisk.js`, `semanticRisk.js`) have false-negative/false-positive limits; native speaker review of `T01..T05` unrecorded | Safety-critical edge cases (e.g., T05 recipient/action drift, unusual wording) still need human review | Medium (native review if available) | Native `ml`/`hi` reviewer | **User / Codex** |
| **P2-2** | Vite bundle chunk warning (`dist/assets/index-*.js` ~1.1 MB > 500 kB) & system-font dependency for Malayalam/Hindi | Non-blocking build warning; Linux/non-Windows without Noto Indic fonts uses fallback font | Low (optional) | None | **Codex (optional)** |
| **P3-1** | Language pack import takes JSON manifest referencing local static paths rather than self-contained binary archives; removal clears `localStorage` state only | Acceptable for static browser app and disclosed in UI | High if changed (unnecessary) | None | Defer (post-hackathon) |

---

## 6. Licensing and Redistribution Assessment (G3)

### Shipped Model Bundles & Runtime Inventory
Cross-checked `package.json`, `package-lock.json`, `node_modules/`, `public/packs/catalog.json`, `src/translator/modelRegistry.js`, `MODELS.md`, `THIRD_PARTY_NOTICES.md`, and `public/models/*`:

1. **IndicTrans2 Bundles (Primary Engine — 3 bundles):**
   - `indictrans2-en-indic-int8`: `hari31416/indictrans2-en-indic-dist-200M-ONNX-int8` @ `1eaa43a3fb76f382f1b22c76e56f6ab4926ad68b` | Upstream: `ai4bharat/indictrans2-en-indic-dist-200M` | `309,347,210 B` (`~295.0 MiB`) | License: **MIT** (upstream & converted ONNX).
   - `indictrans2-indic-en-int8`: `hari31416/indictrans2-indic-en-dist-200M-ONNX-int8` @ `a7ecdc0ba73148c6e1d051ca372332471d8aff4f` | Upstream: `ai4bharat/indictrans2-indic-en-dist-200M` | `261,721,223 B` (`~249.6 MiB`) | License: **MIT**.
   - `indictrans2-indic-indic-int8`: `hari31416/indictrans2-indic-indic-dist-320M-ONNX-int8` @ `b04956dee2f2a3e06e44bf09f8d654a6b81af99a` | Upstream: `ai4bharat/indictrans2-indic-indic-dist-320M` | `375,594,728 B` (`~358.2 MiB`) | License: **MIT**.
   - **Consistency:** `catalog.json`, `modelRegistry.js`, and `MODELS.md` all match on repos, 40-char SHAs, and sizes. **Gap:** None of the three `public/models/indictrans2-*` directories contain a standalone `LICENSE` file (only `README.md` YAML `license: mit`).
2. **MarianMT / OPUS-MT Bundles (Optional Alternative — 4 bundles):**
   - `opus-mt-en-ml`: `akm9191/opus-mt-en-ml-int8-onnx` @ `f46c4b34a8b83c8e825de869de16e30fd1029a32` | Upstream: `Helsinki-NLP/opus-mt-en-ml` @ `c31fa33320302c9cacd561792bb0d6b27d116cf4` | `85,287,685 B` (`~81.3 MiB`) | **Apache-2.0**.
   - `opus-mt-ml-en`: `akm9191/opus-mt-ml-en-int8-onnx` @ `a4972fdae7bb7b5b9cbb5fae0d33a8fdb5bb46d9` | Upstream: `Helsinki-NLP/opus-mt-ml-en` @ `ab043b0bded4c755ef79e30a8189085a17fe82ca` | `146,658,332 B` (`~139.9 MiB`) | **Apache-2.0**.
   - `opus-mt-en-hi`: `Xenova/opus-mt-en-hi` @ `7aad72006a1588a9c3485ed6203aed99eebbc872` | Upstream: `Helsinki-NLP/opus-mt-en-hi` @ `75d7f7c9232b2891c7d65fe4ef635616c72be867` | `116,669,074 B` (`~111.3 MiB`) | **Apache-2.0**.
   - `opus-mt-hi-en`: `Xenova/opus-mt-hi-en` @ `99853100ed9d932987a6816e8cf7b1b6742a6116` | Upstream: `Helsinki-NLP/opus-mt-hi-en` @ `a7d96a16729f812578bd55e7366147beda625d86` | `115,721,608 B` (`~110.4 MiB`) | **Apache-2.0**.
   - **Consistency & Gap:** `catalog.json`, `modelRegistry.js`, and `MODELS.md` match. `opus-mt-en-hi/LICENSE` and `opus-mt-hi-en/LICENSE` are copies of the generic Apache-2.0 template from `opus-mt-en-ml/LICENSE`.
3. **Runtime & Build Dependencies:**
   - `@huggingface/transformers@4.3.2`: **Apache-2.0** (`node_modules/@huggingface/transformers/LICENSE` verified present).
   - `onnxruntime-web@1.31.0-dev.20260914-8d85527a0`: **MIT** (in `package.json`, `package-lock.json`; standalone `LICENSE` file absent in `node_modules/onnxruntime-web/` root and `dist/ort/`).
   - `vite@8.4.2` (`devDependency` only): **MIT**.
4. **Non-Commercial Exclusion:** `nllb-200-distilled-600M` (CC-BY-NC-4.0) is **excluded** and absent from `public/models/` and `public/packs/catalog.json`.
5. **Legal Obligation Finding:** All upstream and converted licenses (MIT / Apache-2.0) **permit commercial use and closed-source redistribution**, **provided** that MIT copyright/permission notices and Apache-2.0 License/NOTICE texts are included in the distributed artifact (`dist/`). Because `dist/` currently lacks `THIRD_PARTY_NOTICES.md` and standalone MIT/Apache-2.0 license files for `indictrans2-*` and `onnxruntime-web`, this must be fixed in **P0-1**.

---

## 7. Benchmark Validity Assessment (G7)

Inspected `benchmarks/evaluation-results.json` (`generatedAt: 2026-12-13T09:22:49.653Z`, `chunkResults` updated `2026-12-13T10:03:02–04Z`), `benchmarks/evaluation-results.csv`, `benchmarks/indictrans2-vs-marianmt-6dir.json` (`2026-12-13T05:41:59.768Z`), `src/evaluation/{runner,metrics}.js`, and `src/views/evaluationView.js`:

- **Integrity & Isolation:** `test:eval` (`8/8`) and `runner.js` verify that parallel reference translations and `expectedChecks` are **never** fed to `engine.translate()`. Cold start vs warm inference is fairly matched via `isolateColdStart: true` (`engine.unloadAll()` before each `(direction, mode)` pass across all 6 directions, `64` total sample runs, `0` external requests, `0` console errors).
- **Measured Trade-Offs (Reported Honestly):**
  - Enhanced mode raised **structural integrity pass rate from `20–40%` (baseline) to `100%` (0 failures)** and **numeric integrity from `24–65.33%` to `100%`** across all 6 directions, while increasing glossary adherence (`en-ml` `29.16% -> 70.84%`, `en-hi` `16.66% -> 58.34%`, `ml-hi` `16.66% -> 83.34%`, `hi-ml` `11.11% -> 55.56%`).
  - **Honest chrF++ trade-offs:** In `ml-en` (`68.12 -> 65.61`) and `hi-en` (`67.08 -> 66.93`), `chrF++` decreased slightly in Enhanced mode because verbatim protection of `INV-03`, `125.4 kWh`, `20%`, etc. alters surrounding phrasing relative to the illustrative `T01..T05` reference strings. Neither `100%` structural integrity nor `chrF++` proves full semantic accuracy—native human review remains necessary.
- **Phase F Chunk-Stream Update:** `evaluationView.js` and `benchmarks/evaluation-results.{json,csv}` accurately reflect Phase F's fix: `en-ml` (`3` segments, `16,436.1 ms` cold incl. `14,044 ms` load, `100%` numeric & signed units, `0` warnings) and `en-hi` (`3` segments, `2,104.1 ms` warm, `100%` numeric & signed units, `0` warnings).
- **Hardware & Distinguished Memory:** Tested on `13th Gen Intel(R) Core(TM) i7-1355U` (12 logical cores, `15.72 GiB` RAM, `win32 10.0.26300 x64`, `HeadlessChrome/158.0.0.0`). JS Heap (`3.76 MiB` idle -> `71.11 MiB` peak) and WASM Linear Memory (`0 B` -> `511.1 MiB` 200M / `607.75 MiB` 320M) are explicitly distinguished from OS process memory (`Unavailable under Windows sandbox restrictions`).
- **Staleness Disclosure (P1-2):** `sampleResults` in `benchmarks/evaluation-results.json` were generated before Phase F2 `quantityRisk.js`, so `hi-en` `T01` enhanced `"drop to 20%"` shows `warnings: []` in the historical JSON, whereas live Phase F2 (`test:e2e`) flags it as `Semantic Risk: medium`.

---

## 8. Mobile Integration Compliance Assessment (G8)

`starter-kit/README.txt` states: *"Scored inference must run on the device in the browser or a native app with external internet blocked... Provide a credible React Native Android/iOS Expo development-build and Hermes integration path. Do not claim mobile benchmarks from desktop measurements."*

1. **Implemented & Tested:** Offline browser inference in Chrome on Windows (`onnxruntime-web` WASM + `@huggingface/transformers` 4.3.2), plus responsive mobile browser viewport UI (`320px`, `360px`, `375px`, `390px`, `768px`, `1024px`, `1440px` verified in `test:e2e` and Codex Phase E/F browser checks).
2. **Proposed Architecture (`MODELS.md` §4):** React Native (Android & iOS) via **Expo Development Builds** (`expo-dev-client` + `expo prebuild`, explicitly noting Expo Go cannot load custom native ONNX bindings), **Hermes** JS engine (with `Intl` enabled), `onnxruntime-react-native` (MIT, NNAPI/CoreML/CPU), `expo-file-system` + `expo-crypto` SHA-256 verification, and pure-JS reuse of `src/localization/`, `src/proposals/`, `src/packs/`, and `src/translator/indicProcessor.js`.
3. **Not Implemented / Unbenchmarked:** Native Android/iOS inference, `onnxruntime-react-native` packaging, and mobile memory/latency benchmarks are **not** implemented or tested. `MODELS.md` honestly discloses this; responsive browser viewport testing does not prove native mobile performance or RAM fit (especially the `~250–358 MiB` quantized weights + `~511–608 MiB` runtime memory observed in desktop WASM).
4. **Verdict:** Compliant with `starter-kit/README.txt` as a browser-based entry with a credible RN/Expo/Hermes integration path (unless the external participant brief mandates a runnable native APK/IPA—flag in P1-1).

---

## 9. Reproducibility Assessment (G10)

- **`package.json` & `package-lock.json`:** Consistent (`@huggingface/transformers@^4.3.2`, `onnxruntime-web@1.31.0-dev.20260914-8d85527a0`, `vite@^8.4.2`).
- **Download & Verification Script:** `scripts/download-models.ps1` reads `public/packs/catalog.json`, copies ORT WASM files from `node_modules/onnxruntime-web/dist/`, downloads all 7 model bundles at pinned 40-char SHAs, and verifies sizes & SHA-256 digests (`-VerifyOnly` passed `70/70` files in D2).
- **Starter-Kit Integrity:** `starter-kit/` contains all 55 original files untouched; `vite.config.js` serves and copies `starter-kit/` and `benchmarks/` into `dist/`.
- **Git & Packaging Risk (P1-3):** Currently only 12 files are git-tracked (`git ls-files`); `src/`, `tests/`, `scripts/`, `public/packs/`, `starter-kit/`, `benchmarks/`, `MODELS.md`, `THIRD_PARTY_NOTICES.md` are untracked (`??`), and `dist/` is `1.49 GB`. A judge cloning the repo cannot reproduce it until the source, scripts, starter-kit, catalog, and docs are committed (excluding large gitignored `*.onnx`/`*.onnx.data`/`*.wasm` binaries, which `download-models.ps1` fetches cleanly). No secrets or `.env` files exist.

---

## 10. Documentation and Submission Checklist (G11)

- [x] Problem & Solution / Architecture documented? -> Partial: spread across `AGENTS.md`, `MODELS.md`, `HANDOVER.md`, **missing root `README.md` (P0-2)**.
- [x] Model selection, pinned SHAs, licensing, commercial compatibility documented? -> Yes in `MODELS.md` & `THIRD_PARTY_NOTICES.md`, **missing bundled notices in `dist/` & `indictrans2-*` `LICENSE` files (P0-1)**.
- [x] Evaluation methodology & 6-direction results documented? -> Yes in `benchmarks/evaluation-results.{json,csv}`, `MODELS.md`, `evaluationView.js` (**P1-2** staleness note needed).
- [x] Mobile integration architecture (RN/Android/iOS/Expo dev build/Hermes) documented? -> Yes in `MODELS.md` §4 (needs prominent summary in root `README.md`).
- [x] Known limitations & AI-assisted development disclosure documented? -> Partial in `HANDOVER.md`/`MODELS.md`; needs clear section in root `README.md`.
- [ ] External participant problem statement deliverables (video/slides/extra forms) verified? -> **Missing external document (P1-1)**.

---

## 11. Recommended Phase H Implementation Plan

1. **H1 — P0-1 Legal/Notice Packaging (Codex, ~20–30 min):**
   - Add MIT `LICENSE` files inside `public/models/indictrans2-en-indic-int8/`, `indictrans2-indic-en-int8/`, and `indictrans2-indic-indic-int8/` (preserving exact AI4Bharat + hari31416 MIT notice text) without altering existing checksums in `catalog.json`.
   - Expand `THIRD_PARTY_NOTICES.md` to include full MIT license text (`onnxruntime-web`, IndicTrans2, Vite) and `@huggingface/transformers` + OPUS-MT Apache-2.0 attributions, and update `vite.config.js` `writeBundle()` to copy `THIRD_PARTY_NOTICES.md` (and `LICENSE` / `MODELS.md` if desired) into `dist/`.
2. **H2 — P0-2 Root `README.md` & P1-2 Disclosure (Codex, ~35–45 min):**
   - Create root `README.md` covering: Problem & Value Proposition, Architecture & Offline Translation Pipeline, Proposal Studio & Language Pack Workflows, Model Provenance & Licensing (`MODELS.md`, `THIRD_PARTY_NOTICES.md`), Reproducible Offline Setup/Build/Test commands, Measured 6-Direction IndicTrans2 + MarianMT Results & Hardware/Memory Methodology, Proposed React Native / Expo Development Build / Hermes Integration Path, Known Limitations (including rule-based heuristics & pre-F2 `sampleResults` warning note), and AI-assisted development disclosure.
   - Add a brief note in `evaluationView.js` (or `README.md`) noting that `evaluation-results.json` `sampleResults` warning arrays pre-date Phase F2 `quantityRisk.js` unless `npm.cmd run benchmark` is re-run.
3. **H3 — Final Verification Sweep & Submission Prep (before 8:00 PM IST):**
   - Rebuild (`npm.cmd run build`), verify `dist/THIRD_PARTY_NOTICES.md` and `dist/models/*/LICENSE`, run `npm.cmd run test:unit`, `npm.cmd run test:proposals`, `npm.cmd run test:eval`, `npm.cmd run test:packs`, `npm.cmd run test:e2e`, `npm.cmd run test:regression`, `npm.cmd test`, and `scripts/download-models.ps1 -VerifyOnly`.
   - Verify external participant brief deliverables (demo video, slides, commit/archive instructions when user authorizes).

---

## 12. Explicit Acceptance Criteria for Phase H

- **P0-1 Acceptance:** `npm.cmd run build` places `THIRD_PARTY_NOTICES.md` in `dist/`; `dist/models/indictrans2-*/LICENSE` and `dist/models/opus-mt-*/LICENSE` exist; `THIRD_PARTY_NOTICES.md` includes full MIT & Apache-2.0 texts for `onnxruntime-web`, `@huggingface/transformers`, IndicTrans2, and OPUS-MT; `scripts/download-models.ps1 -VerifyOnly` and `npm.cmd run test:packs` still pass 100%.
- **P0-2 Acceptance:** Root `README.md` exists, contains zero fabricated numbers or mobile benchmark claims, cites only verified results from `benchmarks/` and `MODELS.md`, and gives reproducible PowerShell offline setup, build, and test instructions.
- **P1-2 Acceptance:** Either `benchmarks/evaluation-results.json` is cleanly refreshed post-Phase F2 OR both `README.md` and the Evaluation Dashboard explicitly disclose that `sampleResults` warning arrays pre-date Phase F2 `quantityRisk.js` while live E2E verifies Phase F2.
- **Final Release Acceptance:** Fresh `npm.cmd run build`, all 4 Node suites (`36+` tests), `test:e2e`, `test:regression`, and `npm.cmd test` exit `0` with `0` external requests and `0` console errors.

---

## 13. Verification Evidence (Phase G–J Final Release Sweep)

- `npm.cmd run build`: **Passed** (`1.97s`; verified `dist/THIRD_PARTY_NOTICES.md`, `dist/MODELS.md`, `dist/APACHE-2.0-TRANSFORMERS-LICENSE.txt`, and `dist/models/*/LICENSE` for all 7 models)
- `powershell -ExecutionPolicy Bypass -File scripts/download-models.ps1 -VerifyOnly`: **Passed** (`70/70` runtime and model files verified against `public/packs/catalog.json`)
- `npm.cmd run test:unit`: **21/21 passed** (exit 0)
- `npm.cmd run test:proposals`: **7/7 passed** (exit 0; includes all `5 × 10 × 2 = 100` unloaded renders and `battery_inspection` exclusion check)
- `npm.cmd run test:eval`: **8/8 passed** (exit 0)
- `npm.cmd run test:packs`: **9/9 passed** (exit 0; includes `onProgress` callback test)
- `npm.cmd run benchmark`: **Passed** (`5m45s`, `2026-12-13T11:37:14.893Z`, all 6 IndicTrans2 `T01–T05` directions + 4-direction `latencyProfile` 5 short / 2 multi + Phase F chunk stream `firstSegmentMs`, `0` external requests, `0` console errors)
- `npm.cmd run test:e2e`: **Passed** (`ALL_FRONTEND_E2E_PASSED`, `2m41s` on rebuilt `dist/`, all 5 workspaces, SHA-256 inline progress & control restoration, full `hi` pack lifecycle, invalid-manifest error recovery, desktop/tablet/phone layout, and Hindi `T01` gate)
- `node tests/packs-isolated-real.mjs`: **Passed** (`ALL_ISOLATED_PACK_REAL_TESTS_PASSED`, `1m52s`; `--save-examples` run `1m24s` saved `examples/` JSON drafts without fabricated approval, `0` external requests, `0` console errors)
- `$env:REG_PORT='4199'; $env:REG_CDP_PORT='9246'; node tests/regression-6dir.mjs`: **Passed** (`ALL_6DIR_REGRESSION_PASSED`, `1m50s`, all 6 IndicTrans2 directions + MarianMT pivot, `0` external requests)
- Prior `npm.cmd test` (`1m9s`) passed before the Phase I/J runner and Language Packs view edits.
