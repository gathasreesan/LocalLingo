import { PreTrainedTokenizer, env } from '@huggingface/transformers';
import * as ort from 'onnxruntime-web';
import { preprocessIndicTrans2, postprocessIndicTrans2 } from './indicProcessor.js';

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

export class TranslationLimitError extends Error {
  constructor(reason) {
    super(reason + ' Incomplete translation blocked. Split the input into shorter complete sentences and retry.');
  }
}

export function verifyGeneration(ids, eosId, forcedLimit = Infinity) {
  if (ids.length < 2 || Number(ids.at(-1)) !== Number(eosId) || ids.length >= forcedLimit) {
    throw new TranslationLimitError('Generation reached the token limit without a reliable end-of-sequence token.');
  }
}

function buildPastFeed(prevOutputs, numLayers) {
  const feed = {};
  for (let i = 0; i < numLayers; i += 1) {
    feed[`past_key_values.${i}.decoder.key`] = prevOutputs[`present.${i}.decoder.key`];
    feed[`past_key_values.${i}.decoder.value`] = prevOutputs[`present.${i}.decoder.value`];
    feed[`past_key_values.${i}.encoder.key`] = prevOutputs[`present.${i}.encoder.key`];
    feed[`past_key_values.${i}.encoder.value`] = prevOutputs[`present.${i}.encoder.value`];
  }
  return feed;
}

let cachedWasmPathsPromise = null;

async function resolveLocalOrtWasmPaths(ortBasePath = '/ort/') {
  const base = ortBasePath.endsWith('/') ? ortBasePath : `${ortBasePath}/`;
  const mjsUrl = `${base}ort-wasm-simd-threaded.asyncify.mjs`;
  const wasmUrl = `${base}ort-wasm-simd-threaded.asyncify.wasm`;
  if (!cachedWasmPathsPromise) {
    cachedWasmPathsPromise = (async () => {
      if (typeof URL?.createObjectURL === 'function' && typeof Blob !== 'undefined') {
        const res = await fetch(mjsUrl, { credentials: 'same-origin' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading local ONNX Runtime worker ${mjsUrl}`);
        }
        const mjsText = await res.text();
        const blobUrl = URL.createObjectURL(
          new Blob([mjsText], { type: 'application/javascript' })
        );
        return { mjs: blobUrl, wasm: wasmUrl };
      }
      return { mjs: mjsUrl, wasm: wasmUrl };
    })().catch((err) => {
      cachedWasmPathsPromise = null;
      throw err;
    });
  }
  return cachedWasmPathsPromise;
}

/**
 * Loads an offline IndicTrans2 INT8 ONNX bundle (encoder, decoder, decoder_with_past,
 * optional .onnx.data sidecars, and dual BPE tokenizers) using onnxruntime-web WASM.
 */
export async function loadIndicTransBundle(
  bundleSpec,
  { localModelPath = '/models/', ortBasePath = '/ort/' } = {}
) {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  ort.env.wasm.wasmPaths = await resolveLocalOrtWasmPaths(ortBasePath);
  ort.env.wasm.numThreads = 1;

  const root = `${localModelPath.replace(/\/$/, '')}/${bundleSpec.localModelId}`;
  const [meta, genCfg, config, tokCfg, srcJson, tgtJson] = await Promise.all([
    fetchJson(`${root}/tokenizer_meta.json`),
    fetchJson(`${root}/generation_config.json`),
    fetchJson(`${root}/config.json`),
    fetchJson(`${root}/tokenizer_config.json`),
    fetchJson(`${root}/tokenizer_src.json`),
    fetchJson(`${root}/tokenizer_tgt.json`),
  ]);

  const srcTokenizer = new PreTrainedTokenizer(srcJson, tokCfg);
  const tgtTokenizer = new PreTrainedTokenizer(tgtJson, tokCfg);

  const [encData, decData, encBytes, decBytes, decPastBytes] = await Promise.all([
    fetchBytes(`${root}/encoder_model.onnx.data`),
    fetchBytes(`${root}/decoder_shared.onnx.data`),
    fetchBytes(`${root}/encoder_model.onnx`),
    fetchBytes(`${root}/decoder_model.onnx`),
    fetchBytes(`${root}/decoder_with_past_model.onnx`),
  ]);

  const encExternalData = [
    { path: 'encoder_model.onnx.data', data: encData },
    { path: './encoder_model.onnx.data', data: encData },
  ];
  const decExternalData = [
    { path: 'decoder_shared.onnx.data', data: decData },
    { path: './decoder_shared.onnx.data', data: decData },
  ];

  const sessions = [];
  async function open(bytes, externalData) {
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], externalData });
    sessions.push(session);
    return session;
  }

  let enc, dec, decPast;
  try {
    enc = await open(encBytes, encExternalData);
    dec = await open(decBytes, decExternalData);
    decPast = await open(decPastBytes, decExternalData);
  } catch (error) {
    await dispose();
    throw error;
  }

  const numLayers = (dec.outputNames.length - 1) / 4;
  const unkId = Number(meta.unk_id ?? 3);
  const srcDictSize = Number(meta.src_dict_size);
  const tgtDictSize = Number(meta.tgt_dict_size);
  const decoderStartId = BigInt(genCfg.decoder_start_token_id ?? 2);
  const eosId = BigInt(genCfg.eos_token_id ?? 2);

  async function translate(text, srcLang, tgtLang, { maxNewTokens = 128 } = {}) {
    const pre = preprocessIndicTrans2(text, srcLang, tgtLang);
    const srcLangTok = await srcTokenizer(pre.srcTag, { add_special_tokens: false });
    const tgtLangTok = await srcTokenizer(pre.tgtTag, { add_special_tokens: false });
    const srcLangId = Number(srcLangTok.input_ids.data[0]);
    const tgtLangId = Number(tgtLangTok.input_ids.data[0]);

    const preparedText = pre.prepared.startsWith(' ') ? pre.prepared : ` ${pre.prepared}`;
    const encoded = await srcTokenizer(preparedText);
    const textIds = Array.from(encoded.input_ids.data).map(Number);
    const textMask = Array.from(encoded.attention_mask.data).map(Number);

    const safeInputIds = [srcLangId, tgtLangId, ...textIds].map((id) =>
      id < srcDictSize ? id : unkId
    );
    if (safeInputIds.length > config.max_source_positions) {
      throw new TranslationLimitError('Source exceeds the IndicTrans2 encoder limit.');
    }
    const attnMask = [1, 1, ...textMask];

    const inputIdsTensor = new ort.Tensor(
      'int64',
      BigInt64Array.from(safeInputIds.map(BigInt)),
      [1, safeInputIds.length]
    );
    const attnMaskTensor = new ort.Tensor(
      'int64',
      BigInt64Array.from(attnMask.map(BigInt)),
      [1, attnMask.length]
    );

    const encOut = await enc.run({
      input_ids: inputIdsTensor,
      attention_mask: attnMaskTensor,
    });
    const encHidden = encOut.last_hidden_state;

    let decoderInputIds = new ort.Tensor('int64', BigInt64Array.from([decoderStartId]), [1, 1]);
    const outputIds = [Number(decoderStartId)];
    let pastOutputs = null;

    for (let step = 0; step < maxNewTokens; step += 1) {
      const decOut =
        step === 0
          ? await dec.run({
              input_ids: decoderInputIds,
              encoder_hidden_states: encHidden,
              encoder_attention_mask: attnMaskTensor,
            })
          : await decPast.run({
              input_ids: decoderInputIds,
              encoder_attention_mask: attnMaskTensor,
              ...buildPastFeed(pastOutputs, numLayers),
            });

      const logits = decOut.logits;
      pastOutputs = decOut;
      const seqLen = logits.dims[1];
      const vocabSize = logits.dims[2];
      const offset = (seqLen - 1) * vocabSize;
      const data = logits.data;

      let maxVal = -Infinity;
      let nextId = 0;
      for (let v = 0; v < vocabSize; v += 1) {
        if (data[offset + v] > maxVal) {
          maxVal = data[offset + v];
          nextId = v;
        }
      }

      outputIds.push(nextId);
      if (BigInt(nextId) === eosId) break;
      decoderInputIds = new ort.Tensor('int64', BigInt64Array.from([BigInt(nextId)]), [1, 1]);
    }

    verifyGeneration(outputIds, eosId);
    const safeOutputIds = outputIds.map((id) => (id < tgtDictSize ? id : unkId));
    const rawDecoded = tgtTokenizer.decode(safeOutputIds, { skip_special_tokens: true });
    return postprocessIndicTrans2(rawDecoded, tgtLang);
  }

  async function dispose() {
    const releases = await Promise.allSettled(sessions.splice(0).map(async session => session.release()));
    const failure = releases.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
  }

  return { translate, dispose };
}
