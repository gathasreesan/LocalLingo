# LocalLingo — Final Submission & Manual Acceptance Checklist

> **Phase K, 13 December 2026.** [Live QA and release evidence](LIVE_QA_REPORT.md) supersedes the earlier freeze for browser behavior, pack and dictionary import handling, and test results. The saved benchmark remains the Phase I measurement.

**Pre-Freeze Deadline:** 6:30 PM IST (Development Freeze) · **Prep Cutoff:** Before 8:00 PM IST · **Official Submission Deadline:** 8:30 PM IST (2026-12-13)  
**Live Offline Preview Command:** `npm.cmd run preview` → `http://localhost:4173/`

---

## 1. Manual Acceptance Testing Checklist (I1)

Run against `npm.cmd run preview` at the URL printed by Vite (normally `http://localhost:4173/`). Disconnect external internet while allowing localhost. Check DevTools for console errors and external requests.

### Workspace 1 — Translator
- [ ] **Offline & Cold/Warm Status:** Header shows `Offline ready` and `Model unloaded`; clicking **Translate** on `Clean the solar panels every month.` (`en` → `ml`) loads `indictrans2-en-indic-int8` and then updates status; subsequent translation runs warm (`~1–2 s`).
- [ ] **All 6 Directions:** Translate short text in `en-ml`, `ml-en`, `en-hi`, `hi-en`, `ml-hi`, and `hi-ml` (e.g., `ml-hi`: `ഇൻവെർട്ടർ INV-03-ന്റെ ഔട്ട്പുട്ട് 20% കുറഞ്ഞു.`). Confirm correct target script and zero mixed-script leakage.
- [ ] **Glossary & Context Comparison (`Compare modes`):** On `Check inverter INV-03 at 20%.` (`en` → `hi`, Solar), Baseline splits `INV-03` / `20%` while Enhanced preserves `INV-03` and `20%` verbatim.
- [ ] **T04 Disambiguation:** `The string is damaged. Inspect it before continuing.` (`en` → `ml` / `hi`) produces PV-module wording under `Solar & electrical` and thread/sewing wording under `General` + hint `sewing instructions`.
- [ ] **Decimal & Signed-Unit Protection:** `Do not disconnect inverter INV-03 while grid export is -2.5 kW.` (`en` → `ml`) preserves `INV-03`, `-2.5 kW`, negation, and grid export.
- [ ] **Phase F2 Semantic Discrepancy & Human Review Gate (`hi` → `en` T01):** Paste `T01_hi.txt` with protected terms `INV-03, 20%, 125.4 kWh`. Confirm `drop to 20%` triggers `Semantic Risk: medium` (`Check change amount (by) versus target (to) for 20%`) and disables **Export JSON**. Click **Use original source** (source fallback preserves generated text), edit `to 20%` → `by 20%`, approve (`Approve reviewed translation`), confirm **Export JSON** unlocks, then revert to `to 20%` and confirm export re-blocks.
- [ ] **Model Unload:** Expand **Model & performance details** → click **Unload model** → header reads `Model unloaded`.

### Workspace 2 — Proposal Studio
- [ ] **7-Stage Stepper:** Select `annual_maintenance`, `Malayalam (ml)`, `customer_01` → **Generate draft**.
- [ ] **Placeholder & Dictionary Gate:** Confirm `{{customerName}}`, `{{proposalId}}`, `{{plantCapacityKWp}}`, `{{validUntil}}` intact; **Validate placeholders** passes; **Approve & Save Variant** stays disabled until **Malayalam dictionary** is approved and human review is confirmed if flagged.
- [ ] **Model-Free Customer Switching & Calculations:** Unload models in **Language Packs** (`Model unloaded`). Return to **Proposal Studio**, click **Render without AI** across `customer_01` (`INR`) and another customer with `hasBattery: false` or `AUD` currency. Confirm `battery_inspection` is excluded when `hasBattery === false`, currency changes without FX conversion, and **Export JSON** succeeds (and survives page reload).

### Workspace 3 — Glossary & Context
- [ ] **Search, Filter & Edit:** Search `inverter`, filter by domain (`solar`), edit a translation, and confirm `Saved glossary edit...` + automatic invalidation of affected approvals.
- [ ] **Protected vs. Translatable:** Toggle `Protect spelling` (`preserveExact`) and verify persistence across reload; test **Export JSON**.

### Workspace 4 — Language Packs
- [ ] **Independent Cards & Verification States:** Confirm `ml` and `hi` appear separately, required dependencies (`ort-wasm-runtime`, `indictrans2-en-indic-int8`, `indictrans2-indic-en-int8`) vs. optional (`opus-mt-*`, `indictrans2-indic-indic-int8`) are listed, and `ta`/`sw` appear unsupported.
- [ ] **HEAD vs. SHA-256 & Progress Feedback:** Initial boot shows `File presence checked (HEAD) — click Verify SHA-256 to verify file contents` and readable localized `<time>` timestamps. Click **Verify SHA-256** on `ml` → inline card `<progress>` bar displays file/MiB progress, controls re-enable cleanly on completion or failure, and status updates to `SHA-256 verified (required and optional files intact)`.
- [ ] **Clear Storage & Manifest Import Instructions:** Confirm required shared (`570.29 MiB`) vs. pack-specific files (`~3 KiB`) and optional routes (`221 MiB` MarianMT + `358.20 MiB` `ml↔hi`) are clearly distinguished, and manifest JSON import fields (`locale`, `assets[]`, `dependencies`) are documented.
- [ ] **Deactivate / Remove / Shared Retention:** Deactivate or remove `ml` → shared assets remain active for `hi`, `en-ml`/`ml-en` block with an explicit warning (no network request), and user dictionaries/proposals remain intact; re-install/reactivate `ml`.

### Workspace 5 — Evaluation Dashboard
- [ ] **Metrics & Charts:** Confirm `IndicTrans2 INT8 benchmark` displays 6 directions, `12` chrF++ bars, hardware & distinguished memory readouts (`JS Heap`, `WASM Linear Memory`, OS process memory unavailable disclosure), `optional_chunks.json` `100%` results (`0` warnings), `T04` contrast rows, **Integrity failures only** filter, and historical pre-Phase F2 label on the 3-sample IndicTrans2 vs. MarianMT table.

### Responsive Browser Widths
- [ ] **Desktop (`1280px` / `1440px`), Tablet (`768px`), Mobile (`375px` / `390px`):** Verify sidebar switches cleanly to drawer toggle (`#menu`), no horizontal page overflow, Malayalam/Hindi text wraps legibly, and all controls remain reachable by keyboard (`Tab`, `Enter`, `Escape` closes drawer).

---

## 2. Official Requirement & Problem Statement Status (I2)

- **Verified against `"C:\Users\gatha\LocalLingo\problem statement.pdf"` (3-page, 8-section Participant Submission Guide, 2026-12-13) and `starter-kit/README.txt`:** All Challenge 01 Phase 1, Phase 2, Language Pack, Offline Browser Inference, and Commercial Licensing requirements are mapped in `REQUIREMENTS_COMPLIANCE.md`.
- **Participant Submission Guide Clarifications Confirmed:**
  1. `Source_Code.zip` must be compact (`<= 100 MB` recommended) with model binaries, caches, `node_modules`, and secrets excluded — achieved at `< 2 MB` by also excluding `public/models/**/tokenizer*.json` (`~111 MB`, re-fetched by `scripts/download-models.ps1`).
  2. **AI Model Customization (Section 5):** Did we customize/re-quantize model weights? **No** — `Custom_Models.zip` is **not required**; exact Hugging Face download URLs, revisions, configs, and licenses are documented in [MODELS.md](file:///C:/Users/gatha/LocalLingo/MODELS.md) and [public/packs/catalog.json](file:///C:/Users/gatha/LocalLingo/public/packs/catalog.json).
  3. **Written Assessment & Timeline:** Functional/doc freeze by `6:30 PM IST`; demo/ZIP/commit (`6:30–7:00 PM`); Drive upload (`7:00–8:00 PM`); handwritten closed-book `Written_Assessment.pdf <= 10 MB` (`8:00–8:25 PM`); official deadline `8:30 PM IST`.

---

## 3. Source Repository & Distribution Packaging Plan (I3)

### Git & `Source_Code.zip` Inclusion Checklist
- **Root Config & Docs (~115 KB):** `.gitignore`, `AGENTS.md`, `FINAL_AUDIT.md`, `HANDOVER.md`, `MODELS.md`, `PHASE_C_PROGRESS.md`, `README.md`, `REQUIREMENTS_COMPLIANCE.md`, `SUBMISSION_CHECKLIST.md`, `DEMO_GUIDE.md`, `THIRD_PARTY_NOTICES.md`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js`.
- **Source, Tests, Scripts, Examples & Data (~960 KB):** `src/**`, `tests/**`, `scripts/download-models.ps1`, `starter-kit/**` (55 unmodified files), `benchmarks/**`, `examples/**` (unapproved Malayalam draft template + separate dictionary + deterministic `customer_01` preview), `public/packs/catalog.json`, `experiments/**`.
- **Small Model Config & License Files (~1.1 MB total; `public/models/opus-mt-en-ml/tokenizer.json` at `1.02 MB` is git-tracked, remaining configs/licenses ~89 KB):**
  - `public/models/indictrans2-*/{LICENSE,README.md,config.json,generation_config.json,special_tokens_map.json,tokenizer_config.json,tokenizer_meta.json}` (`tokenizer_src.json` and `tokenizer_tgt.json` are excluded via `.gitignore` and restored automatically by `scripts/download-models.ps1`).
  - `public/models/opus-mt-*/{LICENSE,config.json,generation_config.json,special_tokens_map.json,tokenizer_config.json}` (plus git-tracked `opus-mt-en-ml/tokenizer.json`; non-tracked `opus-mt-{ml-en,en-hi,hi-en}/tokenizer.json` are excluded via `.gitignore` and restored by `scripts/download-models.ps1`).

### Excluded via `.gitignore` (And Omitted from `Source_Code.zip`)
- `node_modules/` (installed via `npm.cmd install`)
- `dist/` (`~1.49 GB`, built via `npm.cmd run build`)
- `public/ort/` (`~26.9 MB`, copied by `scripts/download-models.ps1`)
- `*.onnx`, `*.onnx.data`, `*.wasm` (`~1.30 GB` total) and the 9 large untracked `tokenizer_src.json` / `tokenizer_tgt.json` / `tokenizer.json` files (`~113.8 MB` total). All are downloaded from public Hugging Face repos (`hari31416/indictrans2-*`, `akm9191/opus-mt-*`, `Xenova/opus-mt-*`) and SHA-256 verified against `public/packs/catalog.json` via `scripts/download-models.ps1`.
- `Source_Code.zip`, `.env*`, logs/caches (`*.tmp`, `*.log`, `.vite/`), and `"problem statement.pdf"` (excluded from staging via `git reset -- "problem statement.pdf"`).

### Exact Staging, Commit, Push & Archive Commands (When Ready)
1. **Stage, Commit & Push Source Revision (Do Not Run Without Authorization):**
   ```powershell
   git add -A
   git reset -- "problem statement.pdf"
   git diff --cached --name-only
   git commit -m "Submission release: LocalLingo offline localization platform"
   git push -u origin main
   git rev-parse HEAD
   ```
2. **Prepared `Source_Code.zip` (`< 1 MB`, `171` entries including Phase K QA, built from the working tree before staging):** Restore full offline bundle on a fresh extract using:
   ```powershell
   npm.cmd install
   powershell -ExecutionPolicy Bypass -File scripts/download-models.ps1
   npm.cmd run build
   npm.cmd run preview
   ```

---

## 4. Automated Verification Summary (Pre-Submission Evidence)

For Phase K results, see [LIVE_QA_REPORT.md](LIVE_QA_REPORT.md). After the authorized commit, compare the uploaded archive with the final revision.

Historical Phase J suites executed against the Language Packs polish & rebuilt `dist/` (`1.97s`), exit `0`:
- `npm.cmd run build`: `1.97s` (`dist/` license & notice files verified)
- `powershell -ExecutionPolicy Bypass -File scripts/download-models.ps1 -VerifyOnly`: `70/70` files SHA-256 verified
- `npm.cmd run test:unit`: `21/21` passed
- `npm.cmd run test:proposals`: `7/7` passed (`5 × 10 × 2 = 100` unloaded renders verified)
- `npm.cmd run test:eval`: `8/8` passed (`firstSegmentMs` & warm median/P95 verified)
- `npm.cmd run test:packs`: `9/9` passed (includes live `onProgress` callback test)
- `npm.cmd run benchmark`: `5m45s` (`2026-12-13T11:37:14.893Z`, 6 directions + 4-dir `latencyProfile` 5 short/2 multi + `firstSegmentMs` + Phase F chunking + Phase F2 warnings)
- `npm.cmd run test:e2e`: `ALL_FRONTEND_E2E_PASSED` (`2m41s`, all 5 workspaces, SHA-256 progress/restoration, full `hi` pack lifecycle, invalid-manifest error recovery, and Hindi `T01` gate)
- `node tests/packs-isolated-real.mjs`: `ALL_ISOLATED_PACK_REAL_TESTS_PASSED` (`1m52s`, real offline `ml`-only & `hi`-only inference; prior `--save-examples` run `1m24s` saved `examples/` drafts)
- `$env:REG_PORT='4199'; $env:REG_CDP_PORT='9246'; node tests/regression-6dir.mjs`: `ALL_6DIR_REGRESSION_PASSED` (`1m50s`, all 6 IndicTrans2 routes + MarianMT pivot)
- *(Prior Phase H `npm.cmd test` `1m9s` passed on all 4 directions cold/warm.)*
