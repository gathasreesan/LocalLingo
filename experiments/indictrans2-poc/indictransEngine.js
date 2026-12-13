import { PreTrainedTokenizer, env } from '@huggingface/transformers';
import * as ort from 'onnxruntime-web';
import { preprocessIndicTrans2, postprocessIndicTrans2 } from './indicProcessor.js';

let sessions = null;
let srcTokenizer = null;
let tgtTokenizer = null;
let tokenizerMeta = null;
let generationConfig = null;
let loadedAtMetrics = null;

function buildPastFeed(prevOutputs, numLayers) {
  const feed = {};
  for (let i = 0; i < numLayers; i++) {
    feed[`past_key_values.${i}.decoder.key`] = prevOutputs[`present.${i}.decoder.key`];
    feed[`past_key_values.${i}.decoder.value`] = prevOutputs[`present.${i}.decoder.value`];
    feed[`past_key_values.${i}.encoder.key`] = prevOutputs[`present.${i}.encoder.key`];
    feed[`past_key_values.${i}.encoder.value`] = prevOutputs[`present.${i}.encoder.value`];
  }
  return feed;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json();
}

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

export function configureIndicTransOffline({ ortBasePath = '/ort/' } = {}) {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  ort.env.wasm.wasmPaths = {
    mjs: `${ortBasePath}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${ortBasePath}ort-wasm-simd-threaded.asyncify.wasm`,
  };
  // Required for external .onnx.data sidecar stability in WASM
  ort.env.wasm.numThreads = 1;
}

export async function loadIndicTrans2Model({ modelBaseUrl = '/model', ortBasePath = '/ort/' } = {}) {
  if (sessions) return loadedAtMetrics;

  configureIndicTransOffline({ ortBasePath });
  const t0 = performance.now();

  const [meta, genCfg, tokCfg, srcJson, tgtJson] = await Promise.all([
    fetchJson(`${modelBaseUrl}/tokenizer_meta.json`),
    fetchJson(`${modelBaseUrl}/generation_config.json`),
    fetchJson(`${modelBaseUrl}/tokenizer_config.json`),
    fetchJson(`${modelBaseUrl}/tokenizer_src.json`),
    fetchJson(`${modelBaseUrl}/tokenizer_tgt.json`),
  ]);

  tokenizerMeta = meta;
  generationConfig = genCfg;

  srcTokenizer = new PreTrainedTokenizer(srcJson, tokCfg);
  tgtTokenizer = new PreTrainedTokenizer(tgtJson, tokCfg);

  const [encData, decData, encBytes, decBytes, decPastBytes] = await Promise.all([
    fetchBytes(`${modelBaseUrl}/encoder_model.onnx.data`),
    fetchBytes(`${modelBaseUrl}/decoder_shared.onnx.data`),
    fetchBytes(`${modelBaseUrl}/encoder_model.onnx`),
    fetchBytes(`${modelBaseUrl}/decoder_model.onnx`),
    fetchBytes(`${modelBaseUrl}/decoder_with_past_model.onnx`),
  ]);

  const encExternalData = [
    { path: 'encoder_model.onnx.data', data: encData },
    { path: './encoder_model.onnx.data', data: encData },
  ];
  const decExternalData = [
    { path: 'decoder_shared.onnx.data', data: decData },
    { path: './decoder_shared.onnx.data', data: decData },
  ];

  const enc = await ort.InferenceSession.create(encBytes, {
    executionProviders: ['wasm'],
    externalData: encExternalData,
  });
  const dec = await ort.InferenceSession.create(decBytes, {
    executionProviders: ['wasm'],
    externalData: decExternalData,
  });
  const decPast = await ort.InferenceSession.create(decPastBytes, {
    executionProviders: ['wasm'],
    externalData: decExternalData,
  });

  const numLayers = (dec.outputNames.length - 1) / 4;
  sessions = { enc, dec, decPast, numLayers };

  const loadMs = Math.round((performance.now() - t0) * 10) / 10;
  const totalBytes =
    encData.byteLength +
    decData.byteLength +
    encBytes.byteLength +
    decBytes.byteLength +
    decPastBytes.byteLength;

  loadedAtMetrics = {
    loadMs,
    onnxBytes: totalBytes,
    numLayers,
    srcDictSize: tokenizerMeta.src_dict_size,
    tgtDictSize: tokenizerMeta.tgt_dict_size,
  };
  return loadedAtMetrics;
}

export async function translateWithIndicTrans2(
  text,
  { srcLang = 'mal_Mlym', tgtLang = 'eng_Latn', maxNewTokens = 128 } = {},
) {
  const coldLoad = !sessions;
  const loadStart = performance.now();
  const modelInfo = await loadIndicTrans2Model();
  const loadMs = coldLoad ? modelInfo.loadMs : 0;

  const inferStart = performance.now();
  const pre = preprocessIndicTrans2(text, srcLang, tgtLang);

  const srcLangTok = await srcTokenizer(srcLang, { add_special_tokens: false });
  const tgtLangTok = await srcTokenizer(tgtLang, { add_special_tokens: false });
  const srcLangId = Number(srcLangTok.input_ids.data[0]);
  const tgtLangId = Number(tgtLangTok.input_ids.data[0]);

  const preparedText = pre.prepared.startsWith(' ') ? pre.prepared : ` ${pre.prepared}`;
  const encoded = await srcTokenizer(preparedText);
  const textIds = Array.from(encoded.input_ids.data).map(Number);
  const textMask = Array.from(encoded.attention_mask.data).map(Number);

  const unkId = Number(tokenizerMeta.unk_id ?? 3);
  const srcDictSize = Number(tokenizerMeta.src_dict_size);
  const tgtDictSize = Number(tokenizerMeta.tgt_dict_size);

  const safeInputIds = [srcLangId, tgtLangId, ...textIds].map((id) =>
    id < srcDictSize ? id : unkId,
  );
  const attnMask = [1, 1, ...textMask];

  const inputIdsTensor = new ort.Tensor(
    'int64',
    BigInt64Array.from(safeInputIds.map(BigInt)),
    [1, safeInputIds.length],
  );
  const attnMaskTensor = new ort.Tensor(
    'int64',
    BigInt64Array.from(attnMask.map(BigInt)),
    [1, attnMask.length],
  );

  const encOut = await sessions.enc.run({
    input_ids: inputIdsTensor,
    attention_mask: attnMaskTensor,
  });
  const encHidden = encOut.last_hidden_state;

  const decoderStartId = BigInt(generationConfig.decoder_start_token_id ?? 2);
  const eosId = BigInt(generationConfig.eos_token_id ?? 2);

  let decoderInputIds = new ort.Tensor('int64', BigInt64Array.from([decoderStartId]), [1, 1]);
  const outputIds = [Number(decoderStartId)];
  let pastOutputs = null;
  let ttftMs = null;

  for (let step = 0; step < maxNewTokens; step++) {
    const decOut =
      step === 0
        ? await sessions.dec.run({
            input_ids: decoderInputIds,
            encoder_hidden_states: encHidden,
            encoder_attention_mask: attnMaskTensor,
          })
        : await sessions.decPast.run({
            input_ids: decoderInputIds,
            encoder_attention_mask: attnMaskTensor,
            ...buildPastFeed(pastOutputs, sessions.numLayers),
          });

    if (step === 0) {
      ttftMs = Math.round((performance.now() - inferStart) * 10) / 10;
    }

    const logits = decOut.logits;
    pastOutputs = decOut;
    const seqLen = logits.dims[1];
    const vocabSize = logits.dims[2];
    const offset = (seqLen - 1) * vocabSize;
    const data = logits.data;

    let maxVal = -Infinity;
    let nextId = 0;
    for (let v = 0; v < vocabSize; v++) {
      if (data[offset + v] > maxVal) {
        maxVal = data[offset + v];
        nextId = v;
      }
    }

    outputIds.push(nextId);
    if (BigInt(nextId) === eosId) break;
    decoderInputIds = new ort.Tensor('int64', BigInt64Array.from([BigInt(nextId)]), [1, 1]);
  }

  const safeOutputIds = outputIds.map((id) => (id < tgtDictSize ? id : unkId));
  const rawDecoded = tgtTokenizer.decode(safeOutputIds, { skip_special_tokens: true });
  const translatedText = postprocessIndicTrans2(rawDecoded, tgtLang);
  const inferenceMs = Math.round((performance.now() - inferStart) * 10) / 10;
  const totalMs = Math.round((performance.now() - loadStart) * 10) / 10;

  return {
    translatedText,
    rawDecoded,
    preprocessed: pre.prepared,
    inputTokenCount: safeInputIds.length,
    generatedTokens: outputIds.length - 1,
    coldLoad,
    metrics: {
      loadMs,
      inferenceMs,
      totalMs,
      ttftMs,
    },
  };
}
