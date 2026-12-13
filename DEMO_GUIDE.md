# LocalLingo — Hackathon Demonstration Guide & Modular Script

> **Target URL (Local Offline Preview):** `http://localhost:4173/` (`npm.cmd run preview`)  
> **Official Recording Limits (Submission Guide §6):** Maximum **5 minutes**, `.mp4` (`Demo_Video.mp4`), recommended **<= 100 MB**. No slides, formal intro, or editing required; narration optional. Hardcoded or simulated inference is forbidden. Adjust pacing with the 2-min or 5-min cut below.

---

## 1. Project Introduction & Value Proposition

- **Problem:** Solar and battery field service teams need accurate Malayalam (`ml`), Hindi (`hi`), and English (`en`) translations for safety-critical maintenance instructions and customer proposals without internet access, without leaking sensitive site/customer data to cloud APIs, and without silent corruption of electrical units (`-2.5 kW`, `125.4 kWh`), IDs (`INV-03`), placeholders (`{{proposalId}}`), negation, or change-vs-target quantities (`drop by 20%` vs. `drop to 20%`).
- **Solution:** **LocalLingo** is a 100% offline, browser-based localization platform powered by INT8-quantized **IndicTrans2** (primary, MIT) and **MarianMT/OPUS-MT** (optional fallback, Apache-2.0) running locally via `onnxruntime-web` WASM. It pairs neural drafting with domain glossaries, critical value protection, targeted semantic safeguards, mandatory human review gates, independent `ml`/`hi` language packs, and deterministic model-free proposal reuse.

---

## 2. Recommended Demonstration Sequence (Modular)

| Segment | 2-Min Core Cut | 5-Min Full Cut | Workspace |
|---|---|---|---|
| **A. Offline Proof & Header Status** | 0:00–0:20 | 0:00–0:30 | Global Shell + DevTools Network |
| **B. Context-Aware Comparison & Safeguards** | 0:20–0:55 | 0:30–1:50 | Translator |
| **C. Semantic Risk & Human Review Gate** | 0:55–1:20 | 1:50–2:40 | Translator (`hi -> en` T01) |
| **D. Proposal Studio & Model-Free Reuse** | 1:20–1:45 | 2:40–3:45 | Proposal Studio + Glossary |
| **E. Independent Packs & Benchmarks** | 1:45–2:00 | 3:45–4:40 | Language Packs + Evaluation Dashboard |
| **F. Mobile Roadmap & Honest Limits** | Wrap-up | 4:40–5:00 | Summary / `MODELS.md` |

---

## 3. Step-by-Step Demo Script & Sample Inputs

### Segment A — Genuine Offline Inference Setup
1. Open `http://localhost:4173/` in Chrome.
2. Point out the global header indicators: **`Offline ready`** (`ml` and `hi` packs active) and **`Model unloaded`** (confirming zero models pre-loaded until needed).
3. Disconnect external internet while keeping localhost reachable. Open Chrome DevTools Network and show that requests stay local. Leave browser throttling off so local model files can load.

### Segment B — Context-Aware Comparison & Numeric/Signed-Unit Protection (`Translator`)
1. **Input 1 (`en` → `hi`, Domain: `Solar & electrical`):**
   - Paste: `Check inverter INV-03 at 20%.`
   - Click **Compare modes**.
   - **Expected behavior (verified in `test:e2e`):**
     - **Baseline (Context OFF):** `"इन्वर्टर आई. एन. वी.-03 को 20 प्रतिशत पर देखें।"` (splits `INV-03` and expands `20%` into words; structural integrity fails).
     - **Enhanced (Context ON):** `"इन्वर्टर INV-03 को 20% पर देखें।"` (preserves `INV-03` and `20%` verbatim; structural integrity passes).
2. **Input 2 (`en` → `ml`, Domain: `Solar & electrical` vs. `General` + hint `sewing instructions` — T04):**
   - Paste: `The string is damaged. Inspect it before continuing.`
   - Run with **Domain = Solar & electrical**: produces `"പിവി മൊഡ്യൂൾ സ്ട്രിംഗ് കേടായി. തുടരുന്നതിന് മുമ്പ് അത് പരിശോധിക്കുക."` (PV module string).
   - Switch **Domain = General**, **Context hint = `sewing instructions`**, click **Translate**: produces `"നൂൽക്കല്ലിന് കേടുപാടുകൾ സംഭവിച്ചിട്ടുണ്ട്..."` (thread/cord).
3. **Input 3 (`en` → `ml`, Safety + Signed Value + Energy Flow):**
   - Paste: `Do not disconnect inverter INV-03 while grid export is -2.5 kW.`
   - Click **Translate**.
   - **Expected behavior (verified in `test:e2e` & `regression-6dir`):** Preserves `INV-03` and `-2.5 kW` verbatim, keeps negation and grid export meaning, flags **`Human Review Status: Pending Human Review`** because the content is safety-sensitive, and blocks **Export JSON** until reviewed.
   - Click **Use original source** to demonstrate non-destructive explicit source fallback (generated text remains visible inside Human Review), then edit/click **Approve reviewed translation** to unlock **Export JSON**.

### Segment C — Phase F2 Targeted Semantic Safeguard (`hi` → `en` T01)
1. Switch Source to **Hindi (`hi`)**, Target to **English (`en`)**, Domain **Solar & electrical**, Protected terms: `INV-03, 20%, 125.4 kWh`.
2. Paste `T01_hi.txt`:
   `इन्वर्टर INV-03 से आज बिजली का उत्पादन 20% क्यों घटा? संयंत्र ने अपेक्षा से 125.4 kWh कम ऊर्जा उत्पन्न की। जाँचें कि सौर स्ट्रिंग में खराबी थी या इन्वर्टर ऑफलाइन था।`
3. Click **Compare modes**.
4. **Expected behavior (verified in `test:e2e`):**
   - **Enhanced output:** `"Why did the power output from inverter INV-03 drop to 20% today? ..."`
   - **Badges & Banner:** `Structural Integrity: VALID`, **`Semantic Risk: medium`**, warning: **`Check change amount (by) versus target (to) for 20% (change → target). Human verification required.`**
   - **Export JSON** is **disabled/blocked**.
   - Edit `"drop to 20%"` → `"drop by 20%"` in **Reviewed translation**: the change-amount discrepancy clears; click **Approve reviewed translation** to unlock export. Revert back to `"drop to 20%"`: approval reopens and export blocks again.

### Segment D — Proposal Studio & Inference-Free Customer Reuse
1. Switch to **Proposal Studio** (follow the 7-stage progress bar: `Select → Generate → Edit → Validate → Review → Approve → Render`).
2. Select template **Annual Maintenance** (`annual_maintenance`), Language **Malayalam (`ml`)**, and Customer 1 (`customer_01`).
3. Click **Generate draft**. Show `{{customerName}}`, `{{proposalId}}`, `{{plantCapacityKWp}}`, `{{validUntil}}` preserved verbatim.
4. Click **Validate placeholders**. Open **Malayalam dictionary: review and approve here**, inspect/approve labels (`Approve reviewed Malayalam dictionary`).
5. Click **Confirm Human Review** (if flagged) → **Approve & Save Variant**.
6. Click **Render without AI**. Note the rendered business document (service table rows, `INR` formatting without FX conversion, half-up rounding, battery conditional blocks).
7. **Demonstrate Model-Free Reuse:**
   - Open **Language Packs** (or Translator details) and click **Unload models** (`Model unloaded` shown in global header).
   - Return to **Proposal Studio**, switch **Customer** to a different customer (`customer_02` or a non-battery customer with `hasBattery: false` vs. `AUD` currency), and click **Render without AI**.
   - **Expected behavior:** Renders instantaneously with **`Model unloaded | Rendered without AI inference`**, excludes `battery_inspection` when `hasBattery === false`, formats `AUD` / `INR` without FX conversion, and persists across page reload.

### Segment E — Independent Language Packs & Evaluation Dashboard
1. Open **Language Packs**:
   - Point out independent `Malayalam (ml) <-> English (en)` and `Hindi (hi) <-> English (en)` cards, required shared (`570.29 MiB` across `ml`/`hi`) vs. pack-specific files vs. optional MarianMT (`221.2 MiB` / `221.5 MiB`) & `ml↔hi` (`358.20 MiB`) storage, readable localized timestamps, and `ta`/`sw` marked **unsupported / not installed**.
   - Explain **File presence checked (HEAD only)** vs. **Verify SHA-256** (shows live card progress bar + restores controls + `banner-ok` on pass), manifest import format instructions, and **Deactivate** / **Remove** (clears app registration & releases unused sessions while static hosted files and saved dictionaries/proposals remain preserved).
2. Open **Evaluation Dashboard**:
   - Present actual measured **6-direction IndicTrans2 INT8** metrics (`2026-12-13T11:37:14.893Z`):
     - Structural integrity improved from **`20–40%` (baseline) to `100%` (0 failures)** across all 6 `T01–T05` directions.
     - Numeric integrity improved from **`24–65.3%` to `100%`** across all 6 directions.
     - Glossary adherence rose up to **`83.3%`** (`ml-hi`) / **`70.8%`** (`en-ml`).
     - Mandatory `latencyProfile` (`5` short + `2` multi-sentence unseen prompts per direction): warm median `610.6–1,207.4 ms`, warm P95 `1,828.5–3,567.2 ms` (`en-ml`, `ml-en`, `hi-en` `7/7` valid; `en-hi` `6/7` valid with `M2` flagged).
     - Chunked streaming (`optional_chunks.json`) achieved **`100%` numeric & signed-unit integrity (`0` warnings)**, with `en-ml` first segment at `11,533.7 ms` (cold) and `en-hi` first segment at `403.2 ms` (reused).
     - Hardware (`Intel Core i7-1355U`, `15.72 GiB` RAM, Windows) and distinguished memory (`JS Heap peak 70.9 MiB`, `WASM Linear Memory peak 607.5 MiB`, OS process memory unavailable in Windows sandbox).

---

## 4. Honest Limitations & Judge Q&A

### Honest Limitations to State Upfront
- **Rule-Based Semantic Checks:** `quantityRisk.js` and `semanticRisk.js` catch common polarity, bound, unit, and `by`/`to` errors, but cannot catch arbitrary paraphrased drift; native-speaker review remains required for safety-critical outputs (no native speaker review recorded in-repo for `T01–T05` yet).
- **WASM Memory & Cold Start:** First-time bundle initialization takes `~6.5–11.7 s` across `T01–T05` (`8.1–14.0 s` total cold first translation; then `~1.3–2.2 s` warm median on `T01–T05` and `~610–1,207 ms` warm median on unseen short/multi messages), and `onnxruntime-web` Emscripten WASM linear memory peaks at `~607.5 MiB` for the 320M bundle.
- **Proposed Mobile Path:** React Native / Expo Development Build (`expo-dev-client`) / Hermes / `onnxruntime-react-native` is an architecture plan documented in [MODELS.md](file:///C:/Users/gatha/LocalLingo/MODELS.md) §4—not implemented or benchmarked on Android/iOS hardware.

### Likely Judge Questions & Evidence-Based Answers
1. **Q: How do we know it isn't calling a cloud API or falling back silently?**  
   *A:* `env.allowRemoteModels = false` is enforced in [engine.js](file:///C:/Users/gatha/LocalLingo/src/translator/engine.js), all E2E/regression/benchmark suites intercept external URLs with CDP `Fetch.enable` and assert `blockedExternalRequests.length === 0`, and missing packs throw explicit errors instead of falling back.
2. **Q: Why did `ml-en` / `hi-en` `chrF++` drop slightly (`68.1 -> 65.6`) in Enhanced mode while structural integrity reached `100%`?**  
   *A:* Verbatim token protection keeps exact codes/units (`INV-03`, `125.4 kWh`, `20%`), which can shift surrounding word n-grams relative to the illustrative starter-kit text while guaranteeing zero altered numbers or IDs.
3. **Q: Are all models commercially redistributable in a closed-source app?**  
   *A:* Yes. IndicTrans2 bundles are **MIT** (`Copyright (c) AI4Bharat.`), OPUS-MT bundles are **Apache-2.0** (`Helsinki-NLP`), `onnxruntime-web` is **MIT**, and `@huggingface/transformers` is **Apache-2.0**. Non-commercial NLLB (`CC-BY-NC-4.0`) was explicitly rejected. Notice texts are packaged in `dist/THIRD_PARTY_NOTICES.md` and `dist/models/*/LICENSE`.
4. **Q: Why use Expo Development Builds instead of Expo Go for mobile?**  
   *A:* `onnxruntime-react-native` uses native C++/NNAPI/CoreML bindings not included in Expo Go, so `expo-dev-client` + Hermes is required alongside pure-JS reuse of `src/localization/`, `src/proposals/`, `src/packs/`, and `indicProcessor.js`.
5. **Q: Does removing a language pack delete files from disk?**  
   *A:* In the browser, JS cannot delete static server assets; `removePack()` clears `localStorage` registration, decrements shared dependency refs, disposes unused sessions, and preserves saved dictionaries/proposals while disclosing that hosted files remain on disk.
