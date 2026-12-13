import { env, pipeline } from '@huggingface/transformers';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.backends.onnx.wasm.wasmPaths = {
  mjs: '/ort/ort-wasm-simd-threaded.asyncify.mjs',
  wasm: '/ort/ort-wasm-simd-threaded.asyncify.wasm',
};
env.backends.onnx.wasm.numThreads = 1;

const statusEl = document.getElementById('status');
const inputEl = document.getElementById('input-text');
const translateBtn = document.getElementById('translate-btn');
const latencyEl = document.getElementById('latency');
const outputEl = document.getElementById('output-text');

let translatorPromise = null;

async function getTranslator() {
  if (!translatorPromise) {
    statusEl.textContent = 'Status: Loading local opus-mt-en-ml (int8)...';
    translatorPromise = pipeline('translation', 'opus-mt-en-ml', {
      dtype: 'q8',
      device: 'wasm',
      local_files_only: true,
    });
  }
  return translatorPromise;
}

translateBtn.addEventListener('click', async () => {
  const text = inputEl.value.trim();
  if (!text) {
    outputEl.textContent = '';
    return;
  }

  translateBtn.disabled = true;
  outputEl.textContent = '';
  latencyEl.textContent = 'Latency: measuring...';

  const t0 = performance.now();
  try {
    const translator = await getTranslator();
    const tModelReady = performance.now();
    statusEl.textContent = 'Status: Translating in browser (WASM)...';

    const result = await translator(text);
    const t1 = performance.now();

    const translated = Array.isArray(result) ? result[0]?.translation_text ?? '' : '';
    outputEl.textContent = translated;
    latencyEl.textContent = `Latency: ${(t1 - t0).toFixed(1)} ms (inference: ${(t1 - tModelReady).toFixed(1)} ms)`;
    statusEl.textContent = 'Status: Done';
  } catch (err) {
    const t1 = performance.now();
    outputEl.textContent = `Error: ${err?.message || String(err)}`;
    latencyEl.textContent = `Latency: ${(t1 - t0).toFixed(1)} ms (failed)`;
    statusEl.textContent = 'Status: Error';
    console.error(err);
  } finally {
    translateBtn.disabled = false;
  }
});
