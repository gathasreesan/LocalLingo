import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.E2E_PORT || 4185);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9231);
const USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'locallingo-e2e-'));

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

async function run() {
  assert.ok(fs.existsSync('dist/index.html'), 'Run npm.cmd run build first.');

  const viteProc = process.env.E2E_EXISTING_PREVIEW ? null : spawn(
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

    await cdp.send('Page.navigate', { url: BASE_URL });

    // Wait for async app bootstrap
    let booted = false;
    for (let i = 0; i < 80; i += 1) {
      booted = await cdp.evalJS(`Boolean(window.__localLingo?.state)`);
      if (booted) break;
      await wait(250);
    }
    if (!booted) {
      const html = await cdp.evalJS(`document.body.innerHTML`);
      console.error('BOOT_TIMEOUT_HTML:', html);
      console.error('BOOT_CONSOLE_ERRORS:', consoleErrors);
    }
    assert.equal(booted, true, 'App failed to bootstrap');
    if (process.env.LIVE_QA) {
      const { liveQA } = await import('./live-qa.mjs');
      await liveQA(cdp, BASE_URL);
      assert.deepEqual(blockedExternal, []);
      assert.deepEqual(consoleErrors, []);
      console.log('LIVE_QA_OK');
      return;
    }

    // Check navigation and layout in the same offline session as the workflow tests.
    for (const width of [360, 768, 1024, 1440]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
      await wait(100);
      const layout = await cdp.evalJS(`(() => {
        const menu = document.querySelector('#menu');
        const mobile = matchMedia('(max-width:900px)').matches;
        const failures = [];
        if (mobile) {
          menu.click();
          if (!document.activeElement.matches('.nav-tab.active')) failures.push('drawer focus');
          document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}));
          if (document.activeElement !== menu) failures.push('Escape');
        }
        for (const tab of document.querySelectorAll('.nav-tab')) {
          if (mobile) menu.click();
          tab.click();
          if (!tab.matches('[aria-current=page]') || document.querySelector('#view-' + tab.dataset.tab).hidden ||
              document.documentElement.scrollWidth > document.documentElement.clientWidth ||
              menu.getAttribute('aria-expanded') !== 'false') failures.push(tab.dataset.tab);
        }
        return failures;
      })()`);
      assert.deepEqual(layout, [], 'Responsive layout at ' + width + 'px');
    }
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await wait(100);
    console.log('PASS Desktop, tablet and phone navigation, focus and layout');

    // View 4: Language Packs — storage clarity, timestamps, SHA-256 progress, failure recovery & full pack lifecycle
    await cdp.evalJS(`document.querySelector('[data-tab="packs"]').click()`);
    const packsSummary = await cdp.evalJS(`({
      text: document.getElementById('view-packs').textContent,
      hasReadableTime: Boolean(document.querySelector('#view-packs time[datetime]')),
      ml: window.__localLingo.state.packManager.getPackStatus('ml'),
      hi: window.__localLingo.state.packManager.getPackStatus('hi'),
    })`);
    assert.equal(packsSummary.ml.active, true);
    assert.equal(packsSummary.ml.integrityValid, true);
    assert.equal(packsSummary.hi.active, true);
    assert.equal(packsSummary.hi.integrityValid, true);
    assert.equal(packsSummary.hasReadableTime, true);
    assert.ok(packsSummary.text.includes('shared across ml/hi'));
    assert.ok(packsSummary.text.includes('optional routes'));
    assert.ok(packsSummary.text.includes('ta: unsupported'));
    assert.ok(packsSummary.text.includes('sw: unsupported'));

    // Verify SHA-256 shows inline progress during hashing and restores controls + banner-ok afterward
    await cdp.evalJS(`document.querySelector('#packs-list button[data-pack-act="validate"][data-locale="hi"]').click()`);
    let sawProgress = false;
    let validateFinished = false;
    let lastProg = '';
    for (let i = 0; i < 120; i += 1) {
      const stateSnap = await cdp.evalJS(`({
        disabled: document.querySelector('#view-packs fieldset').disabled,
        hasProg: Boolean(document.querySelector('[data-pack-progress-bar="hi"]')),
        progText: document.querySelector('[data-pack-progress-text="hi"]')?.textContent || '',
      })`);
      if (stateSnap.hasProg && stateSnap.progText.includes('Verifying SHA-256')) sawProgress = true;
      if (stateSnap.progText && stateSnap.progText !== lastProg) lastProg = stateSnap.progText;
      if (!stateSnap.disabled && !stateSnap.hasProg) {
        validateFinished = true;
        break;
      }
      await wait(500);
    }
    assert.equal(sawProgress, true, 'Expected live inline progress bar & text during SHA-256 verification');
    assert.equal(validateFinished, true, 'Timed out waiting for Verify SHA-256 to finish and restore controls');
    const postValidate = await cdp.evalJS(`({
      disabled: document.querySelector('#view-packs fieldset').disabled,
      btnDisabled: document.querySelector('#packs-list button[data-pack-act="validate"][data-locale="hi"]').disabled,
      statusText: document.getElementById('packs-status').textContent,
      statusClass: document.getElementById('packs-status').className,
      hiChecksum: window.__localLingo.state.packManager.getPackStatus('hi').checksumVerified,
    })`);
    assert.equal(postValidate.disabled, false);
    assert.equal(postValidate.btnDisabled, false);
    assert.equal(postValidate.statusClass, 'banner-ok');
    assert.equal(postValidate.hiChecksum, true);

    // Deactivate -> Activate -> Remove -> Install full lifecycle on hi
    await cdp.evalJS(`document.querySelector('#packs-list button[data-pack-act="deactivate"][data-locale="hi"]').click()`);
    await wait(150);
    assert.equal(await cdp.evalJS(`window.__localLingo.state.packManager.getPackStatus('hi').active`), false);
    assert.equal(await cdp.evalJS(`document.querySelector('#packs-list button[data-pack-act="activate"][data-locale="hi"]').hidden`), false);

    await cdp.evalJS(`document.querySelector('#packs-list button[data-pack-act="activate"][data-locale="hi"]').click()`);
    let activateFinished = false;
    for (let i = 0; i < 120; i += 1) {
      if (!(await cdp.evalJS(`document.querySelector('#view-packs fieldset').disabled`))) {
        activateFinished = true;
        break;
      }
      await wait(500);
    }
    assert.equal(activateFinished, true, 'Timed out waiting for Activate to finish and restore controls');
    assert.equal(await cdp.evalJS(`window.__localLingo.state.packManager.getPackStatus('hi').active`), true);

    await cdp.evalJS(`(() => {
      const orig = window.confirm;
      window.confirm = () => true;
      try {
        document.querySelector('#packs-list button[data-pack-act="remove"][data-locale="hi"]').click();
      } finally {
        window.confirm = orig;
      }
    })()`);
    await wait(150);
    assert.equal(await cdp.evalJS(`window.__localLingo.state.packManager.getPackStatus('hi').installed`), false);
    assert.equal(await cdp.evalJS(`document.querySelector('#packs-list button[data-pack-act="install"][data-locale="hi"]').hidden`), false);

    await cdp.evalJS(`document.querySelector('#packs-list button[data-pack-act="install"][data-locale="hi"]').click()`);
    let installFinished = false;
    for (let i = 0; i < 120; i += 1) {
      if (!(await cdp.evalJS(`document.querySelector('#view-packs fieldset').disabled`))) {
        installFinished = true;
        break;
      }
      await wait(500);
    }
    assert.equal(installFinished, true, 'Timed out waiting for Install to finish and restore controls');
    assert.equal(await cdp.evalJS(`window.__localLingo.state.packManager.getPackStatus('hi').active`), true);

    // Invalid manifest import shows error feedback and restores controls cleanly
    await cdp.evalJS(`(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['{invalid-json'], 'broken.json', { type: 'application/json' }));
      const inp = document.getElementById('pack-import-file');
      inp.files = dt.files;
      document.getElementById('pack-import-btn').click();
    })()`);
    await wait(150);
    const errState = await cdp.evalJS(`({
      disabled: document.querySelector('#view-packs fieldset').disabled,
      btnDisabled: document.getElementById('pack-import-btn').disabled,
      fbClass: document.getElementById('pack-import-feedback').className,
      fbText: document.getElementById('pack-import-feedback').textContent,
      statusClass: document.getElementById('packs-status').className,
    })`);
    assert.equal(errState.disabled, false);
    assert.equal(errState.btnDisabled, false);
    assert.equal(errState.fbClass, 'banner-error');
    assert.ok(errState.fbText.includes('Manifest import error'));
    assert.equal(errState.statusClass, 'banner-error');
    console.log('PASS View 4 (Language Packs): progress, control restore, lifecycle, error recovery, ml & hi active; ta/sw unsupported');

    // View 3: Glossary & Context persistence across reload
    await cdp.evalJS(`document.querySelector('[data-tab="glossary"]').click()`);
    await cdp.evalJS(`
      document.getElementById('toggle-term').click();
      document.getElementById('new-term').value = 'surge arrester';
      document.getElementById('new-def').value = 'Overvoltage protection';
      document.getElementById('new-ml').value = 'സർജ് അറസ്റ്റർ';
      document.getElementById('add-term-btn').click();
    `);
    await cdp.send('Page.reload');
    for (let i = 0; i < 60; i += 1) {
      if (await cdp.evalJS(`Boolean(window.__localLingo?.state)`)) break;
      await wait(250);
    }
    const persistedTerm = await cdp.evalJS(`
      window.__localLingo.state.dictionaryStore.getGlossaryTerms().find(t => t.term === 'surge arrester')?.preferredTranslations?.ml
    `);
    assert.equal(await cdp.evalJS(`(() => {
      const search = document.getElementById('gl-search');
      search.value = 'Overvoltage protection';
      search.dispatchEvent(new Event('input'));
      const match = document.getElementById('gl-table-wrap').textContent.includes('surge arrester');
      search.value = '';
      search.dispatchEvent(new Event('input'));
      return match;
    })()`), true);
    assert.equal(persistedTerm, 'സർജ് അറസ്റ്റർ');
    // A change event on blur must leave the next field in the document.
    assert.equal(await cdp.evalJS(`(() => {
      for (const selector of ['[data-gl-lang]', '[data-cat-lang]', '#proposal-terms input[data-group]']) {
        const [first, next] = document.querySelectorAll(selector);
        first.value += ' ';
        first.dispatchEvent(new Event('change', { bubbles: true }));
        if (!next.isConnected || first.value !== first.value.trim()) return false;
      }
      return true;
    })()`), true);
    console.log('PASS View 3 (Glossary & Context): user edit persisted across reload');

    // View 2: Proposal Studio — 5 templates, 10 customers, approve & render with model unloaded
    await cdp.evalJS(`document.querySelector('[data-tab="proposals"]').click()`);
    const propCounts = await cdp.evalJS(`({
      templates: document.getElementById('prop-template').options.length,
      customers: document.getElementById('prop-customer').options.length,
    })`);
    assert.equal(propCounts.templates, 5);
    assert.equal(propCounts.customers, 10);

    await cdp.evalJS(`
      document.getElementById('prop-locale').value = 'en';
      document.getElementById('prop-locale').dispatchEvent(new Event('change'));
      document.getElementById('gen-draft-btn').click();
    `);
    await wait(200);
    await cdp.evalJS(`
      document.getElementById('approve-tpl-btn').click();
      document.getElementById('render-prop-btn').click();
    `);
    const renderedCheck = await cdp.evalJS(`({
      note: document.getElementById('render-model-note').textContent,
      preview: document.getElementById('proposal-preview').textContent,
      loaded: window.__localLingoEngine.getStatus().loadedDirections,
    })`);
    assert.deepEqual(renderedCheck.loaded, []);
    assert.ok(renderedCheck.note.includes('without AI inference'));
    assert.ok(renderedCheck.preview.includes('DEMO-P-001'));
    const workflow = await cdp.evalJS(`(async () => {
      const byId = id => document.getElementById(id);
      const state = window.__localLingo.state;
      const change = (id, index) => {
        byId(id).selectedIndex = index;
        byId(id).dispatchEvent(new Event('change'));
      };
      const blocked = () => byId('export-rendered-btn').disabled && !byId('proposal-preview').textContent;
      const originalClick = HTMLAnchorElement.prototype.click;
      let download;
      HTMLAnchorElement.prototype.click = function () { download = fetch(this.href).then(res => res.json()); };
      try {
        change('prop-customer', 1);
        const switched = blocked();
        byId('render-prop-btn').click();
        byId('export-rendered-btn').click();
        const exported = await download;
        download = null;
        const customer = state.customers[1];
        const site = customer.siteId;
        customer.siteId += '-changed';
        byId('export-rendered-btn').click();
        const staleBlocked = !download && blocked();
        customer.siteId = site;
        change('prop-locale', 0);
        const localeBlocked = blocked();
        byId('prop-locale').value = 'en';
        byId('prop-locale').dispatchEvent(new Event('change'));
        byId('render-prop-btn').click();
        change('prop-template', 1);
        const templateBlocked = blocked();
        change('prop-template', 0);
        byId('render-prop-btn').click();
        return { switched, staleBlocked, localeBlocked, templateBlocked,
          customer: exported?.customerId, expected: customer.customerId,
          site: exported?.resolvedVariables.siteId, expectedSite: site,
          reused: !byId('export-rendered-btn').disabled, models: state.engine.getStatus().loadedModels };
      } finally {
        HTMLAnchorElement.prototype.click = originalClick;
      }
    })()`);
    assert.ok(workflow.switched && workflow.staleBlocked && workflow.localeBlocked && workflow.templateBlocked);
    assert.equal(workflow.customer, workflow.expected);
    assert.equal(workflow.site, workflow.expectedSite);
    assert.equal(workflow.reused, true);
    assert.deepEqual(workflow.models, []);

    const editedProposal = await cdp.evalJS(`(() => {
      const title = document.getElementById('ed-title');
      title.value += ' (edited)';
      title.dispatchEvent(new Event('input', { bubbles: true }));
      return {
        blocked: document.getElementById('export-rendered-btn').disabled,
        preview: document.getElementById('proposal-preview').textContent,
      };
    })()`);
    assert.deepEqual(editedProposal, { blocked: true, preview: '' });
    const regional = await cdp.evalJS(`(async () => {
      const { dictionaryStore, variantStore, templates, customers, engine } = window.__localLingo.state;
      const byId = id => document.getElementById(id);
      const click = id => byId(id).click();
      const select = (id, value) => {
        byId(id).value = value;
        byId(id).dispatchEvent(new Event('change'));
      };
      const check = (ok, msg) => {
        if (!ok) throw new Error(msg + ': ' + byId('variant-review').textContent + ' ' + byId('prop-alert').textContent);
      };
      const tpl = templates[0];
      const current = () => variantStore.getVariant(tpl.templateId, tpl.schemaVersion, 'ml');
      const approve = byId('approve-tpl-btn');
      const confirm = byId('confirm-risk-review-btn');
      const exportButton = byId('export-rendered-btn');
      select('prop-customer', customers[0].customerId);
      select('prop-locale', 'ml');
      check(approve.disabled, 'Missing variant must block approval');
      click('gen-draft-btn');
      for (let i = 0; i < 600 && byId('gen-draft-btn').disabled; i++) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      check(current()?.enginesUsed.includes('indictrans2'), 'Expected actual IndicTrans2 draft');
      check(!byId('validate-tpl-btn').disabled, 'Validation should be available for a draft');
      click('validate-tpl-btn');
      check(current().validation.valid, 'Draft structural validation failed');
      check(approve.disabled && confirm.disabled && !dictionaryStore.isApproved('ml'), 'Dictionary review required');
      const generated = current().generatedTexts;
      check(generated['blocks.recipient.translatedText'].includes('{{proposalId}}'), 'Missing reference');
      check(generated['blocks.services.columns.quantity'] === 'എണ്ണം', 'Incorrect quantity');
      byId('proposal-dictionary').open = true;
      check(byId('proposal-terms').querySelectorAll('input[data-id]').length === 15, 'Missing regional labels');
      click('approve-proposal-dictionary');
      check(dictionaryStore.isApproved('ml') && !confirm.disabled && approve.disabled, 'Human review not enabled');
      confirm.click();
      check(!approve.disabled, 'Approval did not refresh');
      approve.click();
      check(current().status === 'approved' && current().riskAssessment.reviewed, 'Approval missing');
      await engine.unloadAll();
      click('render-prop-btn');
      const first = !exportButton.disabled && byId('proposal-preview').textContent.includes(customers[0].proposalId);
      select('prop-customer', customers[1].customerId);
      check(exportButton.disabled, 'Stale customer export');
      click('render-prop-btn');
      check(!exportButton.disabled && !engine.getStatus().loadedModels.length, 'Re-render failed or loaded model');
      const original = HTMLAnchorElement.prototype.click;
      let download;
      try {
        HTMLAnchorElement.prototype.click = function () { download = fetch(this.href).then(res => res.json()); };
        exportButton.click();
        const proposal = await download;
        const amounts = proposal?.totals.numeric;
        check(proposal.currency === 'INR' && amounts.subtotal === 16000 && amounts.discount === 800 &&
          amounts.tax === 0 && amounts.total === 15200 && proposal.blocks.find(b => b.type === 'serviceTable').rows.length === 4,
          'Customer 02 regional export has incorrect billing or service rows');
        check(proposal?.locale === 'ml' && proposal.customerId === customers[1].customerId &&
          proposal.proposalId === customers[1].proposalId && proposal.title === current().translatedTitle &&
          proposal.resolvedVariables.siteId === customers[1].siteId, 'Incorrect regional export');
      } finally {
        HTMLAnchorElement.prototype.click = original;
      }
      const input = document.querySelector('[data-cat-lang="ml"][data-cat-group="plantCategory"]');
      input.value = 'Reviewed label';
      input.dispatchEvent(new Event('change'));
      const invalidated = exportButton.disabled && !dictionaryStore.isApproved('ml') && byId('render-prop-btn').disabled;
      document.querySelector('[data-approve-dict="ml"]').click();
      click('render-prop-btn');
      return { first, invalidated, reused: !exportButton.disabled, loaded: engine.getStatus().loadedModels };
    })()`);
    assert.deepEqual(regional, { first: true, invalidated: true, reused: true, loaded: [] });
    await cdp.send('Page.reload');
    for (let i = 0; i < 60; i++) {
      await wait(200);
      if (await cdp.evalJS('Boolean(window.__localLingo?.state)')) break;
    }
    await cdp.evalJS(`document.querySelector('[data-tab="proposals"]').click()`);
    const reopened = await cdp.evalJS(`(async () => {
      const state = window.__localLingo.state;
      const hindi = document.querySelector('[data-gl-lang="hi"][data-gl-term="inverter"]');
      hindi.value += ' (HI)';
      hindi.dispatchEvent(new Event('change'));
      document.getElementById('render-prop-btn').click();
      const original = HTMLAnchorElement.prototype.click;
      let download;
      try {
        HTMLAnchorElement.prototype.click = function () { download = fetch(this.href).then(res => res.json()); };
        document.getElementById('export-rendered-btn').click();
        const file = await download;
        if (file?.locale !== 'ml' || file?.proposalId !== state.customers[0].proposalId ||
            file?.title !== state.variantStore.listVariants({ locale: 'ml' })[0].translatedTitle) {
          throw new Error('Reopened Malayalam export did not match the approved variant and customer');
        }
      } finally {
        HTMLAnchorElement.prototype.click = original;
      }
      return { enabled: !document.getElementById('export-rendered-btn').disabled,
        loaded: window.__localLingo.engine.getStatus().loadedModels };
    })()`);
    assert.deepEqual(reopened, { enabled: true, loaded: [] });
    const recheck = await cdp.evalJS(`(() => {
      const byId = id => document.getElementById(id);
      const input = document.querySelector('[data-block-id="recipient"]');
      const change = value => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const saved = input.value;
      change(saved.replace('{{proposalId}}', ''));
      const invalid = byId('approve-tpl-btn').disabled && byId('export-rendered-btn').disabled &&
        byId('confirm-risk-review-btn').disabled && byId('variant-review').textContent.includes('{{proposalId}}');
      change(saved + ' ');
      const pending = !byId('confirm-risk-review-btn').disabled && byId('approve-tpl-btn').disabled;
      byId('confirm-risk-review-btn').click();
      return { invalid, pending, ready: !byId('approve-tpl-btn').disabled };
    })()`);
    assert.deepEqual(recheck, { invalid: true, pending: true, ready: true });
    // Inject a separate in-memory template to test the visible discrepancy gate without another model run.
    const quantityGate = await cdp.evalJS(`(() => {
      const { templates, variantStore } = window.__localLingo.state;
      const el = id => document.getElementById(id);
      const template = { ...templates[0], templateId: 'quantity-check', title: 'Reduce output by 18%' };
      const draft = variantStore.getVariant(templates[0].templateId, template.schemaVersion, 'ml');
      templates.push(template);
      variantStore.saveVariant({ ...draft, templateId: template.templateId,
        sourceTitle: template.title, translatedTitle: 'ഉൽപ്പാദനം 18% ആയി കുറയ്ക്കുക' });
      const select = el('prop-template');
      select.add(new Option(template.title, template.templateId));
      select.value = template.templateId;
      select.dispatchEvent(new Event('change'));
      const panel = el('variant-review');
      return {
        visible: !!panel.getClientRects().length && panel.textContent.includes('change amount'),
        blocked: el('approve-tpl-btn').disabled && el('render-prop-btn').disabled && el('export-rendered-btn').disabled,
        review: !el('confirm-risk-review-btn').hidden && !el('confirm-risk-review-btn').disabled,
      };
    })()`);
    assert.deepEqual(quantityGate, { visible: true, blocked: true, review: true });
    console.log('PASS View 2 (Proposal Studio): 5 templates, 10 customers, approved & rendered with model unloaded');

    // View 5: Evaluation Dashboard — displays saved MarianMT & 6-dir IndicTrans2 results
    await cdp.evalJS(`document.querySelector('[data-tab="evaluation"]').click()`);
    const evalText = await cdp.evalJS(`document.getElementById('view-evaluation').textContent`);
    assert.ok(evalText.includes('en-ml (enhanced)'));
    assert.ok(evalText.includes('sewing'));
    assert.equal(await cdp.evalJS(`Object.values(window.__localLingo.state.benchmarkReport.chunkResults)
      .every(run => document.querySelector('#chunk-summary').textContent.includes(run.outputText)
        && document.querySelector('#chunk-summary').textContent.includes(run.totalMs + ' ms'))`), true);
    assert.equal(await cdp.evalJS(`document.querySelectorAll('#quality-chart .score').length`), 12);
    assert.equal(await cdp.evalJS(`document.querySelectorAll('.steps li').length`), 7);
    assert.equal(await cdp.evalJS(`(() => {
      const filter = document.querySelector('#eval-failures-only');
      filter.click();
      const failureCount = document.querySelectorAll('#eval-samples-wrap tbody tr').length;
      filter.click();
      return failureCount === window.__localLingo.state.benchmarkReport.sampleResults.filter(r => !r.structural.passed).length;
    })()`), true);
    assert.ok(evalText.includes('IndicTrans2 Enhanced') && evalText.includes('ml-hi') && evalText.includes('hi-ml'));
    console.log('PASS View 5 (Evaluation Dashboard): displays saved 6-dir IndicTrans2 + MarianMT & T04 results');

    // View 1: Translator — label, baseline vs enhanced, and non-destructive review workflow
    await cdp.evalJS(`document.querySelector('[data-tab="translator"]').click()`);
    const autoLabel = await cdp.evalJS(`document.getElementById('engine-select').options[0].textContent`);
    assert.equal(autoLabel, 'Auto (Recommended Model)');

    await cdp.evalJS(`
      document.getElementById('src-lang').value = 'en';
      document.getElementById('tgt-lang').value = 'hi';
      document.getElementById('input-text').value = 'Check inverter INV-03 at 20%.';
      document.getElementById('compare-btn').click();
    `);
    let compDone = false;
    for (let i = 0; i < 120; i += 1) {
      const st = await cdp.evalJS(`document.getElementById('status').textContent`);
      if (st.startsWith('Status: Comparison complete') || st.startsWith('Status: Error')) {
        compDone = st.startsWith('Status: Comparison complete');
        break;
      }
      await wait(250);
    }
    assert.equal(compDone, true, 'Translator comparison did not complete cleanly');
    const compOut = await cdp.evalJS(`({
      base: document.getElementById('base-output').textContent,
      enh: document.getElementById('enh-output').textContent,
    })`);
    assert.ok(compOut.enh.includes('INV-03') && compOut.enh.includes('20%'));
    console.log(`PASS View 1 (Translator): baseline="${compOut.base}" | enhanced="${compOut.enh}"`);

    // Safety review workflow check on flagged instruction (source/generated separated, fallback preserves generated, edit & approve)
    const srcSafety = 'Do not disconnect inverter INV-03 while grid export is -2.5 kW.';
    await cdp.evalJS(`
      document.getElementById('src-lang').value = 'en';
      document.getElementById('tgt-lang').value = 'ml';
      document.getElementById('input-text').value = ${JSON.stringify(srcSafety)};
      document.getElementById('translate-btn').click();
    `);
    for (let i = 0; i < 120; i += 1) {
      const st = await cdp.evalJS(`document.getElementById('status').textContent`);
      if (st.startsWith('Status: Done') || st.startsWith('Status: Error')) break;
      await wait(250);
    }
    const reviewUi = await cdp.evalJS(`({
      badges: document.getElementById('review-badges').textContent,
      srcPanel: document.getElementById('review-source-text').textContent,
      genPanel: document.getElementById('review-generated-text').textContent,
    })`);
    assert.ok(reviewUi.badges.includes('Structural Integrity:') && reviewUi.badges.includes('Semantic Risk:') && reviewUi.badges.includes('Human Review Status: Pending Human Review'));
    assert.equal(await cdp.evalJS("document.getElementById('export-reviewed-btn').disabled"), true);
    assert.equal(reviewUi.srcPanel, srcSafety);
    assert.ok(reviewUi.genPanel.includes('INV-03') && reviewUi.genPanel.includes('-2.5 kW'));

    await cdp.evalJS(`document.getElementById('source-fallback-btn').click()`);
    const afterFallback = await cdp.evalJS(`({
      activeOut: document.getElementById('output-text').textContent,
      preservedGen: document.getElementById('review-generated-text').textContent,
      badges: document.getElementById('review-badges').textContent,
    })`);
    assert.equal(afterFallback.activeOut, srcSafety);
    assert.equal(afterFallback.preservedGen, reviewUi.genPanel);
    assert.ok(afterFallback.badges.includes('Source Fallback Active'));

    await cdp.evalJS(`
      document.getElementById('reviewed-output-input').value = document.getElementById('review-generated-text').textContent + ' [QA]';
      document.getElementById('approve-review-btn').click();
    `);
    const afterApprove = await cdp.evalJS(`({
      activeOut: document.getElementById('output-text').textContent,
      badges: document.getElementById('review-badges').textContent,
      exportDisabled: document.getElementById('export-reviewed-btn').disabled,
    })`);
    assert.ok(afterApprove.activeOut.endsWith('[QA]'));
    assert.ok(afterApprove.badges.includes('Approved (Reviewed)'));
    assert.equal(afterApprove.exportDisabled, false);
    const advisory = await cdp.evalJS(`(() => {
      const input = document.getElementById('reviewed-output-input');
      input.value = document.getElementById('review-generated-text').textContent;
      input.dispatchEvent(new Event('input'));
      return {
        banner: document.getElementById('review-banner').className,
        badges: document.getElementById('review-badges').textContent,
        blocked: document.getElementById('export-reviewed-btn').disabled,
      };
    })()`);
    assert.equal(advisory.blocked, true);
    if (advisory.badges.includes('Semantic Risk: low')) assert.equal(advisory.banner, 'muted');
    await cdp.evalJS(`
      const edited = document.getElementById('reviewed-output-input');
      edited.value = edited.value.replace('INV-03', 'INV-04');
      edited.dispatchEvent(new Event('input'));
    `);
    assert.equal(await cdp.evalJS("document.getElementById('export-reviewed-btn').disabled"), true);
    await cdp.evalJS("document.getElementById('approve-review-btn').click()");
    assert.equal(await cdp.evalJS("document.getElementById('export-reviewed-btn').disabled"), true);
    assert.equal(await cdp.evalJS("document.getElementById('review-banner').className"), 'banner-error');
    await cdp.evalJS("document.getElementById('protected-terms').dispatchEvent(new Event('input'))");
    assert.equal(await cdp.evalJS("document.getElementById('review-badges').textContent"), '');
    console.log('PASS View 1 (Review Workflow): fallback preserves generated translation; edit & approve updates status cleanly');

    // Run the original Hindi source only. Do not pass a parallel file or expected checks.
    const percentage = await cdp.evalJS(`(async () => {
      const el = id => document.getElementById(id);
      const sample = window.__localLingo.state.freeTextSamples.samples.find(item => item.id === 'T01');
      const input = await (await fetch('/starter-kit/evaluation/' + sample.files.hi)).text();
      el('src-lang').value = 'hi';
      el('tgt-lang').value = 'en';
      el('domain-select').value = sample.context.domain;
      el('ctx-enabled').checked = true;
      el('protected-terms').value = sample.context.protectedTerms.join(', ');
      el('input-text').value = input.trim();
      el('input-text').dispatchEvent(new Event('input'));
      el('compare-btn').click();
      for (let i = 0; i < 360 && el('compare-btn').disabled; i++) await new Promise(resolve => setTimeout(resolve, 250));
      const generated = el('output-text').textContent;
      const banner = el('review-banner');
      const approve = el('approve-review-btn');
      const download = el('export-reviewed-btn');
      const result = {
        output: generated, status: el('status').textContent, badges: el('review-badges').textContent,
        warning: banner.textContent, visible: !!banner.getClientRects().length,
        enhanced: el('enh-meta').textContent, baseline: el('base-meta').textContent,
        blocked: download.disabled,
      };
      if (result.visible) {
        const edit = el('reviewed-output-input');
        edit.value = generated.replace(/(drop|decrease|fall|decline|reduce) to (?=20%)/i, '$1 by ');
        edit.dispatchEvent(new Event('input'));
        result.pendingAfterEdit = download.disabled;
        result.editWarning = banner.textContent;
        approve.click();
        result.confirmed = !download.disabled;
        edit.value = generated;
        edit.dispatchEvent(new Event('input'));
        result.reopened = download.disabled && banner.textContent.includes('change amount');
      }
      return result;
    })()`);
    console.log('HINDI_REVIEW', JSON.stringify(percentage));
    assert.match(percentage.status, /Comparison complete.*indictrans2/);
    assert.ok(percentage.output.includes('20%'));
    if (/(drop|decrease|fall|decline|reduce) to 20%/i.test(percentage.output)) {
      assert.match(percentage.warning, /change amount.*20%/);
      assert.match(percentage.enhanced, /change amount/);
      assert.match(percentage.badges, /Structural Integrity: VALID/);
      assert.ok(percentage.blocked && percentage.visible && percentage.pendingAfterEdit);
      assert.doesNotMatch(percentage.editWarning, /change amount.*20%/);
      assert.ok(percentage.confirmed && percentage.reopened);
    }

    assert.deepEqual(blockedExternal, [], `External network attempts: ${blockedExternal.join(', ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    console.log('ALL_FRONTEND_E2E_PASSED');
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
