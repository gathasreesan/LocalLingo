import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.BENCHMARK_PORT || 4182);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = Number(process.env.BENCHMARK_CDP_PORT || 9229);
const USER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'locallingo-bench-'));
const ALL_DIRECTIONS = ['en-ml', 'ml-en', 'en-hi', 'hi-en', 'ml-hi', 'hi-ml'];

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.resolve(relPath), 'utf8'));
}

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

function readChromeProcessMemory() {
  return {
    available: false,
    workingSetBytes: null,
    privateBytes: null,
    reason: 'Unavailable under Windows sandbox restrictions (CIM/process-tree inspection blocked)',
  };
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
    const rejectAll = (reason) => {
      for (const { reject } of this.pending.values()) {
        reject(new Error(reason));
      }
      this.pending.clear();
    };
    this.ws.addEventListener('close', () => rejectAll('CDP WebSocket closed'));
    this.ws.addEventListener('error', () => rejectAll('CDP WebSocket error'));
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

async function sampleBrowserMemory(cdp, chromePid, label, checkProcess = false) {
  const heapUsage = await cdp.send('Runtime.getHeapUsage').catch(() => null);
  const wasmInfo = await cdp
    .evalJS(`window.__getTrackedWasmMemoryStats ? window.__getTrackedWasmMemoryStats() : null`)
    .catch(() => null);
  const procMem = checkProcess ? readChromeProcessMemory(chromePid) : null;
  return {
    label,
    jsHeapUsedBytes: heapUsage?.usedSize ?? null,
    jsHeapTotalBytes: heapUsage?.totalSize ?? null,
    wasmLinearBytes: wasmInfo?.totalBytes ?? null,
    wasmInstanceCount: wasmInfo?.count ?? null,
    processWorkingSetBytes: procMem?.workingSetBytes ?? null,
    processPrivateBytes: procMem?.privateBytes ?? null,
    processMemoryStatus: procMem?.available ? procMem.note : procMem?.reason || null,
  };
}

async function run() {
  assert.ok(fs.existsSync('dist/index.html'), 'Run npm.cmd run build before running benchmark.');

  const freeTextManifest = readJson('starter-kit/evaluation/free_text_samples.json');
  const chunkConfig = readJson('starter-kit/evaluation/optional_chunks.json');
  const catalogJson = readJson('public/packs/catalog.json');

  // Load en, ml, hi evaluation texts only (for source input and post-inference scoring)
  const textsByPath = {};
  for (const s of freeTextManifest.samples) {
    for (const lang of ['en', 'ml', 'hi']) {
      const rel = s.files?.[lang];
      if (!rel) continue;
      textsByPath[rel] = fs.readFileSync(path.resolve('starter-kit/evaluation', rel), 'utf8');
    }
  }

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
    await cdp.send('Network.enable');
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

    // Track live WebAssembly linear memory via WeakRefs so disposed WASM instances can still be GC'd
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const refs = [];
        const seen = new WeakSet();
        function track(mem) {
          if (mem && !seen.has(mem)) {
            seen.add(mem);
            refs.push(new WeakRef(mem));
          }
        }
        const OrigMemory = WebAssembly.Memory;
        WebAssembly.Memory = function(desc) {
          const mem = new OrigMemory(desc);
          track(mem);
          return mem;
        };
        WebAssembly.Memory.prototype = OrigMemory.prototype;

        function recordExports(res) {
          const exp = res?.instance?.exports;
          if (exp) {
            for (const val of Object.values(exp)) {
              if (val instanceof OrigMemory) track(val);
            }
          }
          return res;
        }
        const origInst = WebAssembly.instantiate;
        WebAssembly.instantiate = function(...args) {
          return origInst.apply(this, args).then(recordExports);
        };
        if (typeof WebAssembly.instantiateStreaming === 'function') {
          const origStream = WebAssembly.instantiateStreaming;
          WebAssembly.instantiateStreaming = function(...args) {
            return origStream.apply(this, args).then(recordExports);
          };
        }
        window.__getTrackedWasmMemoryStats = () => {
          let totalBytes = 0;
          let count = 0;
          for (let i = refs.length - 1; i >= 0; i -= 1) {
            const m = refs[i].deref();
            if (!m) {
              refs.splice(i, 1);
              continue;
            }
            try {
              totalBytes += m.buffer.byteLength;
              count += 1;
            } catch {}
          }
          return { count, totalBytes };
        };
      })();`,
    });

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
    for (let i = 0; i < 80; i += 1) {
      if (await cdp.evalJS(`Boolean(window.__localLingo?.state)`)) break;
      await wait(250);
    }

    const browserMeta = await cdp.evalJS(`({
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency || null,
      deviceMemoryGiB: navigator.deviceMemory || null
    })`);

    const memorySamples = [];
    memorySamples.push(await sampleBrowserMemory(cdp, chromeProc.pid, 'idle-before-models', true));

    const checkpointPath = path.resolve('benchmarks/.eval-checkpoint.json');
    const savedCheckpoint = fs.existsSync(checkpointPath) ? JSON.parse(fs.readFileSync(checkpointPath, 'utf8')) : {};
    const perDirectionReports = [];
    const chunksOnly = process.argv.includes('--chunks-only');
    for (const dir of chunksOnly ? [] : ALL_DIRECTIONS) {
      if (savedCheckpoint[dir]) {
        console.log(`[benchmark] resuming ${dir} from checkpoint ...`);
        perDirectionReports.push(savedCheckpoint[dir].report);
        memorySamples.push(savedCheckpoint[dir].memSample);
        continue;
      }
      console.log(`[benchmark] starting ${dir} ...`);
      const dirReport = await cdp.evalJS(`(async () => {
        const { engine, state, runEvaluationSuite } = window.__localLingo;
        return runEvaluationSuite({
          engine,
          samples: ${JSON.stringify(freeTextManifest.samples)},
          textsByPath: ${JSON.stringify(textsByPath)},
          dictionaryStore: state.dictionaryStore,
          catalogJson: ${JSON.stringify(catalogJson)},
          directions: [${JSON.stringify(dir)}],
          engineFamily: 'indictrans2',
          isolateColdStart: true,
          externalRequestsCount: 0,
        });
      })()`);
      perDirectionReports.push(dirReport);
      const memSample = await sampleBrowserMemory(cdp, chromeProc.pid, `post-${dir}`, dir === 'hi-ml');
      memorySamples.push(memSample);
      savedCheckpoint[dir] = { report: dirReport, memSample };
      fs.mkdirSync(path.resolve('benchmarks'), { recursive: true });
      fs.writeFileSync(checkpointPath, JSON.stringify(savedCheckpoint), 'utf8');
      console.log(
        `[benchmark] finished ${dir}: baseline=${dirReport.aggregates[dir]?.baseline?.semantic?.meanChrFPlusPlus}, enhanced=${dirReport.aggregates[dir]?.enhanced?.semantic?.meanChrFPlusPlus}, jsHeap=${memSample.jsHeapUsedBytes}, wasm=${memSample.wasmLinearBytes}`
      );
    }

    console.log('[benchmark] running 5-short + 2-multi-sentence latency profile (4 mandatory directions)...');
    const LATENCY_SAMPLES = {
      'en-ml': [
        { id: 'S1', kind: 'short', text: 'Clean the solar panels every month.', domain: 'solar', protectedTerms: [] },
        { id: 'S2', kind: 'short', text: 'Inverter INV-04 is offline.', domain: 'solar', protectedTerms: ['INV-04'] },
        { id: 'S3', kind: 'short', text: 'Battery SOC reached 85%.', domain: 'battery_management', protectedTerms: ['SOC', '85%'] },
        { id: 'S4', kind: 'short', text: 'Grid export measured -2.5 kW.', domain: 'solar', protectedTerms: ['-2.5 kW'] },
        { id: 'S5', kind: 'short', text: 'Service fee is INR 2500.', domain: 'billing', protectedTerms: ['INR 2500'] },
        { id: 'M1', kind: 'multi', text: 'Check inverter INV-03 before noon. Record the output in kWh and verify battery SOC is above 20%.', domain: 'solar', protectedTerms: ['INV-03', 'kWh', 'SOC', '20%'] },
        { id: 'M2', kind: 'multi', text: 'Do not disconnect the solar string while grid export is active. Wait until the technician confirms isolation on 2026-09-15.', domain: 'solar', protectedTerms: ['2026-09-15'] },
      ],
      'ml-en': [
        { id: 'S1', kind: 'short', text: 'സോളാർ പാനലുകൾ എല്ലാ മാസവും വൃത്തിയാക്കുക.', domain: 'solar', protectedTerms: [] },
        { id: 'S2', kind: 'short', text: 'ഇൻവെർട്ടർ INV-04 ഓഫ്‌ലൈൻ ആണ്.', domain: 'solar', protectedTerms: ['INV-04'] },
        { id: 'S3', kind: 'short', text: 'ബാറ്ററി SOC 85% ആയി.', domain: 'battery_management', protectedTerms: ['SOC', '85%'] },
        { id: 'S4', kind: 'short', text: 'ഗ്രിഡ് കയറ്റുമതി -2.5 kW രേഖപ്പെടുത്തി.', domain: 'solar', protectedTerms: ['-2.5 kW'] },
        { id: 'S5', kind: 'short', text: 'സർവീസ് ചാർജ് INR 2500 ആണ്.', domain: 'billing', protectedTerms: ['INR 2500'] },
        { id: 'M1', kind: 'multi', text: 'ഉച്ചയ്ക്ക് മുമ്പ് ഇൻവെർട്ടർ INV-03 പരിശോധിക്കുക. kWh കണക്കുകൾ രേഖപ്പെടുത്തി ബാറ്ററി SOC 20% നു മുകളിലാണെന്ന് ഉറപ്പാക്കുക.', domain: 'solar', protectedTerms: ['INV-03', 'kWh', 'SOC', '20%'] },
        { id: 'M2', kind: 'multi', text: 'ഗ്രിഡ് കയറ്റുമതി സജീവമായിരിക്കെ സോളാർ സ്ട്രിംഗ് വിച്ഛേദിക്കരുത്. 2026-09-15 ന് ടെക്നീഷ്യൻ പരിശോധിച്ച ശേഷം മാത്രം തുടരുക.', domain: 'solar', protectedTerms: ['2026-09-15'] },
      ],
      'en-hi': [
        { id: 'S1', kind: 'short', text: 'Clean the solar panels every month.', domain: 'solar', protectedTerms: [] },
        { id: 'S2', kind: 'short', text: 'Inverter INV-04 is offline.', domain: 'solar', protectedTerms: ['INV-04'] },
        { id: 'S3', kind: 'short', text: 'Battery SOC reached 85%.', domain: 'battery_management', protectedTerms: ['SOC', '85%'] },
        { id: 'S4', kind: 'short', text: 'Grid export measured -2.5 kW.', domain: 'solar', protectedTerms: ['-2.5 kW'] },
        { id: 'S5', kind: 'short', text: 'Service fee is INR 2500.', domain: 'billing', protectedTerms: ['INR 2500'] },
        { id: 'M1', kind: 'multi', text: 'Check inverter INV-03 before noon. Record the output in kWh and verify battery SOC is above 20%.', domain: 'solar', protectedTerms: ['INV-03', 'kWh', 'SOC', '20%'] },
        { id: 'M2', kind: 'multi', text: 'Do not disconnect the solar string while grid export is active. Wait until the technician confirms isolation on 2026-09-15.', domain: 'solar', protectedTerms: ['2026-09-15'] },
      ],
      'hi-en': [
        { id: 'S1', kind: 'short', text: 'हर महीने सोलर पैनल साफ करें।', domain: 'solar', protectedTerms: [] },
        { id: 'S2', kind: 'short', text: 'इन्वर्टर INV-04 ऑफलाइन है।', domain: 'solar', protectedTerms: ['INV-04'] },
        { id: 'S3', kind: 'short', text: 'बैटरी SOC 85% तक पहुँच गया।', domain: 'battery_management', protectedTerms: ['SOC', '85%'] },
        { id: 'S4', kind: 'short', text: 'ग्रिड निर्यात -2.5 kW दर्ज किया गया।', domain: 'solar', protectedTerms: ['-2.5 kW'] },
        { id: 'S5', kind: 'short', text: 'सेवा शुल्क INR 2500 है।', domain: 'billing', protectedTerms: ['INR 2500'] },
        { id: 'M1', kind: 'multi', text: 'दोपहर से पहले इन्वर्टर INV-03 की जांच करें। kWh में उत्पादन दर्ज करें और सुनिश्चित करें कि बैटरी SOC 20% से ऊपर है।', domain: 'solar', protectedTerms: ['INV-03', 'kWh', 'SOC', '20%'] },
        { id: 'M2', kind: 'multi', text: 'ग्रिड निर्यात सक्रिय रहते हुए सोलर स्ट्रिंग को डिस्कनेक्ट न करें। 2026-09-15 को तकनीशियन की पुष्टि तक प्रतीक्षा करें।', domain: 'solar', protectedTerms: ['2026-09-15'] },
      ],
    };
    const latencyProfile = chunksOnly ? null : await cdp.evalJS(`(async () => {
      const { engine, state } = window.__localLingo;
      const samplesByDir = ${JSON.stringify(LATENCY_SAMPLES)};
      const calcMedian = arr => { const s=[...arr].sort((a,b)=>a-b); const m=Math.floor(s.length/2); return s.length ? Number((s.length%2?s[m]:(s[m-1]+s[m])/2).toFixed(2)) : null; };
      const calcP95 = arr => { const s=[...arr].sort((a,b)=>a-b); return s.length ? Number(s[Math.min(s.length-1, Math.ceil(0.95*s.length)-1)].toFixed(2)) : null; };
      const out = {};
      for (const [dir, items] of Object.entries(samplesByDir)) {
        const [srcLang, tgtLang] = dir.split('-');
        await engine.unloadAll();
        const cold = await engine.translate({
          text: items[0].text, srcLang, tgtLang, engine: 'indictrans2',
          context: { enabled: true, domain: items[0].domain, protectedTerms: items[0].protectedTerms },
          dictionaryStore: state.dictionaryStore,
        });
        const warmRows = [];
        for (const item of items) {
          const r = await engine.translate({
            text: item.text, srcLang, tgtLang, engine: 'indictrans2',
            context: { enabled: true, domain: item.domain, protectedTerms: item.protectedTerms },
            dictionaryStore: state.dictionaryStore,
          });
          warmRows.push({ id: item.id, kind: item.kind, totalMs: r.metrics.totalMs, inferenceMs: r.metrics.inferenceMs, valid: r.localization.integrity.valid });
        }
        const totals = warmRows.map(r => r.totalMs);
        out[dir] = {
          shortCount: items.filter(x => x.kind === 'short').length,
          multiSentenceCount: items.filter(x => x.kind === 'multi').length,
          coldInitMs: cold.metrics.loadMs,
          coldTotalMs: cold.metrics.totalMs,
          warmMedianTotalMs: calcMedian(totals),
          warmP95TotalMs: calcP95(totals),
          warmMeanTotalMs: Number((totals.reduce((a,b)=>a+b,0)/totals.length).toFixed(2)),
          structuralPassCount: warmRows.filter(r => r.valid).length,
          runs: warmRows,
        };
      }
      return out;
    })()`);

    console.log('[benchmark] running chunked streaming test ...');
    const chunkReport = await cdp.evalJS(`(async () => {
      const { engine, state, runEvaluationSuite } = window.__localLingo;
      return runEvaluationSuite({
        engine,
        samples: [],
        textsByPath: {},
        dictionaryStore: state.dictionaryStore,
        catalogJson: ${JSON.stringify(catalogJson)},
        directions: [],
        engineFamily: 'indictrans2',
        chunkConfig: ${JSON.stringify(chunkConfig)},
        externalRequestsCount: 0,
      });
    })()`);

    await cdp.evalJS(`window.__localLingo.engine.unloadAll()`);
    memorySamples.push(await sampleBrowserMemory(cdp, chromeProc.pid, 'post-unloadAll', false));

    if (chunksOnly) {
      assert.deepEqual(blockedExternal, []);
      assert.deepEqual(consoleErrors, []);
      const report = readJson('benchmarks/evaluation-results.json');
      const chunks = chunkReport.chunkResults;
      for (const dir of ['en-ml', 'en-hi']) {
        assert.deepEqual(chunks[dir].enginesUsed, [report.engineFamily]);
        assert.equal(chunks[dir].sourceText, chunkConfig.chunks.join(''));
      }
      report.chunkResults = chunks;
      report.chunkRun = {
        generatedAt: chunkReport.generatedAt, browser: browserMeta.userAgent,
        cpu: os.cpus()[0]?.model, externalRequestsCount: blockedExternal.length, consoleErrors,
        protocol: 'Offline sequential en-ml then en-hi, shared session, no artificial interval. Total includes loading.',
      };
      const csv = await cdp.evalJS(`window.__localLingo.exportEvaluationCsv(${JSON.stringify(report)})`);
      fs.writeFileSync('benchmarks/evaluation-results.json', JSON.stringify(report, null, 2));
      fs.writeFileSync('benchmarks/evaluation-results.csv', csv);
      console.log(JSON.stringify(chunks, null, 2));
      return;
    }

    const combinedAggregates = {};
    const combinedSampleResults = [];
    for (const rep of perDirectionReports) {
      Object.assign(combinedAggregates, rep.aggregates);
      combinedSampleResults.push(...(rep.sampleResults || []));
    }

    const baselineSample = memorySamples[0];
    const validJsHeaps = memorySamples.map((m) => m.jsHeapUsedBytes).filter((n) => typeof n === 'number');
    const validWasmMem = memorySamples.map((m) => m.wasmLinearBytes).filter((n) => typeof n === 'number');
    const validProcWs = memorySamples.map((m) => m.processWorkingSetBytes).filter((n) => typeof n === 'number');
    const validProcPriv = memorySamples.map((m) => m.processPrivateBytes).filter((n) => typeof n === 'number');
    const procStatus = memorySamples.find((m) => m.processMemoryStatus)?.processMemoryStatus || null;

    const cpus = os.cpus();
    const fullReport = {
      generatedAt: new Date().toISOString(),
      engineFamily: 'indictrans2',
      ortRuntimeBytes: perDirectionReports[0]?.ortRuntimeBytes ?? null,
      directions: ALL_DIRECTIONS,
      isolateColdStart: true,
      metricSpec: perDirectionReports[0]?.metricSpec,
      externalRequestsCount: blockedExternal.length,
      consoleErrors,
      environment: {
        methodology: {
          dataset: 'starter-kit/evaluation/free_text_samples.json (T01-T05) + optional_chunks.json',
          directions: ALL_DIRECTIONS,
          coldWarmProtocol:
            'engine.unloadAll() executed before each (direction, mode) pass so T01 measures cold model load and T02-T05 measure warm inference under matched conditions.',
          memoryProtocol:
            'JS Heap via CDP Runtime.getHeapUsage(); WASM linear memory via WeakRef-tracked WebAssembly.Memory/instantiate hook in benchmark harness; Process memory recorded as unavailable under Windows sandbox restrictions.',
          referenceIsolation:
            'Reference files never passed to engine.translate(); scored post-inference only. T04 sewing/neutral contexts scored without solar reference.',
        },
        hardware: {
          cpuModel: cpus[0]?.model || 'unknown',
          logicalCores: cpus.length,
          totalRamGiB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
          platform: `${os.platform()} ${os.release()} (${os.arch()})`,
          browser: browserMeta.userAgent,
          hardwareConcurrency: browserMeta.hardwareConcurrency,
        },
        memory: {
          baselineJsHeapUsedBytes: baselineSample.jsHeapUsedBytes,
          peakJsHeapUsedBytes: validJsHeaps.length ? Math.max(...validJsHeaps) : null,
          peakWasmLinearBytes: validWasmMem.length ? Math.max(...validWasmMem) : null,
          baselineProcessWorkingSetBytes: baselineSample.processWorkingSetBytes,
          peakProcessWorkingSetBytes: validProcWs.length ? Math.max(...validProcWs) : null,
          baselineProcessPrivateBytes: baselineSample.processPrivateBytes,
          peakProcessPrivateBytes: validProcPriv.length ? Math.max(...validProcPriv) : null,
          processMemoryNote: procStatus,
          samples: memorySamples,
        },
      },
      aggregates: combinedAggregates,
      latencyProfile,
      sampleResults: combinedSampleResults,
      chunkResults: chunkReport.chunkResults,
    };

    const jsonStr = await cdp.evalJS(`window.__localLingo.exportEvaluationJson(${JSON.stringify(fullReport)})`);
    const csvStr = await cdp.evalJS(`window.__localLingo.exportEvaluationCsv(${JSON.stringify(fullReport)})`);

    fs.mkdirSync(path.resolve('benchmarks'), { recursive: true });
    fs.writeFileSync(path.resolve('benchmarks/evaluation-results.json'), jsonStr, 'utf8');
    fs.writeFileSync(path.resolve('benchmarks/evaluation-results.csv'), csvStr, 'utf8');
    if (fs.existsSync(checkpointPath)) fs.unlinkSync(checkpointPath);

    assert.deepEqual(blockedExternal, [], `External network requests detected: ${blockedExternal.join(', ')}`);
    assert.deepEqual(consoleErrors, [], `Browser console errors detected: ${consoleErrors.join('; ')}`);

    console.log('BENCHMARK_MEMORY:', JSON.stringify(fullReport.environment.memory, null, 2));
    console.log('BENCHMARK_SUMMARY:', JSON.stringify(fullReport.aggregates, null, 2));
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
