import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.REG_PORT || 4188);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.REG_CDP_PORT || 9234);
const USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'locallingo-reg6-'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForHttp(url) {
  for (let i = 0; i < 60; i += 1) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await wait(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}
async function getPageWsUrl() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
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
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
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
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result?.value;
  }
  close() { this.ws.close(); }
}

async function run() {
  assert.ok(fs.existsSync('dist/index.html'), 'Run npm.cmd run build first.');
  const viteProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: 'ignore' }
  );
  let chromeProc = null;
  let cdp = null;

  try {
    await waitForHttp(BASE_URL);
    chromeProc = spawn(
      CHROME_PATH,
      ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${USER_DATA_DIR}`, '--no-first-run', '--no-sandbox', '--disable-gpu', 'about:blank'],
      { stdio: 'ignore' }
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
      const isLocal = url.startsWith(`${BASE_URL}/`) || url === BASE_URL || url.startsWith('blob:') || url.startsWith('data:');
      if (isLocal) {
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {});
      } else {
        blockedExternal.push(url);
        await cdp.send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'InternetDisconnected' }).catch(() => {});
      }
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') consoleErrors.push((p.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      consoleErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text);
    });

    await cdp.send('Page.navigate', { url: BASE_URL });
    for (let i = 0; i < 60; i += 1) {
      if (await cdp.evalJS(`Boolean(window.__localLingo?.state)`)) break;
      await wait(250);
    }

    const report = await cdp.evalJS(`(async () => {
      const { engine, state } = window.__localLingo;
      const store = state.dictionaryStore;
      store.upsertGlossaryTerm({ term: 'inverter', preferredTranslations: { ml: 'ഇൻവെർട്ടർ', hi: 'इन्वर्टर' }, domains: ['solar'] });
      store.upsertGlossaryTerm({ term: 'grid export', preferredTranslations: { ml: 'ഗ്രിഡ് കയറ്റുമതി', hi: 'ग्रिड निर्यात' }, domains: ['solar'] });
      store.upsertGlossaryTerm({ term: 'solar panel', preferredTranslations: { ml: 'സോളാർ പാനൽ', hi: 'सोलर पैनल' }, domains: ['solar'] });

      const cases = [
        {
          id: 'R01',
          srcLang: 'en',
          tgtLang: 'ml',
          text: 'Do not disconnect inverter INV-03 while grid export is -2.5 kW.',
          mustPreserve: ['INV-03', '-2.5 kW', 'ഇൻവെർട്ടർ', 'ഗ്രിഡ് കയറ്റുമതി'],
        },
        {
          id: 'R02',
          srcLang: 'en',
          tgtLang: 'ml',
          text: 'Disconnect battery {{proposalId}} if voltage drops below 20%.',
          mustPreserve: ['{{proposalId}}', '20%'],
        },
        {
          id: 'R03',
          srcLang: 'ml',
          tgtLang: 'en',
          text: 'ഗ്രിഡ് കയറ്റുമതി സജീവമായിരിക്കുമ്പോൾ ഇൻവെർട്ടറിന്റെ താപനില 80% മുകളിലാണെങ്കിൽ സിസ്റ്റം നിർത്തുക.',
          mustPreserve: ['80%'],
        },
        {
          id: 'R04',
          srcLang: 'en',
          tgtLang: 'hi',
          text: 'Do not connect inverter INV-03 if grid export drops below 125.4 kWh.',
          mustPreserve: ['INV-03', '125.4 kWh', 'इन्वर्टर', 'ग्रिड निर्यात'],
        },
        {
          id: 'R05',
          srcLang: 'hi',
          tgtLang: 'en',
          text: 'ग्रिड निर्यात सक्रिय होने पर इन्वर्टर INV-03 को डिस्कनेक्ट न करें।',
          mustPreserve: ['INV-03'],
        },
        {
          id: 'R06',
          srcLang: 'ml',
          tgtLang: 'hi',
          text: 'ഇൻവെർട്ടർ INV-03-ന്റെ ഔട്ട്പുട്ട് 20% കുറഞ്ഞു.',
          mustPreserve: ['INV-03', '20%'],
        },
        {
          id: 'R07',
          srcLang: 'hi',
          tgtLang: 'ml',
          text: 'इन्वर्टर INV-03 पर -2.5 kW और 85% दर्ज किया गया।',
          mustPreserve: ['INV-03', '-2.5 kW', '85%'],
        },
      ];

      const out = [];
      for (const c of cases) {
        const res = await engine.translate({
          text: c.text,
          srcLang: c.srcLang,
          tgtLang: c.tgtLang,
          context: { enabled: true, domain: 'solar' },
          dictionaryStore: store,
        });
        const statusAfter = engine.getStatus();
        out.push({
          id: c.id,
          dir: c.srcLang + '->' + c.tgtLang,
          source: c.text,
          output: res.text,
          pivotIntermediate: res.pivotIntermediate || null,
          structuralValid: res.localization.integrity.valid,
          semanticRisk: res.localization.semantic.semanticRisk,
          requiresReview: res.localization.semantic.requiresReview,
          reviewReasons: res.localization.semantic.reviewReasons,
          warnings: res.warnings,
          metrics: res.metrics,
          activeModelsCount: statusAfter.loadedDirections.length + statusAfter.loadedIndicBundles.length,
          mustPreserve: c.mustPreserve,
        });
      }

      // Verify MarianMT pivot fallback still works & unloads IndicTrans2 cleanly
      const marianPivot = await engine.translate({
        text: 'ഇൻവെർട്ടർ INV-03-ന്റെ ഔട്ട്പുട്ട് 20% കുറഞ്ഞു.',
        srcLang: 'ml',
        tgtLang: 'hi',
        engine: 'marianmt',
        context: { enabled: true, domain: 'solar' },
        dictionaryStore: store,
      });
      const statusAfterMarian = engine.getStatus();

      // Source mismatch guard check
      let mismatchBlocked = false;
      try {
        await engine.translate({ text: 'Check inverter INV-03.', srcLang: 'ml', tgtLang: 'hi' });
      } catch (e) {
        mismatchBlocked = /Source language mismatch/.test(e.message);
      }

      return { out, marianPivot, statusAfterMarian, mismatchBlocked };
    })()`);

    assert.equal(report.mismatchBlocked, true, 'Source mismatch must be blocked');
    for (const r of report.out) {
      console.log(
        `${r.id} [${r.dir}] (${r.metrics.engineFamily}:${r.metrics.modelId}) => "${r.output}" | struct=${r.structuralValid} | risk=${r.semanticRisk} | review=${r.requiresReview} | total=${r.metrics.totalMs}ms`
      );
      assert.ok(r.activeModelsCount <= 1, `Expected single model active, got ${r.activeModelsCount}`);
      if (r.pivotIntermediate) {
        console.log(`   pivot(en): "${r.pivotIntermediate}"`);
      }
      if (r.warnings.length) {
        console.log(`   warnings: ${r.warnings.join(' | ')}`);
      }
      for (const tok of r.mustPreserve) {
        assert.ok(r.output.includes(tok), `${r.id} (${r.dir}) missing "${tok}" in "${r.output}"`);
      }
      // Critical rule: any structural or semantic defect MUST require human review (never silently accepted)
      if (!r.structuralValid || r.semanticRisk !== 'low') {
        assert.equal(r.requiresReview, true, `${r.id} (${r.dir}) defect was not flagged for review`);
      }
      assert.equal(r.metrics.engineFamily, 'indictrans2');
      if (r.dir === 'ml->hi' || r.dir === 'hi->ml') {
        assert.equal(r.metrics.modelId, 'indictrans2-indic-indic-int8');
      }
    }

    assert.equal(report.marianPivot.metrics.engineFamily, 'marianmt');
    assert.equal(report.marianPivot.metrics.pivot, 'en');
    assert.equal(report.marianPivot.metrics.stages.length, 2);
    assert.equal(report.statusAfterMarian.loadedIndicBundles.length, 0, 'IndicTrans2 bundle must unload when switching to MarianMT');
    console.log(`MarianMT fallback pivot (ml->hi): "${report.marianPivot.text}" | total=${report.marianPivot.metrics.totalMs}ms`);

    assert.deepEqual(blockedExternal, [], `External requests: ${blockedExternal.join(', ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    console.log('ALL_6DIR_REGRESSION_PASSED');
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
