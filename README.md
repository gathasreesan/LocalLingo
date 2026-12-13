# LocalLingo

**Offline, domain-aware AI translation and reusable proposal localization platform for SolYield (English · Malayalam · Hindi).**

LocalLingo runs **100% locally in the browser** via WebAssembly (`onnxruntime-web` + `@huggingface/transformers`) with zero cloud inference, zero paid APIs, and full commercial redistribution compatibility (**MIT** and **Apache-2.0**). It combines INT8-quantized neural machine translation (**IndicTrans2** primary + **MarianMT/OPUS-MT** optional fallback) with domain glossaries, critical value protection, targeted semantic risk checks, human-in-the-loop review gates, independent language packs, and deterministic model-free proposal rendering.

---

## 1. Problem Addressed & Proposed Solution

Field solar, battery-management, service, and billing teams need localized technical instructions and customer proposals in **English (`en`)**, **Malayalam (`ml`)**, and **Hindi (`hi`)** in low-connectivity environments—without sending customer or engineering data to external APIs and without silently corrupting numbers (`-2.5 kW`, `125.4 kWh`, `20%`), equipment IDs (`INV-03`, `039`), placeholders (`{{proposalId}}`), negation, energy-flow direction (`grid export` vs. `grid import`), or quantitative change-vs-target semantics (`drop by 20%` vs. `drop to 20%`).

**LocalLingo solves this by separating neural drafting from deterministic safeguards and reuse:**
1. **Offline Browser Inference:** Quantized IndicTrans2 (200M/320M INT8) and optional MarianMT models execute locally in browser WASM (`env.allowRemoteModels = false`).
2. **Pre/Post-Inference Localization Pipeline:** Protects critical values, placeholders, units, dates, and IDs; disambiguates domain senses (`string` in solar vs. sewing); enforces editable 5-domain glossaries; and flags structural, negation, energy-flow, action/threshold reversal, and quantity-role (`by` vs. `to`, bounds, charge/discharge) risks for human sign-off.
3. **Inference-Free Proposal Reuse:** Approved regional templates and dictionaries persist in `localStorage` and JSON files, rendering customer-specific proposals across arbitrary customer records (`INR`/`AUD`, half-up rounding, conditional battery sections, `battery_inspection` row exclusion) with **zero AI model loaded**.

---

## 2. Five Workspaces

1. **Translator:** Side-by-side source and translated text across all 6 directions (`en↔ml`, `en↔hi`, `ml↔hi`), engine selector (`Auto`, `IndicTrans2`, `MarianMT`), 5-domain context & hint controls, side-by-side Context-OFF vs. Context-ON comparison, structural/semantic risk badges, non-destructive human review & explicit source fallback, latency telemetry, and gated JSON export.
2. **Proposal Studio:** Guided 7-stage localization workflow (`Select → Generate → Edit → Validate → Review → Approve → Render`) with inline regional dictionary review, placeholder validation, discrepancy-bound human review confirmation, deterministic business-document preview, customer switching without model inference, and stale-export protection.
3. **Glossary & Context Manager:** Searchable, domain-filtered (`solar`, `battery_management`, `service`, `billing`, `general`) terminology editor with Malayalam/Hindi preferred translations, exact-preservation toggles, category labels, context examples, JSON import/export, and automatic downstream approval invalidation on edits.
4. **Language Packs:** Independent `ml` and `hi` pack management cards (`ta` and `sw` extension hooks marked unsupported/uninstalled), separating required English-direction assets from optional MarianMT and `ml↔hi` regional bundles, distinguishing quick `HEAD` availability checks from full WebCrypto SHA-256 verification, supporting local manifest import, shared dependency ref-counting, session unloading, and state-only removal disclosure.
5. **Evaluation Dashboard:** Displays official 6-direction IndicTrans2 benchmark metrics (chrF++, glossary adherence, numeric/unit integrity, structural pass rate, negation/energy-flow consistency, cold/warm latency, distinguished JS heap & WASM linear memory), `T04` context disambiguation outputs, chunked streaming results, integrity failure filtering, live offline benchmark runner, and JSON/CSV export.

---

## 3. Architecture & Translation Pipeline

```text
Source Text / Template Block
  │
  ├─► [1] Sentence Framing (src/translator/sentences.js)
  │        Holds incomplete fragments/decimal numbers (e.g. "125.4 kWh") in chunked mode
  │
  ├─► [2] Language & Readiness Gate (src/packs/manager.js, src/localization/languageDetect.js)
  │        Verifies required locale pack & asset readiness; blocks remote fallback
  │
  ├─► [3] Protection & Disambiguation (src/localization/{protector,disambiguator}.js)
  │        Masks {{placeholders}}, URLs, dates, IDs, signed units, preserveExact terms;
  │        Applies English domain sense rewrites (solar vs. sewing vs. neutral)
  │
  ├─► [4] Offline Local Inference (src/translator/{engine,indictransRunner,indicProcessor}.js)
  │        • IndicTrans2 INT8 (onnxruntime-web WASM + dual tokenizers + IndicProcessor)
  │        • Optional MarianMT INT8 (@huggingface/transformers 4.3.2 WASM, EN pivot for ml↔hi)
  │        Serialized queue; auto-disposes inactive models; rejects truncated outputs
  │
  └─► [5] Restoration, Glossary & Semantic Risk (validator, glossaryMatcher, quantityRisk, semanticRisk)
           Restores protected tokens; repairs/verifies glossary; checks negation,
           energy-flow, action/threshold polarity, and quantity change-vs-target/bounds;
           Requires human approval before finalized export when risks/precautions exist.
```

---

## 4. Models, Provenance & Commercial Licensing

All shipped models and runtime dependencies use **MIT** or **Apache-2.0** licenses permitting commercial use and closed-source redistribution (non-commercial `nllb-200-distilled-600M` CC-BY-NC-4.0 was rejected). Full license texts and notices are packaged in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [MODELS.md](MODELS.md), and copied into `dist/` on build.

| Asset ID | Routes | Quantization & Size | Source Repository & Pinned 40-Char SHA | Upstream & License |
|---|---|---|---|---|
| `indictrans2-en-indic-int8` | `en-ml`, `en-hi` | INT8 ONNX (`295.0 MiB` / `309,347,210 B`) | `hari31416/indictrans2-en-indic-dist-200M-ONNX-int8` (`1eaa43a3fb76f382f1b22c76e56f6ab4926ad68b`) | `ai4bharat/indictrans2-en-indic-dist-200M` (**MIT**) |
| `indictrans2-indic-en-int8` | `ml-en`, `hi-en` | INT8 ONNX (`249.6 MiB` / `261,721,223 B`) | `hari31416/indictrans2-indic-en-dist-200M-ONNX-int8` (`a7ecdc0ba73148c6e1d051ca372332471d8aff4f`) | `ai4bharat/indictrans2-indic-en-dist-200M` (**MIT**) |
| `indictrans2-indic-indic-int8` | `ml-hi`, `hi-ml` (optional) | INT8 ONNX (`358.2 MiB` / `375,594,728 B`) | `hari31416/indictrans2-indic-indic-dist-320M-ONNX-int8` (`b04956dee2f2a3e06e44bf09f8d654a6b81af99a`) | `ai4bharat/indictrans2-indic-indic-dist-320M` (**MIT**) |
| `opus-mt-en-ml` | `en-ml` (optional) | Q8 ONNX (`81.3 MiB` / `85,287,685 B`) | `akm9191/opus-mt-en-ml-int8-onnx` (`f46c4b34a8b83c8e825de869de16e30fd1029a32`) | `Helsinki-NLP/opus-mt-en-ml` (**Apache-2.0**) |
| `opus-mt-ml-en` | `ml-en` (optional) | Q8 ONNX (`139.9 MiB` / `146,658,332 B`) | `akm9191/opus-mt-ml-en-int8-onnx` (`a4972fdae7bb7b5b9cbb5fae0d33a8fdb5bb46d9`) | `Helsinki-NLP/opus-mt-ml-en` (**Apache-2.0**) |
| `opus-mt-en-hi` | `en-hi` (optional) | Q8 ONNX (`111.3 MiB` / `116,669,074 B`) | `Xenova/opus-mt-en-hi` (`7aad72006a1588a9c3485ed6203aed99eebbc872`) | `Helsinki-NLP/opus-mt-en-hi` (**Apache-2.0**) |
| `opus-mt-hi-en` | `hi-en` (optional) | Q8 ONNX (`110.4 MiB` / `115,721,608 B`) | `Xenova/opus-mt-hi-en` (`99853100ed9d932987a6816e8cf7b1b6742a6116`) | `Helsinki-NLP/opus-mt-hi-en` (**Apache-2.0**) |
| `ort-wasm-runtime` | Shared WASM | `25.7 MiB` (`26,914,834 B`) | `onnxruntime-web@1.31.0-dev.20260914-8d85527a0` | Microsoft (**MIT**) |
| `@huggingface/transformers` | Tokenizers/Marian | JS package | `4.3.2` | Hugging Face (**Apache-2.0**) |

---

## 5. Offline Setup, Build & Verification Commands (Windows PowerShell)

**Prerequisites:** Node.js (tested on Node `v26.3.0`), Google Chrome (for browser E2E/regression/offline suites).

1. **Install npm dependencies:**
   ```powershell
   npm.cmd install
   ```
2. **Download pinned ONNX weights & copy local ORT WASM assets (initial online setup):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/download-models.ps1
   ```
   Verify all 70 runtime/model files offline against `public/packs/catalog.json` SHA-256 digests:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/download-models.ps1 -VerifyOnly
   ```
3. **Build production offline bundle (`dist/`):**
   ```powershell
   npm.cmd run build
   ```
4. **Serve offline static preview (no external network required after step 2):**
   ```powershell
   npm.cmd run preview
   ```
5. **Run verification suites (rebuild `dist/` before browser tests):**
   ```powershell
   npm.cmd run test:unit        # Localization, protection & Phase F2 semantic risk (21 tests)
   npm.cmd run test:proposals   # Proposal schema, formatting, calculations & review gates (7 tests)
   npm.cmd run test:packs       # Pack independence, HEAD vs SHA-256, progress, import & removal (9 tests)
   npm.cmd run test:eval        # Metrics, reference isolation & Phase F chunking (8 tests)
   npm.cmd run test:regression  # Headless Chrome 6-direction IndicTrans2 + MarianMT pivot
   npm.cmd run test:e2e         # Headless Chrome all 5 workspaces + Hindi T01 semantic gate
   npm.cmd test                 # Offline cold/warm 4-direction browser verification
   ```

---

## 6. Measured Benchmark Results & Methodology

- **Test Hardware & Runtime:** `13th Gen Intel(R) Core(TM) i7-1355U`, `12` logical cores, `15.72 GiB` RAM, `win32 10.0.26300 (x64)`, `HeadlessChrome/158.0.0.0`, single-threaded WASM execution against `dist/` with external network blocked (`0` external requests, `0` console errors).
- **Methodology:** `npm.cmd run benchmark` evaluates `starter-kit/evaluation/free_text_samples.json` (`T01–T05`), a `latencyProfile` of `5` distinct short + `2` multi-sentence unseen messages per mandatory direction, and `optional_chunks.json` across IndicTrans2 INT8, calling `engine.unloadAll()` before each `(direction, mode)` pass so `T01` measures cold init/total and warm runs report median & P95 end-to-end latency symmetrically. Reference texts are scored strictly post-inference.

### Six-Direction IndicTrans2 Results (`2026-12-13T11:37:14.893Z`, Baseline Context OFF → Enhanced Context ON)

| Direction | Model Bundle (Size) | Cold Init (Total) (ms) | Warm Median / P95 (ms) | Mean chrF++ | Glossary % | Numeric % | Structural Pass % |
|---|---|---|---|---|---|---|---|
| `en-ml` | `indictrans2-en-indic-int8` (`295.0 MiB`) | `12,206.4 (15,799.4)` → `9,201.5 (12,366.4)` | `2,374.0 / 2,853.8` → `2,237.8 / 2,442.7` | `55.1` → `57.3` | `29.2%` → `70.8%` | `24.0%` → `100%` | `20%` → `100%` |
| `ml-en` | `indictrans2-indic-en-int8` (`249.6 MiB`) | `7,475.7 (9,066.9)` → `6,519.5 (8,105.9)` | `1,535.1 / 1,843.5` → `1,334.3 / 1,846.4` | `68.1` → `65.6` | `100%` → `100%` | `65.3%` → `100%` | `40%` → `100%` |
| `en-hi` | `indictrans2-en-indic-int8` (`295.0 MiB`) | `9,179.2 (11,665.2)` → `9,198.6 (11,227.5)` | `1,997.6 / 2,570.9` → `1,760.5 / 2,208.6` | `47.7` → `57.3` | `16.7%` → `58.3%` | `24.0%` → `100%` | `20%` → `100%` |
| `hi-en` | `indictrans2-indic-en-int8` (`249.6 MiB`) | `6,820.3 (8,164.8)` → `6,915.1 (8,230.2)` | `1,404.6 / 1,629.4` → `1,284.5 / 1,535.4` | `67.1` → `66.9` | `55.6%` → `55.6%` | `65.3%` → `100%` | `40%` → `100%` |
| `ml-hi` | `indictrans2-indic-indic-int8` (`358.2 MiB`) | `11,225.8 (14,552.1)` → `11,682.5 (13,970.6)` | `2,213.6 / 2,973.5` → `1,930.4 / 2,900.7` | `43.2` → `49.4` | `16.7%` → `83.3%` | `38.7%` → `100%` | `20%` → `100%` |
| `hi-ml` | `indictrans2-indic-indic-int8` (`358.2 MiB`) | `11,063.3 (14,297.1)` → `9,710.4 (12,697.0)` | `2,290.1 / 2,814.2` → `2,170.9 / 2,434.0` | `53.2` → `59.1` | `11.1%` → `55.6%` | `45.3%` → `100%` | `20%` → `100%` |

- **Mandatory Latency Profile (`5` short + `2` multi-sentence unseen inputs per direction, uncached warm):** `en-ml` median `610.6 ms` / P95 `3,567.2 ms` (`7/7` valid); `ml-en` median `668.3 ms` / P95 `1,828.5 ms` (`7/7` valid); `en-hi` median `1,207.4 ms` / P95 `3,221.1 ms` (`6/7` valid — `M2` negation/date check flagged); `hi-en` median `624.8 ms` / P95 `1,893.3 ms` (`7/7` valid).
- **Negation & Energy-Flow Consistency:** `100%` across all 6 `T01–T05` directions. Phase F2 quantity checks flag `hi-en` `T01` enhanced `"drop to 20%"` (`Check change amount (by) versus target (to) for 20%`).
- **Chunked Streaming (`optional_chunks.json`):** `en-ml` (`3` segments, first segment `11,533.7 ms`, cold total `12,365.5 ms` incl. `11,155.3 ms` load, `100%` numeric & signed units, `0` warnings) and `en-hi` (`3` segments, first segment `403.2 ms`, reused total `1,460.1 ms`, `100%` numeric & signed units, `0` warnings).
- **Distinguished Memory Measurements:**
  - **JavaScript Heap (`CDP Runtime.getHeapUsage`):** `4.61 MiB` (`4,836,980 B`) idle → `70.90 MiB` (`74,346,112 B`) peak (`51.46 MiB` / `53,957,892 B` post-`unloadAll()`).
  - **WASM Linear Memory (`WebAssembly.Memory` hook):** `0 B` idle → `511.1 MiB` (`535,953,408 B`) for 200M bundles → `607.50 MiB` (`637,009,920 B`) peak for 320M bundle (retained by Emscripten WASM heap post-`unloadAll()`).
  - **OS Process Memory:** Unavailable under Windows sandbox restrictions (CIM/process-tree inspection blocked).
- **Trade-Offs & Historical Note:** In `ml-en` and `hi-en`, `chrF++` dips slightly in Enhanced mode because exact token preservation alters surrounding phrasing relative to the illustrative `T01–T05` strings. The supplementary 3-sample cross-engine report (`benchmarks/indictrans2-vs-marianmt-6dir.json`) is a historical pre-Phase F2 artifact.

---

## 7. Proposed Mobile Integration Architecture (React Native / Expo / Hermes)

> **Status:** **Proposed integration architecture only — NOT implemented or benchmarked.** Desktop WASM measurements above must not be claimed as mobile performance.

- **Target Stack:** React Native (Android & iOS) using **Expo Development Builds** (`expo-dev-client` + `expo prebuild`) and the **Hermes** JavaScript engine. (Standard Expo Go cannot load custom native ONNX Runtime modules.)
- **Inference & Tokenizer Layer:** Replace `onnxruntime-web` in `indictransRunner.js` with `onnxruntime-react-native` (**MIT**, NNAPI on Android, CoreML/CPU on iOS) and load `tokenizer_src.json` / `tokenizer_tgt.json` via a lightweight native or pure-JS Unigram/SentencePiece tokenizer.
- **Reusable Core Logic (Hermes-Compatible):** `src/localization/`, `src/proposals/` (with Hermes `Intl` enabled for `en-IN`, `ml-IN`, `hi-IN`), `src/packs/`, and `src/translator/indicProcessor.js` are dependency-free JS. Replace WebCrypto `crypto.subtle` with `expo-crypto` and `fetch`/`localStorage` with `expo-file-system` / `MMKV`.
- **Offline Storage & Memory Lifecycle:** Bundle or side-load the ~250–358 MiB INT8 weights into `FileSystem.documentDirectory`, verify SHA-256 against `catalog.json`, and enforce `autoDisposeInactive: true` so at most one model bundle is resident at a time.

---

## 8. Known Limitations, Packaging & AI Disclosure

- **Known Technical Limitations:**
  - Rule-based semantic checks (`quantityRisk.js`, `semanticRisk.js`) can miss unusual grammar, reordered repeated quantities, implicit relationships, or recipient/action drift (and `en-hi` unseen `M2` triggered a structural warning); human native-language verification remains mandatory for safety-critical text.
  - Sentences exceeding model encoder token limits are blocked (`TranslationLimitError`) and must be split into shorter sentences.
  - Pack removal clears `localStorage` registration and releases active ONNX sessions while static hosted files on disk remain available for offline reinstall.
  - `T01–T05` native-speaker human review has not yet been recorded in-repo, and `"C:\Users\gatha\LocalLingo\problem statement.pdf"` serves as the 3-page hackathon submission guide (no separate 5-page/17-section Challenge 01 spec file exists beyond `starter-kit/README.txt`).
- **Submission Packaging Strategy (<= 100 MB `Source_Code.zip`, Custom Models = No):**
  - **Custom Models (`Custom_Models.zip`):** **Not required** — LocalLingo uses existing public INT8-quantized weights unmodified (exact HF commit URLs in [MODELS.md](MODELS.md) and [public/packs/catalog.json](public/packs/catalog.json)).
  - **Source Submission (`Source_Code.zip <= 100 MB`):** Exclude `*.onnx`, `*.onnx.data`, `*.wasm`, `public/ort/`, `node_modules/`, `dist/`, AND `public/models/**/tokenizer*.json` (~111 MB, fetched automatically by `scripts/download-models.ps1`). Keep source code, tests, `examples/`, `benchmarks/`, `starter-kit/`, licenses, and the tiny `opus-mt-{en-ml,ml-en}/{generation_config.json,tokenizer_config.json}` fallback configs (~2 MB total).
  - **Offline Demo Bundle (`dist/`, ~1.49 GB):** Self-contained static bundle including compiled app, ORT WASM, all 7 quantized models, `starter-kit/`, `benchmarks/`, `THIRD_PARTY_NOTICES.md`, `MODELS.md`, and `APACHE-2.0-TRANSFORMERS-LICENSE.txt`.
- **AI-Assisted Development Disclosure:** Built with AI coding/evaluation assistance (Codex and Antigravity) across architecture, implementation, testing, and audit verification; all runtime inference executes strictly offline via local open-source models.

---

## 9. Repository Structure

```text
├── index.html                   # Enterprise shell & sidebar layout
├── package.json / lock          # Dependencies (@huggingface/transformers, onnxruntime-web, vite)
├── vite.config.js               # Static serving & dist/ packaging (starter-kit, benchmarks, notices)
├── MODELS.md                    # Model provenance, pinned 40-char SHAs, hardware/latency & RN plan
├── THIRD_PARTY_NOTICES.md       # MIT & Apache-2.0 redistribution notices & full license texts
├── FINAL_AUDIT.md               # Phase G/H compliance audit report
├── scripts/download-models.ps1  # Pinned 7-bundle + WASM downloader & SHA-256 verifier
├── public/
│   ├── packs/catalog.json       # Pack manifests, dependencies, sizes & SHA-256 digests
│   ├── models/                  # 7 local INT8 model bundles + LICENSE files
│   └── ort/                     # Local onnxruntime-web WASM/MJS runtime
├── starter-kit/                 # Unmodified official templates, customers, dictionaries & eval texts
├── benchmarks/                  # Measured 6-dir evaluation JSON/CSV & historical comparison report
├── src/
│   ├── app/                     # App state & SVG icon registry
│   ├── translator/              # Engine lifecycle, IndicTrans2 runner, IndicProcessor, sentences
│   ├── localization/            # Protector, disambiguator, glossary matcher, validator, quantity/semantic risk
│   ├── proposals/               # Template localization, deterministic formatting & inference-free renderer
│   ├── packs/                   # Pack catalog & lifecycle/verification manager
│   ├── evaluation/              # Benchmark runner & chrF++/structural metrics
│   └── views/                   # 5 workspaces (Translator, Proposal Studio, Glossary, Packs, Evaluation)
└── tests/                       # Node unit/proposal/pack/eval suites + Chrome E2E/regression/offline scripts
```
