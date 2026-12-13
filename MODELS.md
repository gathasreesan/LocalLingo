# LocalLingo Model, Runtime & Mobile Delivery Specification

LocalLingo runs **100% offline browser inference** using INT8-quantized **IndicTrans2** (primary, MIT) and **MarianMT / OPUS-MT** (optional fallback/alternative, Apache-2.0) models via `onnxruntime-web` WASM and `@huggingface/transformers`. All shipped models and runtime dependencies permit commercial use and closed-source redistribution (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

Large binary weights (`*.onnx`, `*.onnx.data`, `*.wasm`) are excluded from Git and verified against exact byte sizes and SHA-256 digests in [public/packs/catalog.json](public/packs/catalog.json) (70 tracked runtime + model files).

## 1. Model Provenance & Pinned Revisions

### Primary Engine: IndicTrans2 INT8 (Default for all 6 routes)

| Asset ID | Routes | Local Path | Source ONNX Repo & Revision | Direct Download Base URL | Upstream Repo | Licence | Bundle Size |
|---|---|---|---|---|---|---|---|
| `indictrans2-en-indic-int8` | `en-ml`, `en-hi` | `public/models/indictrans2-en-indic-int8/` | `hari31416/indictrans2-en-indic-dist-200M-ONNX-int8` (`1eaa43a3fb76f382f1b22c76e56f6ab4926ad68b`) | `https://huggingface.co/hari31416/indictrans2-en-indic-dist-200M-ONNX-int8/resolve/1eaa43a3fb76f382f1b22c76e56f6ab4926ad68b/` | `ai4bharat/indictrans2-en-indic-dist-200M` | MIT | 309,347,210 B (~295.0 MiB) |
| `indictrans2-indic-en-int8` | `ml-en`, `hi-en` | `public/models/indictrans2-indic-en-int8/` | `hari31416/indictrans2-indic-en-dist-200M-ONNX-int8` (`a7ecdc0ba73148c6e1d051ca372332471d8aff4f`) | `https://huggingface.co/hari31416/indictrans2-indic-en-dist-200M-ONNX-int8/resolve/a7ecdc0ba73148c6e1d051ca372332471d8aff4f/` | `ai4bharat/indictrans2-indic-en-dist-200M` | MIT | 261,721,223 B (~249.6 MiB) |
| `indictrans2-indic-indic-int8` | `ml-hi`, `hi-ml` (optional regional) | `public/models/indictrans2-indic-indic-int8/` | `hari31416/indictrans2-indic-indic-dist-320M-ONNX-int8` (`b04956dee2f2a3e06e44bf09f8d654a6b81af99a`) | `https://huggingface.co/hari31416/indictrans2-indic-indic-dist-320M-ONNX-int8/resolve/b04956dee2f2a3e06e44bf09f8d654a6b81af99a/` | `ai4bharat/indictrans2-indic-indic-dist-320M` | MIT | 375,594,728 B (~358.2 MiB) |

> **Provenance Verification:** All three IndicTrans2 40-character Hugging Face commit SHAs above were verified against the remote commit trees and match every local file size, git blob SHA-1, and LFS SHA-256 checksum in `public/packs/catalog.json` (0 mismatches across 38 IndicTrans2 files).

### Optional Engine: MarianMT / OPUS-MT INT8

| Asset ID | Route | Local Path | Source ONNX Repo & Immutable Revision | Direct Download Base URL | Upstream Repo & Revision | Licence | Bundle Size |
|---|---|---|---|---|---|---|---|
| `opus-mt-en-ml` | `en-ml` | `public/models/opus-mt-en-ml/` | `akm9191/opus-mt-en-ml-int8-onnx` (`f46c4b34a8b83c8e825de869de16e30fd1029a32`) | `https://huggingface.co/akm9191/opus-mt-en-ml-int8-onnx/resolve/f46c4b34a8b83c8e825de869de16e30fd1029a32/` | `Helsinki-NLP/opus-mt-en-ml` (`c31fa33320302c9cacd561792bb0d6b27d116cf4`) | Apache-2.0 | 85,287,685 B (~81.3 MiB) |
| `opus-mt-ml-en` | `ml-en` | `public/models/opus-mt-ml-en/` | `akm9191/opus-mt-ml-en-int8-onnx` (`a4972fdae7bb7b5b9cbb5fae0d33a8fdb5bb46d9`) | `https://huggingface.co/akm9191/opus-mt-ml-en-int8-onnx/resolve/a4972fdae7bb7b5b9cbb5fae0d33a8fdb5bb46d9/` | `Helsinki-NLP/opus-mt-ml-en` (`ab043b0bded4c755ef79e30a8189085a17fe82ca`) | Apache-2.0 | 146,658,332 B (~139.9 MiB) |
| `opus-mt-en-hi` | `en-hi` | `public/models/opus-mt-en-hi/` | `Xenova/opus-mt-en-hi` (`7aad72006a1588a9c3485ed6203aed99eebbc872`) | `https://huggingface.co/Xenova/opus-mt-en-hi/resolve/7aad72006a1588a9c3485ed6203aed99eebbc872/` | `Helsinki-NLP/opus-mt-en-hi` (`75d7f7c9232b2891c7d65fe4ef635616c72be867`) | Apache-2.0 | 116,669,074 B (~111.3 MiB) |
| `opus-mt-hi-en` | `hi-en` | `public/models/opus-mt-hi-en/` | `Xenova/opus-mt-hi-en` (`99853100ed9d932987a6816e8cf7b1b6742a6116`) | `https://huggingface.co/Xenova/opus-mt-hi-en/resolve/99853100ed9d932987a6816e8cf7b1b6742a6116/` | `Helsinki-NLP/opus-mt-hi-en` (`a7d96a16729f812578bd55e7366147beda625d86`) | Apache-2.0 | 115,721,608 B (~110.4 MiB) |

> **Custom Model Modification Declaration (Submission Guide Section 5):** Did this solution create custom fine-tuned or newly re-quantized model weights? **No.** LocalLingo uses existing public INT8-quantized ONNX model weights listed above unmodified (`Custom_Models.zip` is **not required**). Full file-by-file URLs and SHA-256 digests are declared in [public/packs/catalog.json](public/packs/catalog.json) and automated by [scripts/download-models.ps1](scripts/download-models.ps1).

> **Note on `akm9191/opus-mt-*-int8-onnx`:** Those repositories omit `tokenizer_config.json` and `generation_config.json`. Local `tokenizer_config.json` (`tokenizer_class: "MarianTokenizer"`) and upstream `generation_config.json` files are included in `public/models/opus-mt-en-ml/` and `public/models/opus-mt-ml-en/` so `@huggingface/transformers` 4.3.2 loads them offline without remote fetches.

### Shared Runtime Assets (`ort-wasm-runtime`)

- `onnxruntime-web` `1.31.0-dev.20260914-8d85527a0` (MIT, declared in `package.json`):
  - `public/ort/ort-wasm-simd-threaded.asyncify.mjs` (`53,057` B, SHA-256 `0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611`)
  - `public/ort/ort-wasm-simd-threaded.asyncify.wasm` (`26,861,777` B, SHA-256 `49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082`)

## 2. Reproducible Offline Setup (PowerShell)

1. Install exact npm dependencies:
   ```powershell
   npm.cmd install
   ```
2. Download missing weights (or verify all 70 existing runtime/model files against `public/packs/catalog.json` SHA-256 checksums):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/download-models.ps1
   # Verify existing local files without downloading:
   powershell -ExecutionPolicy Bypass -File scripts/download-models.ps1 -VerifyOnly
   ```
3. Build and verify offline:
   ```powershell
   npm.cmd run build
   npm.cmd run test:packs
   npm.cmd test
   ```

## 3. Measured Performance, Memory & Hardware (Implemented Browser Build)

- **Test Hardware:** `13th Gen Intel(R) Core(TM) i7-1355U`, 12 logical cores, `15.72 GiB` RAM, `win32 10.0.26300 (x64)`, `HeadlessChrome/158.0.0.0` (single-threaded WASM execution against `dist/` with external network blocked).
- **Measured Official 6-Direction IndicTrans2 Evaluation (`benchmarks/evaluation-results.json`, `2026-12-13T11:37:14.893Z`, `T01-T05`, matched `unloadAll()` cold start + 4 warm runs per direction):**
  - `en-ml` (`indictrans2-en-indic-int8`, `295.0 MiB`): Baseline cold init `12,206.4 ms` (cold total `15,799.4 ms`), warm median `2,373.95 ms` / P95 `2,853.8 ms`, chrF++ `55.1`, glossary `29.16%`, structural `20%` | Enhanced cold init `9,201.5 ms` (cold total `12,366.4 ms`), warm median `2,237.75 ms` / P95 `2,442.7 ms`, chrF++ `57.28`, glossary `70.84%`, structural `100%`
  - `ml-en` (`indictrans2-indic-en-int8`, `249.6 MiB`): Baseline cold init `7,475.7 ms` (cold total `9,066.9 ms`), warm median `1,535.05 ms` / P95 `1,843.5 ms`, chrF++ `68.12`, glossary `100%`, structural `40%` | Enhanced cold init `6,519.5 ms` (cold total `8,105.9 ms`), warm median `1,334.25 ms` / P95 `1,846.4 ms`, chrF++ `65.61`, glossary `100%`, structural `100%`
  - `en-hi` (`indictrans2-en-indic-int8`, `295.0 MiB`): Baseline cold init `9,179.2 ms` (cold total `11,665.2 ms`), warm median `1,997.55 ms` / P95 `2,570.9 ms`, chrF++ `47.69`, glossary `16.66%`, structural `20%` | Enhanced cold init `9,198.6 ms` (cold total `11,227.5 ms`), warm median `1,760.5 ms` / P95 `2,208.6 ms`, chrF++ `57.28`, glossary `58.34%`, structural `100%`
  - `hi-en` (`indictrans2-indic-en-int8`, `249.6 MiB`): Baseline cold init `6,820.3 ms` (cold total `8,164.8 ms`), warm median `1,404.6 ms` / P95 `1,629.4 ms`, chrF++ `67.08`, glossary `55.56%`, structural `40%` | Enhanced cold init `6,915.1 ms` (cold total `8,230.2 ms`), warm median `1,284.45 ms` / P95 `1,535.4 ms`, chrF++ `66.93`, glossary `55.56%`, structural `100%` (flags `T01` `"drop to 20%"` via Phase F2 `quantityRisk.js`)
  - `ml-hi` (`indictrans2-indic-indic-int8`, `358.2 MiB`): Baseline cold init `11,225.8 ms` (cold total `14,552.1 ms`), warm median `2,213.55 ms` / P95 `2,973.5 ms`, chrF++ `43.16`, glossary `16.66%`, structural `20%` | Enhanced cold init `11,682.5 ms` (cold total `13,970.6 ms`), warm median `1,930.35 ms` / P95 `2,900.7 ms`, chrF++ `49.44`, glossary `83.34%`, structural `100%`
  - `hi-ml` (`indictrans2-indic-indic-int8`, `358.2 MiB`): Baseline cold init `11,063.3 ms` (cold total `14,297.1 ms`), warm median `2,290.1 ms` / P95 `2,814.2 ms`, chrF++ `53.24`, glossary `11.11%`, structural `20%` | Enhanced cold init `9,710.4 ms` (cold total `12,697.0 ms`), warm median `2,170.85 ms` / P95 `2,434.0 ms`, chrF++ `59.05`, glossary `55.56%`, structural `100%`
- **Latency Profile (`latencyProfile`: 5 distinct short + 2 multi-sentence unseen messages per mandatory direction, uncached warm):**
  - `en-ml`: cold init `10,573.4 ms` (`11,180.6 ms` total), warm median `610.6 ms`, warm P95 `3,567.2 ms`, structural pass `7/7`
  - `ml-en`: cold init `15,631.2 ms` (`16,290.4 ms` total), warm median `668.3 ms`, warm P95 `1,828.5 ms`, structural pass `7/7`
  - `en-hi`: cold init `20,849.4 ms` (`22,104.3 ms` total), warm median `1,207.4 ms`, warm P95 `3,221.1 ms`, structural pass `6/7` (`M2` multi-sentence negation/date validation flagged)
  - `hi-en`: cold init `14,466.4 ms` (`15,095.5 ms` total), warm median `624.8 ms`, warm P95 `1,893.3 ms`, structural pass `7/7`
- **Measured Memory (Distinguished by Layer):**
  - **JavaScript Heap (`CDP Runtime.getHeapUsage`):** `4.61 MiB` (`4,836,980` B) idle baseline -> `70.90 MiB` peak (`74,346,112` B) during 320M `hi-ml` evaluation (`51.46 MiB` / `53,957,892` B after `unloadAll()`).
  - **WASM Linear Memory (`WebAssembly.Memory` harness hook):** `0 B` idle -> `511.1 MiB` (`535,953,408` B) for 200M bundles -> `607.50 MiB` (`637,009,920` B) peak for 320M `indic-indic` bundle (retained by `onnxruntime-web`'s Emscripten WASM heap after `unloadAll()`).
  - **Browser OS Process Memory:** Unavailable under Windows sandbox restrictions (CIM/process-tree inspection blocked).
- **Optional stream (`optional_chunks.json`, included in `2026-12-13T11:37:14.893Z` run):** Chrome, IndicTrans2, `0` external requests, `0` console errors. Both three-segment runs retained `INV-03`, `125.4 kWh` and `-2.5 kW` (`100%` numeric and signed-unit integrity, `0` warnings). `en-ml` first segment arrived at `11,533.7 ms` (cold total `12,365.5 ms` including `11,155.3 ms` model load); `en-hi` reused the loaded model (`loadMs: 0`) with first segment at `403.2 ms` and total `1,460.1 ms`. No simulated inter-chunk delays.
- **Measured limitations**
  - `chrF++` on `T01-T05` uses the starter-kit illustrative parallel files as reference strings; human native-language verification remains required for safety-critical meanings.
  - Under the `en-hi` unseen multi-sentence `M2` probe (`"Do not disconnect... on 2026-09-15."`), IndicTrans2/validator flagged a structural issue (`6/7` pass), illustrating why human review and source fallback remain essential.

## 4. Mobile Integration Architecture (Proposed — React Native / Expo / Hermes)

> **Status:** **Proposed architecture only.** Mobile inference is **not** implemented or benchmarked in this repository; desktop browser timings above must not be claimed as mobile results.

- **Target Stack:** React Native (Android & iOS) using **Expo Development Builds** (`expo-dev-client` + `expo prebuild`) and the **Hermes** JavaScript engine.
- **Why Expo Development Builds (not Expo Go):** `onnxruntime-react-native` (MIT) requires native C++/JNI/Objective-C++ bindings (NNAPI on Android, CoreML/CPU on iOS), which cannot run inside standard Expo Go. An Expo Development Build compiles the native ONNX Runtime module while keeping Expo's build and asset tooling.
- **Runtime & Hermes Compatibility:**
  - `src/localization/`, `src/proposals/`, `src/packs/` (with `expo-crypto` or native SHA-256 instead of WebCrypto `crypto.subtle`, and `expo-file-system` / `MMKV` instead of `fetch`/`localStorage`), and `src/translator/indicProcessor.js` are pure JavaScript and compatible with **Hermes** (with Hermes Intl enabled for `en-IN`, `en-AU`, `ml-IN`, `hi-IN` deterministic number/date/currency formatting).
  - Replace `onnxruntime-web` in `indictransRunner.js` with `onnxruntime-react-native` `InferenceSession.create(localFileUri)` pointing to on-device INT8 `.onnx` + `.onnx.data` files.
  - Replace `@huggingface/transformers` tokenizer loading with a lightweight pure-JS or native SentencePiece/Unigram tokenizer reading `tokenizer_src.json` / `tokenizer_tgt.json`.
- **Offline Weight Delivery on Mobile:** Package or side-load the ~250–295 MiB IndicTrans2 bundles into app-private offline storage (`FileSystem.documentDirectory`), verify SHA-256 via `expo-crypto` against `catalog.json`, and load one bundle at a time (`autoDisposeInactive: true`) to stay within mobile RAM budgets.
