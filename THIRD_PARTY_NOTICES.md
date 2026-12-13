# Third-Party Notices & Commercial Redistribution

LocalLingo is designed for offline execution with commercial use and closed-source redistribution permitted, subject to retaining the third-party copyright notices, permission notices, and license texts below. All shipped runtime libraries and translation models use permissive open-source licenses (**MIT** or **Apache-2.0**).

---

## 1. JavaScript & Runtime Dependencies

| Component | Version | License | Upstream / Copyright Attribution | Redistribution & Notice Notes |
|---|---|---|---|---|
| `@huggingface/transformers` | `4.3.2` | Apache-2.0 | Hugging Face (`github.com/huggingface/transformers.js`) | Retain Apache-2.0 license (`node_modules/@huggingface/transformers/LICENSE` and `dist/APACHE-2.0-TRANSFORMERS-LICENSE.txt`). |
| `onnxruntime-web` | `1.31.0-dev.20260914-8d85527a0` | MIT | Microsoft Corporation (`github.com/microsoft/onnxruntime`) | Retain MIT copyright & permission notice (included below). WASM/MJS runtime shipped under `public/ort/` (`dist/ort/`). |
| `vite` (`devDependencies`) | `8.4.2` | MIT | Evan You & Vite contributors | Build-time tooling only; not shipped in runtime bundle. |

---

## 2. Offline Translation Model Bundles

| Asset ID | Source ONNX Repository & Pinned Revision | Upstream Model & License | Converted Artifact License | License & Attribution Files |
|---|---|---|---|---|
| `indictrans2-en-indic-int8` | `hari31416/indictrans2-en-indic-dist-200M-ONNX-int8` (`1eaa43a3fb76f382f1b22c76e56f6ab4926ad68b`) | `ai4bharat/indictrans2-en-indic-dist-200M` (MIT) | MIT | `public/models/indictrans2-en-indic-int8/LICENSE` & `README.md` |
| `indictrans2-indic-en-int8` | `hari31416/indictrans2-indic-en-dist-200M-ONNX-int8` (`a7ecdc0ba73148c6e1d051ca372332471d8aff4f`) | `ai4bharat/indictrans2-indic-en-dist-200M` (MIT) | MIT | `public/models/indictrans2-indic-en-int8/LICENSE` & `README.md` |
| `indictrans2-indic-indic-int8` | `hari31416/indictrans2-indic-indic-dist-320M-ONNX-int8` (`b04956dee2f2a3e06e44bf09f8d654a6b81af99a`) | `ai4bharat/indictrans2-indic-indic-dist-320M` (MIT) | MIT | `public/models/indictrans2-indic-indic-int8/LICENSE` & `README.md` |
| `opus-mt-en-ml` | `akm9191/opus-mt-en-ml-int8-onnx` (`f46c4b34a8b83c8e825de869de16e30fd1029a32`) | `Helsinki-NLP/opus-mt-en-ml` (Apache-2.0) | Apache-2.0 | `public/models/opus-mt-en-ml/LICENSE` |
| `opus-mt-ml-en` | `akm9191/opus-mt-ml-en-int8-onnx` (`a4972fdae7bb7b5b9cbb5fae0d33a8fdb5bb46d9`) | `Helsinki-NLP/opus-mt-ml-en` (Apache-2.0) | Apache-2.0 | `public/models/opus-mt-ml-en/LICENSE` |
| `opus-mt-en-hi` | `Xenova/opus-mt-en-hi` (`7aad72006a1588a9c3485ed6203aed99eebbc872`) | `Helsinki-NLP/opus-mt-en-hi` (Apache-2.0) | Apache-2.0 (inherited from `base_model`) | `public/models/opus-mt-en-hi/LICENSE` |
| `opus-mt-hi-en` | `Xenova/opus-mt-hi-en` (`99853100ed9d932987a6816e8cf7b1b6742a6116`) | `Helsinki-NLP/opus-mt-hi-en` (Apache-2.0) | Apache-2.0 (inherited from `base_model`) | `public/models/opus-mt-hi-en/LICENSE` |

### Licensing Provenance Disclosures
- **IndicTrans2 (`ai4bharat` / `hari31416`):** Upstream Hugging Face model cards declare `license: mit`, and `hari31416` READMEs state *"MIT (preserved from upstream AI4Bharat)"*. Raw `LICENSE` access on the Hugging Face `ai4bharat/indictrans2-*` repos requires authentication, and `hari31416/indictrans2-onnx-export` omits a standalone `LICENSE` file; therefore, the verified MIT License text from `AI4Bharat/IndicTrans2` (`github.com/AI4Bharat/IndicTrans2/blob/main/LICENSE`, `Copyright (c) AI4Bharat.`) is included below and inside each `public/models/indictrans2-*/LICENSE` file alongside attribution to `hari31416`.
- **OPUS-MT / MarianMT (`Helsinki-NLP` / `Xenova` / `akm9191`):** Upstream `Helsinki-NLP/opus-mt-*` repositories declare `license: apache-2.0` in their model card metadata. `akm9191/opus-mt-*-int8-onnx` ship the Apache-2.0 `LICENSE` text directly. `Xenova/opus-mt-{en-hi,hi-en}` reference `base_model: Helsinki-NLP/opus-mt-*` without a standalone `LICENSE` file in the Hugging Face repo; the Apache-2.0 `LICENSE` text is included in `public/models/opus-mt-{en-hi,hi-en}/LICENSE`. No separate upstream `NOTICE` files were found in the inspected model repositories.
- **Excluded / Rejected Models:** `facebook/nllb-200-distilled-600M` / `Xenova/nllb-200-distilled-600M` were **rejected** due to **CC-BY-NC-4.0** (non-commercial) licensing.

---

## 3. Full Included MIT Notices

### ONNX Runtime Web (`onnxruntime-web`)

```text
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### AI4Bharat IndicTrans2 (`AI4Bharat/IndicTrans2`)

```text
MIT License

Copyright (c) AI4Bharat.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 4. Apache License 2.0 Summary (`@huggingface/transformers` & `Helsinki-NLP/opus-mt-*`)

`@huggingface/transformers` (`4.3.2`) and `Helsinki-NLP/opus-mt-*` (`en-ml`, `ml-en`, `en-hi`, `hi-en`) are licensed under the **Apache License, Version 2.0** (`https://www.apache.org/licenses/LICENSE-2.0`). The full Apache License 2.0 text is distributed in:
- `node_modules/@huggingface/transformers/LICENSE` (and `dist/APACHE-2.0-TRANSFORMERS-LICENSE.txt` in production builds)
- `public/models/opus-mt-en-ml/LICENSE` (`dist/models/opus-mt-en-ml/LICENSE`)
- `public/models/opus-mt-ml-en/LICENSE` (`dist/models/opus-mt-ml-en/LICENSE`)
- `public/models/opus-mt-en-hi/LICENSE` (`dist/models/opus-mt-en-hi/LICENSE`)
- `public/models/opus-mt-hi-en/LICENSE` (`dist/models/opus-mt-hi-en/LICENSE`)
