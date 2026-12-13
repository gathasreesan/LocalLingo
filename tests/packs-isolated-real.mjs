import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDictionaryStore } from '../src/localization/dictionaries.js';
import { fillRegionalDrafts } from '../src/localization/regionalTerms.js';
import { renderProposal } from '../src/proposals/renderer.js';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.ISOLATED_PACKS_PORT || 4187);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.ISOLATED_PACKS_CDP_PORT || 9237);
const USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'locallingo-packs-isolated-'));
const SAVE_EXAMPLES = process.argv.includes('--save-examples');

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

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.resolve(rel), 'utf8'));
}

function writeExampleArtifacts({ draftVariant, exportedDict }) {
  fs.mkdirSync(path.resolve('examples'), { recursive: true });

  const categories = {
    schemaVersion: exportedDict.categories?.schemaVersion ?? 1,
    locale: 'ml',
    translations: exportedDict.categories?.translations?.ml || {},
  };
  const glossary = (exportedDict.glossary?.terms || []).map((entry) => ({
    term: entry.term,
    definition: entry.definition || '',
    preserveExact: Boolean(entry.preserveExact),
    domains: entry.domains || ['general'],
    preferredTranslation: entry.preferredTranslations?.ml || '',
  }));

  const dictionaryFile = {
    schemaVersion: 1,
    locale: 'ml',
    dictionaryApprovals: exportedDict.dictionaryApprovals || {},
    categories,
    glossary,
    note: 'Generated from starter-kit/dictionaries + starter-kit/packs/ml + local Malayalam regional drafts. Requires explicit human approval in Glossary & Context before production use.',
  };

  // Reconstruct deterministic proposal preview from starter-kit/customers/customer_01.json without AI inference
  const customer01 = readJson('starter-kit/customers/customer_01.json');
  const starterCategories = readJson('starter-kit/dictionaries/categories.json');
  const starterGlossary = readJson('starter-kit/dictionaries/glossary.json');
  const starterContext = readJson('starter-kit/dictionaries/context_examples.json');
  const starterPackMl = readJson('starter-kit/packs/ml/categories.json');
  const store = createDictionaryStore({
    categories: starterCategories,
    glossary: starterGlossary,
    contextExamples: starterContext,
    packCategories: { ml: starterPackMl },
  });
  fillRegionalDrafts(store);

  const renderedPreview = renderProposal({
    templateVariant: draftVariant,
    customer: customer01,
    dictionaryStore: store,
    requireApproved: false,
  });

  const draftTemplatePayload = {
    exportKind: 'locallingo-template-variant-draft',
    note: 'Unapproved offline IndicTrans2 draft exported directly from Proposal Studio; human review/approval intentionally left unapproved (not fabricated).',
    variant: draftVariant,
  };

  const draftRenderedPayload = {
    exportKind: 'locallingo-proposal-preview-draft',
    note: 'Rendered deterministically from draft template + customer_01.json with model inference disabled and requireApproved=false (no fabricated human sign-off).',
    ...renderedPreview,
  };

  fs.writeFileSync(path.resolve('examples/annual_maintenance.ml.draft.json'), JSON.stringify(draftTemplatePayload, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.resolve('examples/dictionary.ml.json'), JSON.stringify(dictionaryFile, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.resolve('examples/proposal-customer_01-ml.draft.json'), JSON.stringify(draftRenderedPayload, null, 2) + '\n', 'utf8');

  const readme = [
    '# Saved Example JSON Artifacts (Malayalam Draft)',
    '',
    'These files were captured from genuine offline browser IndicTrans2 execution and deterministic rendering without modifying `starter-kit/`.',
    '',
    '- `annual_maintenance.ml.draft.json`: Separate Malayalam template draft (`annual_maintenance`, schemaVersion `1`) preserving `{{...}}` placeholders. Left in `draft` state so human review is never fabricated.',
    '- `dictionary.ml.json`: Separate Malayalam category and terminology dictionary exported independently of template files and customer records.',
    '- `proposal-customer_01-ml.draft.json`: Customer proposal JSON rendered deterministically against `starter-kit/customers/customer_01.json` without AI inference.',
    '',
    'To create an approved production copy, import `annual_maintenance.ml.draft.json` and `dictionary.ml.json` in Proposal Studio / Glossary & Context, verify all terms and numbers interactively, confirm Human Review, and click **Approve & Save Variant**.',
  ].join('\n');
  fs.writeFileSync(path.resolve('examples/README.md'), readme + '\n', 'utf8');
}

async function run() {
  assert.ok(fs.existsSync('dist/index.html'), 'Run npm.cmd run build before running tests.');

  const viteProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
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
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const wsUrl = await getPageWsUrl();
    cdp = new CDPClient(wsUrl);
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
    for (let i = 0; i < 80; i += 1) {
      if (await cdp.evalJS(`Boolean(window.__localLingo?.state)`)) break;
      await wait(250);
    }

    // 1. Malayalam-only isolated state (remove hi)
    const mlIsolated = await cdp.evalJS(`(async () => {
      const { engine, state } = window.__localLingo;
      await state.packManager.removePack('hi');
      await engine.unloadUnavailable();

      const dirs = ['en-ml', 'ml-en', 'en-hi', 'hi-en', 'ml-hi', 'hi-ml'];
      const readiness = Object.fromEntries(dirs.map((d) => [d, state.packManager.isDirectionReady(d, 'indictrans2').ready]));
      const shared = state.packManager.getSharedAssetUsage();

      const enMl = await engine.translate({
        text: 'Check inverter INV-03 at 5.5 kW before grid export.',
        srcLang: 'en',
        tgtLang: 'ml',
        engine: 'indictrans2',
        context: { enabled: true, domain: 'solar' },
        dictionaryStore: state.dictionaryStore,
      });
      const mlEn = await engine.translate({
        text: 'ഇൻവെർട്ടർ INV-03 5.5 kW പരിശോധിക്കുക.',
        srcLang: 'ml',
        tgtLang: 'en',
        engine: 'indictrans2',
        context: { enabled: true, domain: 'solar' },
        dictionaryStore: state.dictionaryStore,
      });

      const blockedErrors = {};
      for (const [srcLang, tgtLang, text] of [['en', 'hi', 'Check INV-03.'], ['ml', 'hi', 'പരിശോധിക്കുക.']]) {
        try {
          await engine.translate({ text, srcLang, tgtLang, engine: 'indictrans2', dictionaryStore: state.dictionaryStore });
          blockedErrors[srcLang + '-' + tgtLang] = null;
        } catch (err) {
          blockedErrors[srcLang + '-' + tgtLang] = err.message;
        }
      }

      return { readiness, shared, enMl, mlEn, blockedErrors };
    })()`);

    assert.deepEqual(mlIsolated.readiness, {
      'en-ml': true,
      'ml-en': true,
      'en-hi': false,
      'hi-en': false,
      'ml-hi': false,
      'hi-ml': false,
    });
    assert.ok(mlIsolated.enMl.text.includes('INV-03') && mlIsolated.enMl.text.includes('5.5'));
    assert.equal(mlIsolated.enMl.metrics.modelId, 'indictrans2-en-indic-int8');
    assert.equal(Boolean(mlIsolated.enMl.metrics.pivot), false);
    assert.ok(mlIsolated.mlEn.text.includes('INV-03') && mlIsolated.mlEn.text.includes('5.5'));
    assert.equal(mlIsolated.mlEn.metrics.modelId, 'indictrans2-indic-en-int8');
    assert.ok(mlIsolated.blockedErrors['en-hi'] && mlIsolated.blockedErrors['ml-hi'], 'Expected explicit unavailability errors for missing hi pack');
    assert.equal(mlIsolated.shared['indictrans2-en-indic-int8'], 1);
    console.log('PASS Isolated ml-only pack: en-ml & ml-en real IndicTrans2 inference + hi routes blocked');

    // Generate real Malayalam annual_maintenance draft via Proposal Studio before removing ml
    const draftCapture = await cdp.evalJS(`(async () => {
      document.querySelector('[data-tab="proposals"]').click();
      const byId = (id) => document.getElementById(id);
      byId('prop-template').value = 'annual_maintenance';
      byId('prop-template').dispatchEvent(new Event('change'));
      byId('prop-locale').value = 'ml';
      byId('prop-locale').dispatchEvent(new Event('change'));
      byId('gen-draft-btn').click();
      for (let i = 0; i < 600 && byId('gen-draft-btn').disabled; i += 1) {
        await new Promise((r) => setTimeout(r, 250));
      }
      const { variantStore, dictionaryStore } = window.__localLingo.state;
      const draftVariant = variantStore.getVariant('annual_maintenance', 1, 'ml');
      const exportedDict = dictionaryStore.exportState();
      return { draftVariant, exportedDict };
    })()`);
    assert.ok(draftCapture.draftVariant?.enginesUsed?.includes('indictrans2'));
    assert.equal(draftCapture.draftVariant.status, 'draft');
    console.log('PASS Captured genuine unapproved IndicTrans2 Malayalam template draft');

    if (SAVE_EXAMPLES) {
      writeExampleArtifacts(draftCapture);
      console.log('PASS Wrote examples/ JSON artifacts');
    }

    // Persist user glossary edit before switching to hi-only state so retention is tested across ml pack removal
    await cdp.evalJS(`(() => {
      const { state } = window.__localLingo;
      state.dictionaryStore.upsertGlossaryTerm({
        term: 'isolated pack check',
        definition: 'Verification entry for pack removal retention',
        preferredTranslations: { ml: 'ഐസൊലേറ്റഡ് പാക്ക് പരിശോധന' },
        domains: ['service'],
      });
      state.packManager.persistState();
    })()`);

    // 2. Switch to Hindi-only isolated state (remove ml, install/activate hi)
    const hiIsolated = await cdp.evalJS(`(async () => {
      const { engine, state } = window.__localLingo;
      await state.packManager.removePack('ml');
      await state.packManager.installPack('hi', { activate: true, verifyChecksums: true });
      await engine.unloadUnavailable();

      const dirs = ['en-ml', 'ml-en', 'en-hi', 'hi-en', 'ml-hi', 'hi-ml'];
      const readiness = Object.fromEntries(dirs.map((d) => [d, state.packManager.isDirectionReady(d, 'indictrans2').ready]));

      const enHi = await engine.translate({
        text: 'Check inverter INV-03 at 5.5 kW before grid export.',
        srcLang: 'en',
        tgtLang: 'hi',
        engine: 'indictrans2',
        context: { enabled: true, domain: 'solar' },
        dictionaryStore: state.dictionaryStore,
      });
      const hiEn = await engine.translate({
        text: 'इन्व्हर्टर INV-03 5.5 kW की जांच करें।',
        srcLang: 'hi',
        tgtLang: 'en',
        engine: 'indictrans2',
        context: { enabled: true, domain: 'solar' },
        dictionaryStore: state.dictionaryStore,
      });

      const blockedErrors = {};
      for (const [srcLang, tgtLang, text] of [['en', 'ml', 'Check INV-03.'], ['hi', 'ml', 'जांच करें।']]) {
        try {
          await engine.translate({ text, srcLang, tgtLang, engine: 'indictrans2', dictionaryStore: state.dictionaryStore });
          blockedErrors[srcLang + '-' + tgtLang] = null;
        } catch (err) {
          blockedErrors[srcLang + '-' + tgtLang] = err.message;
        }
      }

      const preservedTerm = state.dictionaryStore.getGlossaryTerms().find((t) => t.term === 'isolated pack check')?.preferredTranslations?.ml;
      const preservedDraft = state.variantStore.getVariant('annual_maintenance', 1, 'ml')?.status;
      return { readiness, enHi, hiEn, blockedErrors, preservedTerm, preservedDraft };
    })()`);

    assert.deepEqual(hiIsolated.readiness, {
      'en-ml': false,
      'ml-en': false,
      'en-hi': true,
      'hi-en': true,
      'ml-hi': false,
      'hi-ml': false,
    });
    assert.ok(hiIsolated.enHi.text.includes('INV-03') && hiIsolated.enHi.text.includes('5.5'));
    assert.equal(hiIsolated.enHi.metrics.modelId, 'indictrans2-en-indic-int8');
    assert.ok(hiIsolated.hiEn.text.includes('INV-03') && hiIsolated.hiEn.text.includes('5.5'));
    assert.equal(hiIsolated.hiEn.metrics.modelId, 'indictrans2-indic-en-int8');
    assert.ok(hiIsolated.blockedErrors['en-ml'] && hiIsolated.blockedErrors['hi-ml']);
    assert.equal(hiIsolated.preservedTerm, 'ഐസൊലേറ്റഡ് പാക്ക് പരിശോധന');
    assert.equal(hiIsolated.preservedDraft, 'draft');
    console.log('PASS Isolated hi-only pack: en-hi & hi-en real IndicTrans2 inference + saved ml assets retained');

    // 3. Reload persistence check
    await cdp.send('Page.reload');
    for (let i = 0; i < 80; i += 1) {
      if (await cdp.evalJS(`Boolean(window.__localLingo?.state)`)) break;
      await wait(250);
    }
    const postReload = await cdp.evalJS(`(() => {
      const { packManager, dictionaryStore, variantStore } = window.__localLingo.state;
      return {
        mlInstalled: packManager.getPackStatus('ml').installed,
        hiActive: packManager.getPackStatus('hi').active,
        preservedTerm: dictionaryStore.getGlossaryTerms().find((t) => t.term === 'isolated pack check')?.preferredTranslations?.ml,
        preservedDraft: variantStore.getVariant('annual_maintenance', 1, 'ml')?.status,
      };
    })()`);
    assert.equal(postReload.mlInstalled, false);
    assert.equal(postReload.hiActive, true);
    assert.equal(postReload.preservedTerm, 'ഐസൊലേറ്റഡ് പാക്ക് പരിശോധന');
    assert.equal(postReload.preservedDraft, 'draft');
    assert.deepEqual(blockedExternal, [], `Unexpected external requests: ${blockedExternal.join(', ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
    console.log('PASS Reload persistence, 0 external requests, 0 console errors');
    console.log('ALL_ISOLATED_PACK_REAL_TESTS_PASSED');
  } finally {
    try { cdp?.close(); } catch {}
    try { chromeProc?.kill(); } catch {}
    try { viteProc?.kill(); } catch {}
    try { fs.rmSync(USER_DATA_DIR, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
