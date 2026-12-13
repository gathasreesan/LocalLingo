---
license: mit
language:
  - en
  - as
  - bn
  - brx
  - doi
  - gu
  - hi
  - kn
  - ks
  - kok
  - mai
  - ml
  - mni
  - mr
  - ne
  - or
  - pa
  - sa
  - sat
  - sd
  - ta
  - te
  - ur
tags:
  - translation
  - onnx
  - indic
  - indictrans2
  - browser
  - int8
pipeline_tag: translation
library_name: onnx
base_model: ai4bharat/indictrans2-en-indic-dist-200M
---

# IndicTrans2 200M (en→indic) — ONNX bundle [INT8 (Dynamic Quantization)]

> [!TIP]
> This model is part of a suite of optimized/quantized ONNX versions of the base model.
> Other variants in this direction:
> - **FP32 (Full Precision / Base)**: [`hari31416/indictrans2-en-indic-dist-200M-ONNX`](https://huggingface.co/hari31416/indictrans2-en-indic-dist-200M-ONNX)
> - **FP16 (Half Precision)**: [`hari31416/indictrans2-en-indic-dist-200M-ONNX-fp16`](https://huggingface.co/hari31416/indictrans2-en-indic-dist-200M-ONNX-fp16)
> - **INT8 (Dynamic Quantization)**: [`hari31416/indictrans2-en-indic-dist-200M-ONNX-int8`](https://huggingface.co/hari31416/indictrans2-en-indic-dist-200M-ONNX-int8) *(Current)*
> - **Q4F16 (4-bit Block Quantization)**: [`hari31416/indictrans2-en-indic-dist-200M-ONNX-q4f16`](https://huggingface.co/hari31416/indictrans2-en-indic-dist-200M-ONNX-q4f16)

ONNX-exported and quantized version of [`ai4bharat/indictrans2-en-indic-dist-200M`](https://huggingface.co/ai4bharat/indictrans2-en-indic-dist-200M)
for in-browser and local edge inference.

- **Precision**: INT8 (Dynamic Quantization)
- **Description**: Dynamic INT8 quantization of the encoder and decoder. Highly recommended for CPU environments.
- **Source Pipeline & Details**: For pipeline details, benchmarks, and usage instructions, see the [indictrans2-onnx-export GitHub repository](https://github.com/Hari31416/indictrans2-onnx-export).

Built for use with [Transformers.js](https://github.com/huggingface/transformers.js)
and [onnxruntime-web](https://onnxruntime.ai/docs/get-started/with-javascript.html)
in the browser, with fast BPE tokenizer.json files that don't require the
SentencePiece WASM runtime.

## Performance Visualizations

These charts show overall tradeoffs, language-level parity, and category breakdown.

![Overall Tradeoffs](./overall.png)
![Language-Level Parity](./languages.png)
![Category breakdown](./categories.png)

## Performance Tradeoffs & Size Comparison

Compared against the FP32 ONNX oracle on the golden evaluation fixtures.

| Format | Model Size | Exact Match (Token) | Exact Match (Text) | SacreBLEU (Raw) | Latency (Mean) | Speedup vs. FP32 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| FP32 | 1.70 GB | 100.00% | 100.00% | 100.00 | 18.3 ms | 1.000x |
| FP16 | 892.0 MB | 99.64% | 99.64% | 100.00 | 24.8 ms | 0.736x |
| INT8 | 452.9 MB | 74.36% | 74.36% | 90.44 | 13.2 ms | 1.594x |
| Q4F16 | 623.3 MB | 55.18% | 55.64% | 81.13 | 27.3 ms | 0.705x |

## Language-Level Parity (INT8)

Exact match rates and translation quality (SacreBLEU / chrF) per language pair under this precision:

| Language Code | Total Fixtures | Token Match Rate | Text Match Rate | SacreBLEU | SacreBLEU (chrF) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **asm_Beng** | 50 | 76.0% | 76.0% | 89.71 | 96.74 |
| **ben_Beng** | 50 | 80.0% | 80.0% | 88.06 | 96.09 |
| **brx_Deva** | 50 | 64.0% | 64.0% | 83.46 | 94.71 |
| **doi_Deva** | 50 | 76.0% | 76.0% | 91.78 | 96.33 |
| **gom_Deva** | 50 | 68.0% | 68.0% | 86.40 | 94.46 |
| **guj_Gujr** | 50 | 80.0% | 80.0% | 91.88 | 96.26 |
| **hin_Deva** | 50 | 88.0% | 88.0% | 94.79 | 97.12 |
| **kan_Knda** | 50 | 80.0% | 80.0% | 89.15 | 95.46 |
| **kas_Arab** | 50 | 58.0% | 58.0% | 76.57 | 88.07 |
| **mai_Deva** | 50 | 74.0% | 74.0% | 91.17 | 96.07 |
| **mal_Mlym** | 50 | 72.0% | 72.0% | 86.51 | 95.90 |
| **mar_Deva** | 50 | 84.0% | 84.0% | 91.92 | 95.18 |
| **mni_Beng** | 50 | 50.0% | 50.0% | 69.72 | 83.65 |
| **npi_Deva** | 50 | 76.0% | 76.0% | 89.17 | 96.61 |
| **ory_Orya** | 50 | 86.0% | 86.0% | 93.32 | 97.24 |
| **pan_Guru** | 50 | 86.0% | 86.0% | 95.40 | 97.87 |
| **san_Deva** | 50 | 56.0% | 56.0% | 76.08 | 90.94 |
| **sat_Olck** | 50 | 40.0% | 40.0% | 77.68 | 87.34 |
| **snd_Arab** | 50 | 80.0% | 80.0% | 95.26 | 97.70 |
| **tam_Taml** | 50 | 88.0% | 88.0% | 94.79 | 98.93 |
| **tel_Telu** | 50 | 88.0% | 88.0% | 94.39 | 98.02 |
| **urd_Arab** | 50 | 86.0% | 86.0% | 95.94 | 98.13 |

## Category-Level Parity (INT8)

Exact match rates and translation quality grouped by category types:

| Category | Total Fixtures | Token Match Rate | Text Match Rate | SacreBLEU | SacreBLEU (chrF) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Generic** | 286 | 71.7% | 71.7% | 87.36 | 94.12 |
| **Lexicon** | 264 | 72.7% | 72.7% | 88.24 | 94.28 |
| **Numerals** | 264 | 76.9% | 76.9% | 90.84 | 96.46 |
| **Politics** | 286 | 76.2% | 76.2% | 88.17 | 94.51 |

## Translation Mismatch Examples

Here is a sample of up to 5 translation mismatches compared to the FP32 oracle. Many mismatches represent minor synonym differences or spacing variations.

### Mismatch #1 (Category: Numerals)
- **Source (eng_Latn → asm_Beng)**: `Can you please help me find the nearest hospital?`
- **Expected (FP32)**: `আপুনি অনুগ্ৰহ কৰি মোক নিকটতম চিকিৎসালয়খন বিচাৰি উলিওৱাত সহায় কৰিব পাৰিবনে?`
- **Actual (INT8)**: `আপুনি অনুগ্ৰহ কৰি মোক ওচৰৰ চিকিৎসালয়খন বিচাৰি উলিওৱাত সহায় কৰিব পাৰিবনে?`

### Mismatch #2 (Category: Politics)
- **Source (eng_Latn → asm_Beng)**: `Today is Friday, 3rd July, 2026.`
- **Expected (FP32)**: `আজি শুক্ৰবাৰ, 2026 চনৰ 3 জুলাই।`
- **Actual (INT8)**: `আজি 2026 চনৰ 3 জুলাই, শুক্ৰবাৰ।`

### Mismatch #3 (Category: Generic)
- **Source (eng_Latn → asm_Beng)**: `Artificial intelligence is changing the field of education.`
- **Expected (FP32)**: `কৃত্ৰিম বুদ্ধিমত্তাই শিক্ষাৰ ক্ষেত্ৰত পৰিৱৰ্তন কঢ়িয়াই আহিছে।`
- **Actual (INT8)**: `কৃত্ৰিম বুদ্ধিমত্তাই শিক্ষাৰ ক্ষেত্ৰত পৰিৱৰ্তন কঢ়িয়াই আনিছে।`

### Mismatch #4 (Category: Generic)
- **Source (eng_Latn → asm_Beng)**: `The new policy will come into effect from next month.`
- **Expected (FP32)**: `নতুন নীতি অহা মাহৰ পৰা কাৰ্যকৰী হ "ব।`
- **Actual (INT8)**: `অহা মাহৰ পৰা এই নতুন নীতি কাৰ্যকৰী হ "ব।`

### Mismatch #5 (Category: Generic)
- **Source (eng_Latn → asm_Beng)**: `He is studying business administration at the college.`
- **Expected (FP32)**: `তেওঁ কলেজত ব্যৱসায়িক প্ৰশাসন অধ্যয়ন কৰি আছে।`
- **Actual (INT8)**: `তেওঁ কলেজত ব্যৱসায় প্ৰশাসন অধ্যয়ন কৰি আছে।`


## Files

- `encoder_model.onnx` (and optional `.onnx.data` weights sidecar)
- `decoder_model.onnx` and `decoder_with_past_model.onnx` (share `decoder_shared.onnx.data` when present)
- `translate.py` — self-contained Python inference helper (see Usage below)
- Fast tokenizer config files (`tokenizer_src.json`, `tokenizer_tgt.json`, `tokenizer_meta.json`)
- Model configuration configs (`config.json`, `generation_config.json`)

## Usage Example (Python, onnxruntime)

```python
# translate.py is included in this repo alongside the ONNX bundle.
# You can also find it (and read the full source) at:
#   https://github.com/Hari31416/indictrans2-onnx-export/blob/main/src/translate.py

from translate import IndicTransONNX

# Pass a HF repo ID for automatic download, or a local bundle directory path
model = IndicTransONNX("hari31416/indictrans2-en-indic-dist-200M-ONNX-int8")
print(model.translate("Who will win the election?", src_lang="eng_Latn", tgt_lang="hin_Deva"))
```

Required packages:

```bash
pip install onnxruntime tokenizers huggingface-hub
```

## License

MIT (preserved from upstream AI4Bharat).
