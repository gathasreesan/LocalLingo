import { ALL_EVALUATION_DIRECTIONS, runEvaluationSuite, exportEvaluationJson, exportEvaluationCsv } from '../evaluation/index.js';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function downloadText(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function mountEvaluationView(root, state) {
  root.innerHTML = `
    <div class="card stack">
      <div class="section-heading">
        <h2 id="eval-suite-heading">Translation benchmark</h2>
        <div class="actions"><button id="export-eval-json">Export JSON</button><button id="export-eval-csv">Export CSV</button></div>
      </div>
      <p id="eval-status" role="status" class="muted">Loading results…</p>
      <div id="report-metrics"></div>
      <details>
        <summary>Hardware, memory and methodology</summary>
        <div class="stack">
          <div id="eval-env-wrap" class="muted"></div>
          <p>Compare the same inputs with domain context off and on. Cold load measures startup separately from warm inference. Structural checks and reference overlap cannot establish semantic correctness. These browser results do not verify native mobile performance.</p>
          <div class="actions"><button id="run-eval-btn">Run live offline benchmark</button><span class="muted">May take several minutes. Replaces the displayed suite for this session.</span></div>
        </div>
      </details>
    </div>
    <div class="card stack">
      <div class="section-heading"><h2>Translation quality · chrF++</h2>
        <div class="actions"><span class="legend">Baseline</span><span class="legend enhanced">Enhanced</span></div>
      </div>
      <div id="quality-chart"></div>
      <p class="muted">Reference overlap on a 0–100 scale. Higher scores mean closer wording.</p>
    </div>
    <div class="card stack">
      <h2>Performance and preservation</h2>
      <div class="table-scroll" id="eval-agg-wrap"></div>
      <div id="chunk-summary"></div>
    </div>
    <div class="card stack">
      <h2>IndicTrans2 and MarianMT</h2>
      <p class="muted">Historical pre-Phase F2 three-sample check across six directions. Live suite runs leave this comparison unchanged.</p>
      <div class="table-scroll" id="eval-indic-wrap"></div>
    </div>
    <div class="card stack">
      <h2>T04 · Context disambiguation</h2>
      <div class="table-scroll" id="eval-t04-wrap"></div>
    </div>
    <div class="card stack">
      <div class="section-heading"><h2>Sample results</h2><label><input id="eval-failures-only" type="checkbox" /> Integrity failures only</label></div>
      <div class="table-scroll" id="eval-samples-wrap"></div>
    </div>
  `;

  const runBtn = root.querySelector('#run-eval-btn');
  const exportJsonBtn = root.querySelector('#export-eval-json');
  const exportCsvBtn = root.querySelector('#export-eval-csv');
  const failuresOnlyEl = root.querySelector('#eval-failures-only');
  const statusEl = root.querySelector('#eval-status');
  const suiteHeadingEl = root.querySelector('#eval-suite-heading');
  const envWrap = root.querySelector('#eval-env-wrap');
  const indicWrap = root.querySelector('#eval-indic-wrap');
  const aggWrap = root.querySelector('#eval-agg-wrap');
  const t04Wrap = root.querySelector('#eval-t04-wrap');
  const samplesWrap = root.querySelector('#eval-samples-wrap');

  const MODE_LABELS = {
    marianmt_baseline: 'MarianMT Baseline (Context OFF)',
    marianmt_enhanced: 'MarianMT Enhanced (Context ON)',
    indictrans2_raw: 'IndicTrans2 Raw (Context OFF)',
    indictrans2_enhanced: 'IndicTrans2 Enhanced (Context ON)',
  };

  function resolveModelSizeLabel(modelId, assetSizesBytes = {}) {
    if (!modelId) return '-';
    const ids = String(modelId).split(/\s*->\s*/).filter(Boolean);
    const total = ids.reduce((sum, id) => sum + Number(assetSizesBytes[id] || 0), 0);
    if (!total) return modelId;
    return `${modelId} (${(total / (1024 * 1024)).toFixed(2)} MiB)`;
  }

  function renderIndicComparison() {
    const comp = state.indicComparisonReport;
    if (!comp?.summaryByDirection) {
      indicWrap.innerHTML = '<p class="muted">No 6-direction IndicTrans2 vs MarianMT benchmark artifact loaded.</p>';
      return;
    }
    const sizes = comp.assetSizesBytes || {};
    let rows = '';
    for (const [dir, modes] of Object.entries(comp.summaryByDirection)) {
      for (const modeKey of ['marianmt_baseline', 'marianmt_enhanced', 'indictrans2_raw', 'indictrans2_enhanced']) {
        const s = modes[modeKey];
        if (!s) continue;
        rows += `
          <tr>
            <td><strong>${escapeHtml(dir)}</strong></td>
            <td>${escapeHtml(MODE_LABELS[modeKey] || modeKey)}</td>
            <td>${escapeHtml(resolveModelSizeLabel(s.modelId, sizes))}</td>
            <td>${s.coldLoadMs ?? '-'} ms</td>
            <td>${s.avgWarmInferenceMs ?? '-'} ms</td>
            <td>${s.avgChrfPlusPlus ?? '-'}</td>
            <td>${s.avgGlossaryAccuracy ?? '-'}</td>
            <td>${s.structuralPassRate ?? '-'}%</td>
            <td>${s.scriptCleanRate ?? '-'}%</td>
            <td>${s.reviewFlaggedCount ?? "-"}</td>
          </tr>
        `;
      }
    }
    indicWrap.innerHTML = `
      <p class="muted">Generated: ${escapeHtml(comp.timestamp || '-')} | External requests blocked: ${(comp.blockedExternalRequests || []).length}</p>
      <table>
        <thead>
          <tr>
            <th>Direction</th>
            <th>Engine / Mode</th>
            <th>Model ID &amp; Bundle Size</th>
            <th>Cold Load</th>
            <th>Warm Mean Inf</th>
            <th>Mean chrF++</th>
            <th>Glossary %</th>
            <th>Structural Pass %</th>
            <th>Script Clean %</th>
            <th>Review Flagged</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function renderReport() {
    renderIndicComparison();
    const report = state.benchmarkReport;
    exportJsonBtn.disabled = exportCsvBtn.disabled = !report;
    if (!report) {
      statusEl.textContent = 'No saved benchmark artifact loaded. Click "Run Live Offline Benchmark" to generate one.';
      aggWrap.innerHTML = '<p class="muted">No aggregate data.</p>';
      t04Wrap.innerHTML = '';
      samplesWrap.innerHTML = '';
      return;
    }

    const fmtMiB = bytes => Number.isFinite(bytes) ? (bytes / 1048576).toFixed(1) + ' MiB' : 'Unavailable';
    const dirCount = Object.keys(report.aggregates || {}).length;
    const engineLabel =
      report.engineFamily === 'indictrans2'
        ? 'IndicTrans2 INT8'
        : report.engineFamily === 'marianmt'
        ? 'MarianMT'
        : report.engineFamily || 'Offline Engine';
    suiteHeadingEl.textContent = engineLabel + ' benchmark';
    const samples = report.sampleResults || [];
    const checked = samples.filter(r => typeof r.structural?.passed === 'boolean');
    const metrics = [
      ['Directions', dirCount], ['Sample runs', samples.length],
      ['Structural passes', checked.length ? checked.filter(r => r.structural.passed).length + ' / ' + checked.length : 'Unavailable'],
      ['Peak WASM memory', fmtMiB(report.environment?.memory?.peakWasmLinearBytes)],
    ];
    root.querySelector('#report-metrics').innerHTML = metrics.map(([name,value]) =>
      `<div><span class="muted">${name}</span><strong>${value}</strong></div>`).join('');
    root.querySelector('#quality-chart').innerHTML = Object.entries(report.aggregates || {}).map(([dir, data]) =>
      `<div><strong>${escapeHtml(dir.toUpperCase().replace('-', ' → '))}</strong>
        ${['baseline', 'enhanced'].map(mode => {
          const score = data[mode]?.semantic?.meanChrFPlusPlus;
          return `<div class="score ${mode}"><span class="sr-only">${mode}</span>
            <span class="track"><i style="width:${Number.isFinite(score) ? score : 0}%"></i></span>
            ${Number.isFinite(score) ? score : 'N/A'}</div>`;
        }).join('')}</div>`).join('');
    const chunks = Object.entries(report.chunkResults || {});
    root.querySelector('#chunk-summary').innerHTML = chunks.length ? `
      <h3>Chunked input · optional test</h3>
      <p class="muted">Elapsed time includes any model loading. Structural checks cover this sample only.</p>
      <div class="grid-2">${chunks.map(([dir, result]) => {
        const s = result.structural;
        const load = result.coldLoad == null ? '' : result.coldLoad ? ' · Cold start' : ' · Model reused';
        return `<div class="notice">
          <div class="section-heading"><strong>${escapeHtml(dir)}</strong>
            <span class="badge ${s?.passed ? 'good' : 'attention'}">${s?.passed ? 'Structural pass' : 'Check results'}</span>
          </div>
          <p>Numeric integrity ${s?.numericIntegrity ?? '—'}% · Signed units ${s?.signedUnitPreservation ?? '—'}%</p>
          <p>${result.segmentCount} segments · ${result.firstSegmentMs != null ? `First segment ${result.firstSegmentMs} ms · ` : ''}Total ${result.totalMs} ms${load}</p>
          <p>${escapeHtml(s?.integrityFailures?.join(' · '))}</p>
          <details><summary>Source and output</summary>
            <small>${escapeHtml(result.generatedAt || report.generatedAt)} · ${escapeHtml(result.enginesUsed?.join(', ') || report.engineFamily)}</small>
            <p>${escapeHtml(result.sourceText)}</p>
            <p lang="${escapeHtml(dir.slice(-2))}">${escapeHtml(result.outputText)}</p>
            <p>${escapeHtml(result.warnings?.join(' · '))}</p>
          </details>
        </div>`;
      }).join('')}</div>` : '';

    const ortMiB = report.ortRuntimeBytes ? `${(report.ortRuntimeBytes / (1024 * 1024)).toFixed(2)} MiB` : '-';
    const hw = report.environment?.hardware;
    const mem = report.environment?.memory;
    const procLabel =
      typeof mem?.peakProcessWorkingSetBytes === 'number'
        ? `${fmtMiB(mem.peakProcessWorkingSetBytes)} (baseline ${fmtMiB(mem.baselineProcessWorkingSetBytes)})`
        : escapeHtml(mem?.processMemoryNote || 'unavailable');
    envWrap.innerHTML = hw || mem
      ? `<p>
          <strong>Hardware:</strong> ${escapeHtml(hw?.cpuModel || 'Unknown CPU')} (${hw?.logicalCores ?? '-'} cores, ${hw?.totalRamGiB ?? '-'} GiB RAM, ${escapeHtml(hw?.platform || '-')}) |
          <strong>Shared ORT WASM:</strong> ${ortMiB}
          ${mem ? `<br/><strong>Memory (distinguished):</strong>
            JS Heap peak ${fmtMiB(mem.peakJsHeapUsedBytes)} (baseline ${fmtMiB(mem.baselineJsHeapUsedBytes)}) |
            WASM Linear Memory peak ${fmtMiB(mem.peakWasmLinearBytes)} |
            Process Memory: ${procLabel}` : ''}
        </p>`
      : 'Hardware and memory measurements unavailable.';
    envWrap.innerHTML += '<p>' + escapeHtml(report.metricSpec?.description || '') + '</p>';

    statusEl.textContent = 'Recorded ' + report.generatedAt + ' · Context off vs on';

    let aggRows = '';
    for (const [dir, info] of Object.entries(report.aggregates || {})) {
      const sizeMb = info.modelSizeBytes ? `${(info.modelSizeBytes / (1024 * 1024)).toFixed(2)} MiB` : '-';
      const modelLabel = info.modelId ? `${info.modelId} (${sizeMb})` : sizeMb;
      for (const modeKey of ['baseline', 'enhanced']) {
        const s = info[modeKey];
        if (!s) continue;
        aggRows += `
          <tr>
            <td><strong>${escapeHtml(dir)}</strong> (${modeKey})</td>
            <td>${escapeHtml(modelLabel)}</td>
            <td>${s.coldLoadMs} ms${s.coldTotalMs ? ` (${s.coldTotalMs} ms total)` : ''}</td>
            <td>${s.warmMedianTotalMs ?? '-'} ms / ${s.warmP95TotalMs ?? '-'} ms</td>
            <td>${s.warmMeanInferenceMs ?? '-'} ms</td>
            <td>${s.semantic?.meanChrFPlusPlus ?? '-'}</td>
            <td>${s.semantic?.meanGlossaryAccuracy ?? '-'}</td>
            <td>${s.structural?.meanNumericIntegrity ?? '-'}%</td>
            <td>${s.structural?.meanSignedUnitPreservation ?? '-'}%</td>
            <td>${s.structural?.passRate}% (${s.structural?.integrityFailuresCount} fail)</td>
            <td>${s.structural?.negationPassRate}% / ${s.structural?.energyFlowPassRate}%</td>
          </tr>
        `;
      }
    }

    aggWrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Direction / Mode</th>
            <th>Model Bundle &amp; Size</th>
            <th>Cold Init (Total)</th>
            <th>Warm Median / P95</th>
            <th>Warm inference</th>
            <th>Mean chrF++</th>
            <th>Glossary %</th>
            <th>Numeric %</th><th>Signed units %</th>
            <th>Structural Pass</th>
            <th>Negation / Energy %</th>
          </tr>
        </thead>
        <tbody>${aggRows}</tbody>
      </table>
    `;

    const t04Rows = (report.sampleResults || []).filter((r) => r.sampleId === 'T04');
    t04Wrap.innerHTML = `
      <table>
        <thead><tr><th>Direction</th><th>Context</th><th>Domain / Hint</th><th>Output</th><th>chrF++</th><th>Structural</th></tr></thead>
        <tbody>
          ${t04Rows
            .map(
              (r) => `
              <tr>
                <td>${escapeHtml(r.direction)}</td>
                <td>${escapeHtml(r.contextLabel)}</td>
                <td>${escapeHtml(r.domain)}${r.hint ? ` (${escapeHtml(r.hint)})` : ''}</td>
                <td>${escapeHtml(r.outputText)}</td>
                <td>${r.semantic?.chrfPlusPlus ?? '-'}</td>
                <td>${r.structural?.passed ? 'PASS' : 'FAIL'}</td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    `;

    const onlyFailures = failuresOnlyEl.checked;
    const rows = (report.sampleResults || []).filter((r) => !onlyFailures || !r.structural?.passed);
    samplesWrap.innerHTML = rows.length
      ? `
      <table>
        <thead><tr><th>Dir</th><th>Sample</th><th>Mode / Context</th><th>chrF++</th><th>Inf ms</th><th>Structural</th><th>Placeholders</th><th>Warnings</th><th>Failures</th><th>Output</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `
              <tr>
                <td>${escapeHtml(r.direction)}</td>
                <td>${escapeHtml(r.sampleId)}</td>
                <td>${escapeHtml(r.mode)} (${escapeHtml(r.contextLabel)})</td>
                <td>${r.semantic?.chrfPlusPlus ?? '-'}</td>
                <td>${r.inferenceMs}</td>
                <td>${r.structural?.passed ? 'PASS' : '<strong class="banner-error" style="padding:1px 4px;">FAIL</strong>'}</td>
                <td>${r.structural?.placeholderPreservation == null ? 'Unavailable' : r.structural.placeholderPreservation + '%'}</td>
                <td><details><summary>${r.warnings?.length ?? 'Unavailable'}</summary>${escapeHtml(r.warnings?.join(' '))}</details></td>
                <td>${escapeHtml((r.structural?.integrityFailures || []).join('; '))}</td>
                <td>${escapeHtml(r.outputText)}</td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    `
      : '<p class="muted">No matching sample rows.</p>';
  }

  runBtn.addEventListener('click', async () => {
    if (!state.freeTextSamples?.samples) {
      statusEl.textContent = 'Evaluation manifest missing.';
      return;
    }
    runBtn.disabled = failuresOnlyEl.disabled = true;
    statusEl.textContent = 'Running live offline benchmark across the configured directions...';

    try {
      const textsByPath = {};
      for (const s of state.freeTextSamples.samples) {
        for (const lang of ['en', 'ml', 'hi']) {
          const rel = s.files?.[lang];
          if (!rel) continue;
          const res = await fetch(`/starter-kit/evaluation/${rel}`);
          if (res.ok) textsByPath[rel] = await res.text();
        }
      }
      const catalogJson = state.catalog.exportCatalog();
      const chunkFile = await fetch('/starter-kit/evaluation/optional_chunks.json');
      state.benchmarkReport = await runEvaluationSuite({
        engine: state.engine,
        samples: state.freeTextSamples.samples,
        textsByPath,
        dictionaryStore: state.dictionaryStore,
        catalogJson,
        chunkConfig: chunkFile.ok ? await chunkFile.json() : null,
        directions: ALL_EVALUATION_DIRECTIONS,
        engineFamily: 'indictrans2',
        isolateColdStart: true,
        externalRequestsCount: null,
      });
      renderReport();
    } catch (err) {
      statusEl.textContent = `Benchmark error: ${err?.message || err}`;
    } finally {
      runBtn.disabled = failuresOnlyEl.disabled = false;
    }
  });

  exportJsonBtn.addEventListener('click', () => {
    if (!state.benchmarkReport) return;
    downloadText('evaluation-results.json', exportEvaluationJson(state.benchmarkReport), 'application/json');
  });

  exportCsvBtn.addEventListener('click', () => {
    if (!state.benchmarkReport) return;
    downloadText('evaluation-results.csv', exportEvaluationCsv(state.benchmarkReport), 'text/csv');
  });

  failuresOnlyEl.addEventListener('change', renderReport);
  renderReport();
}
