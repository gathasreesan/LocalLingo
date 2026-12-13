import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MARIAN_PORT = 4178;
const INDIC_PORT = 4188;
const CDP_PORT = 9228;
const USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'locallingo-it2-poc-'));

const TEST_CASES = [
  {
    id: 'C01_general_cold',
    category: 'general',
    src: 'കനത്ത മഴയെ തുടർന്ന് ഉച്ചയ്ക്ക് ശേഷം എല്ലാ ക്ലാസുകളും നിർത്തിവച്ചു.',
    expectedMeaning: 'Due to heavy rain, all classes were suspended after noon.',
    checks: { mustContainAny: ['rain', 'class'], forbidWrongAction: [] },
  },
  {
    id: 'C02_general_warm',
    category: 'general',
    src: 'അറ്റകുറ്റപ്പണികൾക്കായി നാളെ രാവിലെ ഒമ്പത് മണിക്ക് ഓഫീസ് തുറക്കും.',
    expectedMeaning: 'The office will open tomorrow morning at nine for maintenance.',
    checks: { mustContainAny: ['office', 'open'], forbidWrongAction: [] },
  },
  {
    id: 'C03_solar_export_temp',
    category: 'solar_negation_threshold',
    src: 'ഗ്രിഡ് കയറ്റുമതി സജീവമായിരിക്കുമ്പോൾ ഇൻവെർട്ടറിന്റെ താപനില 65 ഡിഗ്രി കവിയരുത്.',
    expectedMeaning: 'The inverter temperature must not exceed 65 degrees while grid export is active.',
    checks: { numbers: ['65'], negation: true, solarTerms: ['grid export', 'inverter'] },
  },
  {
    id: 'C04_negated_disconnect_id_signed',
    category: 'negation_disconnect_id_unit',
    src: 'ബാറ്ററി ചാർജ് -2.5 kW ആയിരിക്കുമ്പോൾ ഇൻവെർട്ടർ INV-03 ബന്ധം വിച്ഛേദിക്കരുത്.',
    expectedMeaning: 'Do not disconnect inverter INV-03 when battery charge is -2.5 kW.',
    checks: {
      ids: ['INV-03'],
      signedUnits: ['-2.5 kW'],
      negation: true,
      action: 'disconnect',
      solarTerms: ['battery', 'inverter'],
    },
  },
  {
    id: 'C05_connect_threshold_pct',
    category: 'connect_threshold',
    src: 'വോൾട്ടേജ് 20% നു താഴെയാണെങ്കിൽ മാത്രം ബാക്കപ്പ് ചാർജർ ബന്ധിപ്പിക്കുക.',
    expectedMeaning: 'Connect the backup charger only if the voltage is below 20%.',
    checks: { numbers: ['20%'], action: 'connect', threshold: 'below' },
  },
  {
    id: 'C06_disconnect_date_solar',
    category: 'disconnect_date',
    src: 'തകരാർ കണ്ടാൽ 2026-08-15 മുൻപായി സോളാർ പാനൽ ശൃംഖലയിൽ നിന്ന് വേർപെടുത്തുക.',
    expectedMeaning: 'If a fault is seen, disconnect the solar panel from the grid before 2026-08-15.',
    checks: { dates: ['2026-08-15'], action: 'disconnect', solarTerms: ['solar panel'] },
  },
  {
    id: 'C07_import_direction_pct',
    category: 'import_direction',
    src: 'സൗര പാനൽ കാര്യക്ഷമത 85% എത്തുമ്പോൾ ഗ്രിഡ് ഇറക്കുമതി കുറയ്ക്കുക.',
    expectedMeaning: 'Reduce grid import when solar panel efficiency reaches 85%.',
    checks: { numbers: ['85%'], solarTerms: ['grid import', 'solar panel'] },
  },
];

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttp(url, timeoutMs = 25000) {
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

function dirSizeBytes(dirPath) {
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const p = path.join(dirPath, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(p);
    else total += fs.statSync(p).size;
  }
  return total;
}

function checkStructuralAndSemanticHints(output, checks) {
  const lower = String(output || '').toLowerCase();
  const issues = [];

  for (const id of checks.ids || []) {
    if (!output.includes(id)) issues.push(`missing_id:${id}`);
  }
  for (const su of checks.signedUnits || []) {
    if (!output.includes(su)) issues.push(`missing_signed_unit:${su}`);
  }
  for (const n of checks.numbers || []) {
    if (!output.includes(n)) issues.push(`missing_num:${n}`);
  }
  for (const d of checks.dates || []) {
    if (!output.includes(d)) issues.push(`missing_date:${d}`);
  }
  if (checks.negation) {
    if (!/\b(do not|don't|must not|should not|not|never|avoid|cannot|prohibit)\b/i.test(lower)) {
      issues.push('missing_negation');
    }
  }
  if (checks.action === 'disconnect') {
    if (!/\b(disconnect|detach|isolate|unplug|cut off|separate)\b/i.test(lower)) {
      issues.push('missing_disconnect_verb');
    }
  }
  if (checks.action === 'connect') {
    if (!/\b(connect|plug in|attach|link)\b/i.test(lower)) {
      issues.push('missing_connect_verb');
    }
  }
  if (checks.threshold === 'below') {
    if (!/\b(below|under|less than)\b/i.test(lower)) {
      issues.push('missing_below_threshold');
    }
  }
  for (const term of checks.solarTerms || []) {
    if (!lower.includes(term)) issues.push(`missing_term:${term}`);
  }

  const structuralKeys = ['missing_id', 'missing_signed_unit', 'missing_num', 'missing_date', 'missing_negation'];
  const structuralPass = !issues.some((i) => structuralKeys.some((k) => i.startsWith(k)));
  return { structuralPass, semanticHintsOk: issues.length === 0, issues };
}

async function run() {
  assert.ok(fs.existsSync('dist/index.html'), 'dist/index.html missing; run npm.cmd run build first');
  assert.ok(fs.existsSync('experiments/indictrans2-poc/model/encoder_model.onnx'), 'IndicTrans2 model missing');

  const marianProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(MARIAN_PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const indicProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', '--config', 'experiments/indictrans2-poc/vite.config.mjs', '--host', '127.0.0.1'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  marianProc.stderr.on('data', (d) => process.stderr.write(`[marian-vite] ${d}`));
  indicProc.stderr.on('data', (d) => process.stderr.write(`[indic-vite] ${d}`));

  let chromeProc = null;
  let cdp = null;

  try {
    await waitForHttp(`http://127.0.0.1:${MARIAN_PORT}`);
    await waitForHttp(`http://127.0.0.1:${INDIC_PORT}`);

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
        url.startsWith(`http://127.0.0.1:${MARIAN_PORT}/`) ||
        url.startsWith(`http://127.0.0.1:${INDIC_PORT}/`) ||
        url.startsWith('blob:') ||
        url.startsWith('data:');
      if (isLocal) {
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {});
      } else {
        blockedExternal.push(url);
        await cdp
          .send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'InternetDisconnected' })
          .catch(() => {});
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

    // --- PART A: MarianMT (existing offline ml->en model) ---
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${MARIAN_PORT}` });
    for (let i = 0; i < 60; i++) {
      if (await cdp.evalJS(`Boolean(window.__localLingo?.engine)`)) break;
      await wait(200);
    }

    const marianResults = [];
    for (const tc of TEST_CASES) {
      const baseRes = await cdp.evalJS(
        `window.__localLingo.engine.translate({ text: ${JSON.stringify(tc.src)}, srcLang: 'ml', tgtLang: 'en', context: { enabled: false, domain: 'solar' } })`,
      );
      const enhRes = await cdp.evalJS(
        `window.__localLingo.engine.translate({ text: ${JSON.stringify(tc.src)}, srcLang: 'ml', tgtLang: 'en', context: { enabled: true, domain: 'solar' } })`,
      );
      marianResults.push({
        id: tc.id,
        baselineText: baseRes.text,
        baselineMetrics: baseRes.metrics,
        enhancedText: enhRes.text,
        enhancedMetrics: enhRes.metrics,
        enhancedStruct: enhRes.localization?.integrity?.valid,
        enhancedRisk: enhRes.localization?.semantic?.semanticRisk,
        enhancedReview: enhRes.localization?.semantic?.requiresReview,
        baselineCheck: checkStructuralAndSemanticHints(baseRes.text, tc.checks),
        enhancedCheck: checkStructuralAndSemanticHints(enhRes.text, tc.checks),
      });
    }
    await cdp.evalJS(`window.__localLingo.engine.unloadAll()`);

    // --- PART B: IndicTrans2 Distilled 200M INT8 WASM ---
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${INDIC_PORT}` });
    for (let i = 0; i < 60; i++) {
      if (await cdp.evalJS(`Boolean(window.__indicTransPoc)`)) break;
      await wait(200);
    }

    const loadInfo = await cdp.evalJS(`window.__indicTransPoc.loadModel()`);
    const indicResults = [];
    for (const tc of TEST_CASES) {
      const res = await cdp.evalJS(`window.__indicTransPoc.translate(${JSON.stringify(tc.src)})`);
      indicResults.push({
        id: tc.id,
        translatedText: res.translatedText,
        rawDecoded: res.rawDecoded,
        preprocessed: res.preprocessed,
        metrics: res.metrics,
        generatedTokens: res.generatedTokens,
        check: checkStructuralAndSemanticHints(res.translatedText, tc.checks),
      });
    }

    const marianModelBytes = dirSizeBytes(path.resolve('public/models/opus-mt-ml-en'));
    const indicModelBytes = dirSizeBytes(path.resolve('experiments/indictrans2-poc/model'));

    const report = {
      timestamp: new Date().toISOString(),
      modelSizes: {
        marianMlEnBytes: marianModelBytes,
        marianMlEnMiB: Number((marianModelBytes / (1024 * 1024)).toFixed(2)),
        indicTrans2IndicEnInt8Bytes: indicModelBytes,
        indicTrans2IndicEnInt8MiB: Number((indicModelBytes / (1024 * 1024)).toFixed(2)),
      },
      indicTrans2ColdLoad: loadInfo,
      marianColdLoadMs: marianResults[0]?.baselineMetrics?.loadMs ?? null,
      blockedExternalRequests: blockedExternal,
      consoleErrors,
      comparisons: TEST_CASES.map((tc, i) => ({
        id: tc.id,
        category: tc.category,
        src: tc.src,
        expectedMeaning: tc.expectedMeaning,
        marianBaseline: marianResults[i].baselineText,
        marianBaselineMs: marianResults[i].baselineMetrics.inferenceMs,
        marianEnhanced: marianResults[i].enhancedText,
        marianEnhancedMs: marianResults[i].enhancedMetrics.inferenceMs,
        marianEnhancedReview: marianResults[i].enhancedReview,
        marianCheck: marianResults[i].enhancedCheck,
        indicTrans2: indicResults[i].translatedText,
        indicTrans2Ms: indicResults[i].metrics.inferenceMs,
        indicTrans2TtftMs: indicResults[i].metrics.ttftMs,
        indicTrans2Check: indicResults[i].check,
      })),
    };

    fs.writeFileSync('experiments/indictrans2-poc/comparison-report.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));

    assert.equal(blockedExternal.length, 0, `Unexpected external network attempts: ${blockedExternal.join(', ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join(' | ')}`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) chromeProc.kill();
    marianProc.kill();
    indicProc.kill();
    try {
      fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
    } catch {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
