import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDictionaryStore } from '../src/localization/index.js';
import { evaluateSampleMetrics } from '../src/evaluation/metrics.js';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.BENCH6_PORT || 4192);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.BENCH6_CDP_PORT || 9236);
const USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'locallingo-bench6-'));

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.resolve(relPath), 'utf8'));
}

// Unseen general + technical test suite across all 6 directions.
// `ref` is NEVER sent to inference; used strictly post-inference for chrF++ scoring.
const SUITE = {
  'en-ml': [
    {
      id: 'EN_ML_G1',
      type: 'general',
      src: 'The technician arrived at noon to inspect the building.',
      ref: 'കെട്ടിടം പരിശോധിക്കാൻ ടെക്നീഷ്യൻ ഉച്ചയ്ക്ക് എത്തി.',
      protectedTerms: [],
    },
    {
      id: 'EN_ML_T1',
      type: 'technical',
      src: 'Do not disconnect inverter INV-03 while grid export is active at -2.5 kW for {{proposalId}}.',
      ref: '{{proposalId}} നായി ഗ്രിഡ് കയറ്റുമതി -2.5 kW ആയി സജീവമായിരിക്കുമ്പോൾ ഇൻവെർട്ടർ INV-03 ബന്ധം വിച്ഛേദിക്കരുത്.',
      protectedTerms: ['INV-03', '-2.5 kW', '{{proposalId}}'],
    },
    {
      id: 'EN_ML_T2',
      type: 'technical',
      src: 'Connect the solar panel battery if voltage falls below 20% before 2026-08-15.',
      ref: '2026-08-15 മുൻപായി വോൾട്ടേജ് 20% നു താഴെയാണെങ്കിൽ സോളാർ പാനൽ ബാറ്ററി ബന്ധിപ്പിക്കുക.',
      protectedTerms: ['20%', '2026-08-15'],
    },
  ],
  'ml-en': [
    {
      id: 'ML_EN_G1',
      type: 'general',
      src: 'അറ്റകുറ്റപ്പണികൾക്കായി നാളെ രാവിലെ ഒമ്പത് മണിക്ക് ഓഫീസ് തുറക്കും.',
      ref: 'The office will open tomorrow morning at 9 am for maintenance.',
      protectedTerms: [],
    },
    {
      id: 'ML_EN_T1',
      type: 'technical',
      src: 'ബാറ്ററി ചാർജ് -2.5 kW ആയിരിക്കുമ്പോൾ ഇൻവെർട്ടർ INV-03 ബന്ധം വിച്ഛേദിക്കരുത്.',
      ref: 'Do not disconnect inverter INV-03 when battery charge is -2.5 kW.',
      protectedTerms: ['INV-03', '-2.5 kW'],
    },
    {
      id: 'ML_EN_T2',
      type: 'technical',
      src: 'വോൾട്ടേജ് 20% നു താഴെയാണെങ്കിൽ മാത്രം 2026-08-15 മുൻപായി സോളാർ പാനൽ ബന്ധിപ്പിക്കുക.',
      ref: 'Only connect the solar panel before 2026-08-15 if the voltage is below 20%.',
      protectedTerms: ['20%', '2026-08-15'],
    },
  ],
  'en-hi': [
    {
      id: 'EN_HI_G1',
      type: 'general',
      src: 'The technician arrived at noon to inspect the building.',
      ref: 'तकनीशियन इमारत का निरीक्षण करने दोपहर में पहुंचा।',
      protectedTerms: [],
    },
    {
      id: 'EN_HI_T1',
      type: 'technical',
      src: 'Do not disconnect inverter INV-03 while grid export is active at -2.5 kW for {{proposalId}}.',
      ref: '{{proposalId}} के लिए जब ग्रिड निर्यात -2.5 kW पर सक्रिय हो तो इन्वर्टर INV-03 को डिस्कनेक्ट न करें।',
      protectedTerms: ['INV-03', '-2.5 kW', '{{proposalId}}'],
    },
    {
      id: 'EN_HI_T2',
      type: 'technical',
      src: 'Connect the solar panel battery if voltage falls below 20% before 2026-08-15.',
      ref: 'यदि वोल्टेज 2026-08-15 से पहले 20% से नीचे गिरता है तो सोलर पैनल बैटरी कनेक्ट करें।',
      protectedTerms: ['20%', '2026-08-15'],
    },
  ],
  'hi-en': [
    {
      id: 'HI_EN_G1',
      type: 'general',
      src: 'मरम्मत कार्य के लिए कल सुबह नौ बजे कार्यालय खुलेगा।',
      ref: 'The office will open tomorrow morning at 9 am for repair work.',
      protectedTerms: [],
    },
    {
      id: 'HI_EN_T1',
      type: 'technical',
      src: 'जब ग्रिड निर्यात -2.5 kW पर सक्रिय हो तो इन्वर्टर INV-03 को डिस्कनेक्ट न करें।',
      ref: 'Do not disconnect inverter INV-03 when grid export is active at -2.5 kW.',
      protectedTerms: ['INV-03', '-2.5 kW'],
    },
    {
      id: 'HI_EN_T2',
      type: 'technical',
      src: 'यदि वोल्टेज 20% से नीचे हो तो 2026-08-15 से पहले सोलर पैनल कनेक्ट करें।',
      ref: 'If voltage is below 20%, connect the solar panel before 2026-08-15.',
      protectedTerms: ['20%', '2026-08-15'],
    },
  ],
  'ml-hi': [
    {
      id: 'ML_HI_G1',
      type: 'general',
      src: 'അറ്റകുറ്റപ്പണികൾക്കായി നാളെ രാവിലെ ഒമ്പത് മണിക്ക് ഓഫീസ് തുറക്കും.',
      ref: 'मरम्मत कार्य के लिए कल सुबह नौ बजे कार्यालय खुलेगा।',
      protectedTerms: [],
    },
    {
      id: 'ML_HI_T1',
      type: 'technical',
      src: 'ബാറ്ററി ചാർജ് -2.5 kW ആയിരിക്കുമ്പോൾ ഇൻവെർട്ടർ INV-03 ബന്ധം വിച്ഛേദിക്കരുത്.',
      ref: 'जब बैटरी चार्ज -2.5 kW हो तो इन्वर्टर INV-03 को डिस्कनेक्ट न करें।',
      protectedTerms: ['INV-03', '-2.5 kW'],
    },
    {
      id: 'ML_HI_T2',
      type: 'technical',
      src: 'സൗര പാനൽ കാര്യക്ഷമത 85% എത്തുമ്പോൾ ഗ്രിഡ് ഇറക്കുമതി കുറയ്ക്കുക.',
      ref: 'जब सोलर पैनल की दक्षता 85% तक पहुंचे तो ग्रिड आयात कम करें।',
      protectedTerms: ['85%'],
    },
  ],
  'hi-ml': [
    {
      id: 'HI_ML_G1',
      type: 'general',
      src: 'मरम्मत कार्य के लिए कल सुबह नौ बजे कार्यालय खुलेगा।',
      ref: 'അറ്റകുറ്റപ്പണികൾക്കായി നാളെ രാവിലെ ഒമ്പത് മണിക്ക് ഓഫീസ് തുറക്കും.',
      protectedTerms: [],
    },
    {
      id: 'HI_ML_T1',
      type: 'technical',
      src: 'जब ग्रिड निर्यात -2.5 kW पर सक्रिय हो तो इन्वर्टर INV-03 को डिस्कनेक्ट न करें।',
      ref: 'ഗ്രിഡ് കയറ്റുമതി -2.5 kW ആയി സജീവമായിരിക്കുമ്പോൾ ഇൻവെർട്ടർ INV-03 ബന്ധം വിച്ഛേദിക്കരുത്.',
      protectedTerms: ['INV-03', '-2.5 kW'],
    },
    {
      id: 'HI_ML_T2',
      type: 'technical',
      src: 'यदि वोल्टेज 85% से ऊपर हो तो सोलर पैनल को बंद करें।',
      ref: 'വോൾട്ടേജ് 85% നു മുകളിലാണെങ്കിൽ സോളാർ പാനൽ നിർത്തുക.',
      protectedTerms: ['85%'],
    },
  ],
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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

function checkTargetScriptClean(text, tgtLang) {
  if (tgtLang === 'ml') {
    return /[\u0D00-\u0D7F]/.test(text) && !/[\u0900-\u097F]/.test(text);
  }
  if (tgtLang === 'hi') {
    return /[\u0900-\u097F]/.test(text) && !/[\u0D00-\u0D7F]/.test(text);
  }
  return /[A-Za-z]/.test(text) && !/[\u0D00-\u0D7F\u0900-\u097F]/.test(text);
}

function avg(arr) {
  const valid = arr.filter((n) => typeof n === 'number' && Number.isFinite(n));
  return valid.length ? Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2)) : null;
}

function assetSizeById(catalog) {
  const sizes = {};
  for (const a of catalog.assets || []) {
    sizes[a.id] = (a.files || []).reduce((s, f) => s + Number(f.size || 0), 0);
  }
  return sizes;
}

async function run() {
  assert.ok(fs.existsSync('dist/index.html'), 'Run npm.cmd run build first.');
  const catalog = readJson('public/packs/catalog.json');
  const assetSizes = assetSizeById(catalog);
  const store = createDictionaryStore({
    categories: readJson('starter-kit/dictionaries/categories.json'),
    glossary: readJson('starter-kit/dictionaries/glossary.json'),
    contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
  });

  const viteProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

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
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    cdp = new CDPClient(await getPageWsUrl());
    await cdp.connect();

    const blockedExternal = [];
    const consoleErrors = [];

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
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
        await cdp.send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'InternetDisconnected' }).catch(() => {});
      }
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        consoleErrors.push((params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      consoleErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text);
    });

    await cdp.send('Page.navigate', { url: BASE_URL });
    for (let i = 0; i < 80; i += 1) {
      if (await cdp.evalJS(`Boolean(window.__localLingo?.state)`)) break;
      await wait(250);
    }

    const configs = [
      { key: 'marianmt_baseline', engine: 'marianmt', contextEnabled: false },
      { key: 'marianmt_enhanced', engine: 'marianmt', contextEnabled: true },
      { key: 'indictrans2_raw', engine: 'indictrans2', contextEnabled: false },
      { key: 'indictrans2_enhanced', engine: 'indictrans2', contextEnabled: true },
    ];

    const records = [];
    const summaryByDirection = {};

    for (const [dir, items] of Object.entries(SUITE)) {
      const [srcLang, tgtLang] = dir.split('-');
      summaryByDirection[dir] = {};

      for (const cfg of configs) {
        await cdp.evalJS(`window.__localLingo.engine.unloadAll()`);
        const cfgRecords = [];

        for (const item of items) {
          const out = await cdp.evalJS(`
            (async () => {
              const res = await window.__localLingo.engine.translate({
                text: ${JSON.stringify(item.src)},
                srcLang: ${JSON.stringify(srcLang)},
                tgtLang: ${JSON.stringify(tgtLang)},
                engine: ${JSON.stringify(cfg.engine)},
                context: {
                  enabled: ${cfg.contextEnabled},
                  domain: ${JSON.stringify(item.type === 'general' ? 'general' : 'solar')},
                  protectedTerms: ${JSON.stringify(item.protectedTerms)},
                },
                dictionaryStore: window.__localLingo.state.dictionaryStore,
              });
              const status = window.__localLingo.engine.getStatus();
              return { res, status };
            })()
          `);

          const activeModelCount =
            (out.status.loadedDirections?.length || 0) + (out.status.loadedIndicBundles?.length || 0);
          assert.ok(activeModelCount <= 1, `Single-model constraint violated: ${JSON.stringify(out.status)}`);

          const evalM = evaluateSampleMetrics({
            sourceText: item.src,
            referenceText: item.ref,
            outputText: out.res.text,
            srcLang,
            tgtLang,
            protectedTerms: item.protectedTerms,
            dictionaryStore: store,
            domain: item.type === 'general' ? 'general' : 'solar',
          });

          const scriptClean = checkTargetScriptClean(out.res.text, tgtLang);

          const rec = {
            direction: dir,
            mode: cfg.key,
            id: item.id,
            type: item.type,
            src: item.src,
            ref: item.ref,
            output: out.res.text,
            modelId: out.res.metrics.modelId,
            coldLoad: out.res.metrics.coldLoad,
            loadMs: out.res.metrics.loadMs,
            inferenceMs: out.res.metrics.inferenceMs,
            chrfPlusPlus: evalM.semantic?.chrfPlusPlus ?? null,
            glossaryAccuracy: evalM.semantic?.glossaryAccuracy ?? null,
            structuralValid: Boolean(out.res.localization?.integrity?.valid && evalM.structural?.passed),
            negationConsistent: evalM.structural?.negationConsistent,
            energyFlowConsistent: evalM.structural?.energyFlowConsistent,
            semanticRisk: out.res.localization?.semantic?.semanticRisk || 'low',
            requiresReview: Boolean(out.res.localization?.semantic?.requiresReview),
            scriptClean,
            warnings: out.res.warnings,
          };
          records.push(rec);
          cfgRecords.push(rec);
        }

        const coldLoads = cfgRecords.filter((r) => r.coldLoad).map((r) => r.loadMs);
        const warmInf = cfgRecords.filter((r) => !r.coldLoad).map((r) => r.inferenceMs);
        summaryByDirection[dir][cfg.key] = {
          avgChrfPlusPlus: avg(cfgRecords.map((r) => r.chrfPlusPlus)),
          avgGlossaryAccuracy: avg(cfgRecords.map((r) => r.glossaryAccuracy)),
          structuralPassRate: avg(cfgRecords.map((r) => (r.structuralValid ? 100 : 0))),
          scriptCleanRate: avg(cfgRecords.map((r) => (r.scriptClean ? 100 : 0))),
          coldLoadMs: coldLoads.length ? coldLoads[0] : null,
          avgWarmInferenceMs: avg(warmInf.length ? warmInf : cfgRecords.map((r) => r.inferenceMs)),
          reviewFlaggedCount: cfgRecords.filter((r) => r.requiresReview).length,
          modelId: cfgRecords[0]?.modelId || null,
        };
      }
    }

    const report = {
      timestamp: new Date().toISOString(),
      assetSizesBytes: assetSizes,
      blockedExternalRequests: blockedExternal,
      consoleErrors,
      summaryByDirection,
      records,
    };

    fs.writeFileSync('benchmarks/indictrans2-vs-marianmt-6dir.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(summaryByDirection, null, 2));
    console.log('SAVED benchmarks/indictrans2-vs-marianmt-6dir.json');

    assert.equal(blockedExternal.length, 0, `Blocked external URLs: ${blockedExternal.join(', ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join(' | ')}`);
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
