import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.TEST_PORT || 4177);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.CDP_PORT || 9225);
const USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'locallingo-test-'));

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.resolve(relPath), 'utf8'));
}

const TEST_CASES = [
  {
    srcLang: 'en',
    tgtLang: 'ml',
    coldInput: 'Clean the solar panels every month.',
    warmInput: 'Inspect the rooftop cables before summer.',
    expectedBundle: 'indictrans2-en-indic-int8',
    expectedDisposed: null,
  },
  {
    srcLang: 'ml',
    tgtLang: 'en',
    coldInput: 'സൗര പാനലുകൾ എല്ലാ മാസവും വൃത്തിയാക്കുക.',
    warmInput: 'വേനൽക്കാലത്തിന് മുമ്പ് കേബിളുകൾ പരിശോധിക്കുക.',
    expectedBundle: 'indictrans2-indic-en-int8',
    expectedDisposed: 'indictrans2-en-indic-int8',
  },
  {
    srcLang: 'en',
    tgtLang: 'hi',
    coldInput: 'Check the inverter and battery before winter.',
    warmInput: 'Verify the rooftop solar panels every week.',
    expectedBundle: 'indictrans2-en-indic-int8',
    expectedDisposed: 'indictrans2-indic-en-int8',
  },
  {
    srcLang: 'hi',
    tgtLang: 'en',
    coldInput: 'सर्दियों से पहले इन्वर्टर और बैटरी की जांच करें।',
    warmInput: 'हर सप्ताह छत के सोलर पैनल की जांच करें।',
    expectedBundle: 'indictrans2-indic-en-int8',
    expectedDisposed: 'indictrans2-en-indic-int8',
  },
];

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await wait(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function getPageWsUrl() {
  const start = Date.now();
  while (Date.now() - start < 20000) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await wait(250);
  }
  throw new Error('Timed out waiting for Chrome DevTools target');
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const h of this.listeners.get(msg.method) || []) h(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJS(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  close() {
    this.ws.close();
  }
}

async function runUiTranslate(cdp, srcLang, tgtLang, text) {
  await cdp.evalJS(`
    document.getElementById('src-lang').value = ${JSON.stringify(srcLang)};
    document.getElementById('src-lang').dispatchEvent(new Event('change'));
    document.getElementById('tgt-lang').value = ${JSON.stringify(tgtLang)};
    document.getElementById('tgt-lang').dispatchEvent(new Event('change'));
    document.getElementById('input-text').value = ${JSON.stringify(text)};
    document.getElementById('translate-btn').click();
  `);

  let state = null;
  const start = Date.now();
  while (Date.now() - start < 90000) {
    state = await cdp.evalJS(`({
      status: document.getElementById('status').textContent,
      warnings: document.getElementById('warnings').textContent,
      output: document.getElementById('output-text').textContent,
      latency: document.getElementById('latency').textContent,
      engineStatus: window.__localLingoEngine.getStatus(),
    })`);
    if (state.status.startsWith('Status: Done') || state.status === 'Status: Error') break;
    await wait(250);
  }
  return state;
}

async function run() {
  assert.ok(fs.existsSync('dist/index.html'), 'Run npm.cmd run build before running tests.');

  const viteProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  viteProc.stderr.on('data', (d) => process.stderr.write(`[vite] ${d}`));

  let chromeProc = null;
  let cdp = null;

  try {
    await waitForHttp(BASE_URL);
    chromeProc = spawn(
      CHROME_PATH,
      [
        '--headless=new',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${USER_DATA_DIR}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--no-sandbox',
        '--disable-gpu',
        'about:blank',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const wsUrl = await getPageWsUrl();
    cdp = new CDPClient(wsUrl);
    await cdp.connect();

    const blockedExternal = [];
    const consoleErrors = [];

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

    cdp.on('Fetch.requestPaused', async (params) => {
      const url = params.request.url;
      const isLocal =
        url.startsWith(`${BASE_URL}/`) ||
        url === BASE_URL ||
        url.startsWith('blob:') ||
        url.startsWith('data:');
      if (isLocal) {
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {});
      } else {
        blockedExternal.push(url);
        await cdp
          .send('Fetch.failRequest', {
            requestId: params.requestId,
            errorReason: 'InternetDisconnected',
          })
          .catch(() => {});
      }
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      consoleErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text);
    });

    await cdp.send('Page.navigate', { url: BASE_URL });
    for (let i = 0; i < 60; i += 1) {
      const ready = await cdp.evalJS(`Boolean(document.getElementById('src-lang') && window.__localLingo?.engine)`);
      if (ready) break;
      await wait(200);
    }

    // 1. Test all 4 directions: cold model load + repeated (warm) inference
    for (const tc of TEST_CASES) {
      const coldState = await runUiTranslate(cdp, tc.srcLang, tc.tgtLang, tc.coldInput);
      assert.ok(coldState.status.startsWith('Status: Done'), `${tc.srcLang}-${tc.tgtLang} cold failed: ${coldState.output}`);
      assert.ok(coldState.output.trim().length > 0, `${tc.srcLang}-${tc.tgtLang} cold returned empty output`);
      assert.ok(coldState.latency.includes('cold: true'), `Expected cold: true, got ${coldState.latency}`);
      assert.deepEqual(
        coldState.engineStatus.loadedIndicBundles,
        [tc.expectedBundle],
        `Expected only ${tc.expectedBundle} loaded after inactive disposal`
      );
      assert.equal(coldState.engineStatus.loadedDirections.length, 0);
      const labels = await cdp.evalJS(`['translator-model','render-model-note','packs-model']
        .map(id => document.getElementById(id).textContent)`);
      assert.ok(labels.every(label => label.includes(tc.expectedBundle)), labels.join(' | '));
      if (tc.expectedDisposed) {
        assert.ok(
          coldState.latency.includes(`disposed: ${tc.expectedDisposed}`),
          `Expected disposal notice for ${tc.expectedDisposed} in "${coldState.latency}"`
        );
      }
      console.log(`COLD ${tc.srcLang}->${tc.tgtLang}: "${tc.coldInput}" => "${coldState.output}" | ${coldState.latency}`);

      const warmState = await runUiTranslate(cdp, tc.srcLang, tc.tgtLang, tc.warmInput);
      assert.ok(warmState.status.startsWith('Status: Done'), `${tc.srcLang}-${tc.tgtLang} warm failed: ${warmState.output}`);
      assert.ok(warmState.output.trim().length > 0, `${tc.srcLang}-${tc.tgtLang} warm returned empty output`);
      assert.ok(warmState.latency.includes('cold: false'), `Expected cold: false, got ${warmState.latency}`);
      if (tc.srcLang === 'en' && tc.tgtLang === 'ml') {
        const cutoff = await cdp.evalJS(`(async () => {
          const engine = window.__localLingoEngine;
          const { runner, coldLoad } = await engine.loadIndicBundle({
            direction: 'en-ml', bundleId: engine.getStatus().activeIndicBundleId,
          });
          try {
            await runner.translate('The appointment is tomorrow morning.', 'en', 'ml', { maxNewTokens: 1 });
            return { coldLoad, warning: '' };
          } catch (error) {
            return { coldLoad, warning: error.message };
          }
        })()`);
        assert.equal(cutoff.coldLoad, false);
        assert.match(cutoff.warning, /Incomplete translation blocked/);
        const blocked = await runUiTranslate(cdp, 'en', 'ml', 'inspection '.repeat(400));
        assert.equal(blocked.status, 'Status: Error');
        assert.equal(blocked.output, '');
        assert.equal(await cdp.evalJS("document.getElementById('export-reviewed-btn').disabled"), true);
        assert.match(await cdp.evalJS("document.getElementById('review-banner').textContent"), /encoder limit/);
        const recovered = await runUiTranslate(cdp, 'en', 'ml',
          'Do not disconnect inverter INV-03 while grid export is -2.5 kW. '.repeat(4));
        assert.ok(recovered.status.startsWith('Status: Done'), recovered.status);
        assert.ok(recovered.latency.includes('cold: false'));
        assert.equal(recovered.output.split('INV-03').length - 1, 4);
        assert.equal(recovered.output.split('-2.5 kW').length - 1, 4);
      }
      console.log(`WARM ${tc.srcLang}->${tc.tgtLang}: "${tc.warmInput}" => "${warmState.output}" | ${warmState.latency}`);
    }

    // 2. Test real model inference with protected placeholders, signed values, solar glossary, and context-aware translation
    const dictPayload = {
      categories: readJson('starter-kit/dictionaries/categories.json'),
      glossary: readJson('starter-kit/dictionaries/glossary.json'),
      contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
    };

    const localizedChecks = await cdp.evalJS(`(async () => {
      const { engine, createDictionaryStore } = window.__localLingo;
      const store = createDictionaryStore(${JSON.stringify(dictPayload)});
      store.upsertGlossaryTerm({
        term: 'inverter',
        preferredTranslations: { ml: 'ഇൻവെർട്ടർ', hi: 'इन्वर्टर' },
        domains: ['solar'],
      });

      const cases = [
        {
          name: 'en-ml placeholders + solar',
          srcLang: 'en',
          tgtLang: 'ml',
          text: 'Prepared for {{customerName}}. Capacity is {{capacity}} kWp at inverter INV-03.',
          context: { enabled: true, domain: 'solar' },
          mustContain: ['{{customerName}}', '{{capacity}}', 'kWp', 'INV-03', 'ഇൻവെർട്ടർ'],
        },
        {
          name: 'en-hi signed values + SOC',
          srcLang: 'en',
          tgtLang: 'hi',
          text: 'Meter at inverter INV-03 read -2.5 kW and 125.4 kWh with 85% SOC.',
          context: { enabled: true, domain: 'solar' },
          mustContain: ['INV-03', '-2.5 kW', '125.4 kWh', '85%', 'SOC', 'इन्वर्टर'],
        },
        {
          name: 'en-ml context-on solar vs sewing',
          srcLang: 'en',
          tgtLang: 'ml',
          text: 'Check the string before inspection.',
          context: { enabled: true, domain: 'solar', hint: 'photovoltaic equipment' },
          mustContain: [],
        },
        {
          name: 'hi-en protected reverse',
          srcLang: 'hi',
          tgtLang: 'en',
          text: 'INV-03 पर -2.5 kW और 20% दर्ज किया गया।',
          context: { enabled: true, domain: 'solar' },
          mustContain: ['INV-03', '-2.5 kW', '20%'],
        },
      ];

      const results = [];
      for (const c of cases) {
        const res = await engine.translate({
          text: c.text,
          srcLang: c.srcLang,
          tgtLang: c.tgtLang,
          context: c.context,
          dictionaryStore: store,
        });
        results.push({ ...c, res });
      }
      return results;
    })()`);

    for (const item of localizedChecks) {
      console.log(
        `LOCALIZED [${item.name}]: "${item.res.text}" | raw="${item.res.rawText}" | valid=${item.res.localization.integrity.valid} | warnings=${JSON.stringify(item.res.warnings)} | ${item.res.metrics.inferenceMs} ms`
      );
      assert.equal(
        item.res.localization.integrity.valid,
        true,
        `Protected content failed in real inference for [${item.name}]: ${JSON.stringify(item.res.warnings)} (raw="${item.res.rawText}", restored="${item.res.text}")`
      );
      for (const expected of item.mustContain) {
        assert.ok(
          item.res.text.includes(expected),
          `Expected "${expected}" in real translated output for [${item.name}], got "${item.res.text}"`
        );
      }
    }

    // 3. Verify manual unload and error handling on unsupported pair
    await cdp.evalJS(`document.getElementById('unload-btn').click()`);
    await wait(200);
    const afterUnload = await cdp.evalJS(`window.__localLingoEngine.getStatus()`);
    assert.deepEqual(afterUnload.loadedDirections, [], 'Expected all models unloaded');
    assert.deepEqual(afterUnload.loadedIndicBundles, []);
    assert.equal(afterUnload.activeEngineFamily, null);
    assert.equal(afterUnload.activeDirection, null);
    assert.equal(await cdp.evalJS(`['translator-model','render-model-note','packs-model']
      .every(id => document.getElementById(id).textContent.includes('Model loaded: None'))`), true);

    const invalidCheck = await cdp.evalJS(`(async () => {
      const out = {};
      try {
        await window.__localLingoEngine.translate({ text: 'test', srcLang: 'ta', tgtLang: 'en' });
        out.unsupportedThrew = false;
      } catch (e) {
        out.unsupportedThrew = true;
      }
      try {
        await window.__localLingoEngine.translate({ text: 'Check the solar panel.', srcLang: 'ml', tgtLang: 'en' });
        out.mismatchThrew = false;
      } catch (e) {
        out.mismatchThrew = /Source language mismatch/.test(e.message);
      }
      return out;
    })()`);
    assert.equal(invalidCheck.unsupportedThrew, true, 'Unsupported pair ta-en must throw');
    assert.equal(invalidCheck.mismatchThrew, true, 'Source language mismatch must throw');

    assert.deepEqual(blockedExternal, [], `Unexpected external network attempts: ${blockedExternal.join(', ')}`);
    assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join('; ')}`);
    console.log('ALL_OFFLINE_CHECKS_PASSED');
  } finally {
    cdp?.close();
    try { chromeProc?.kill('SIGKILL'); } catch {}
    try { viteProc?.kill('SIGKILL'); } catch {}
    try { fs.rmSync(USER_DATA_DIR, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
