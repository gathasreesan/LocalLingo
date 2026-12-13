import { icon } from '../app/icons.js';
import { validateTranslation } from '../localization/index.js';
import { resolveEngineSpec } from '../translator/modelRegistry.js';

export function mountTranslatorView(root, state) {
  const languages = '<option value="en">English</option><option value="ml">Malayalam</option><option value="hi">Hindi</option>';
  root.innerHTML = `
    <div class="card translation">
      <div class="language-row">
        <label>${icon('globe')}<select id="src-lang" aria-label="Source language">${languages}</select></label>
        <button id="swap-btn" type="button" aria-label="Swap languages" title="Swap languages">${icon('swap')}</button>
        <label>${icon('globe')}<select id="tgt-lang" aria-label="Target language">${languages}</select></label>
      </div>
      <div class="text-panes">
        <div class="text-pane">
          <div class="section-heading"><label for="input-text" class="eyebrow">Source text</label>
            <button class="quiet" id="clear-btn" title="Clear input">${icon('close')}Clear</button>
          </div>
          <textarea id="input-text" rows="5" placeholder="Type or paste text to translate…" spellcheck="false">Clean the solar panels every month.</textarea>
          <div class="pane-foot muted"><span id="count"></span><span class="shortcut"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></span></div>
        </div>
        <div class="text-pane target-pane">
          <div class="section-heading"><span id="output-label" class="eyebrow">Translation</span>
            <button class="quiet" disabled id="copy-btn" title="Copy current output">${icon('copy')}Copy</button>
          </div>
          <pre id="output-text" aria-labelledby="output-label" aria-live="polite"></pre>
          <div class="empty-translation" role="status"><span>${icon('translator')}</span><div>Your translation will appear here</div></div>
          <div class="pane-foot muted"><span role="status" id="result-note">Waiting for translation</span>
            <button class="quiet" id="export-reviewed-btn" disabled title="Complete translation and any required review to export">${icon('export')}Export JSON</button>
          </div>
        </div>
      </div>
      <div class="translation-bar">
        <span class="privacy">${icon('shield')}Processed on this device</span>
        <div class="actions">
          <button id="compare-btn" title="Compare context off and on for the same text">${icon('compare')}Compare modes</button>
          <button id="translate-btn" class="primary">Translate ${icon('arrow')}</button>
        </div>
      </div>
    </div>
    <div id="translation-checks" class="stack">
      <div id="review-badges" class="row"></div>
      <div id="review-banner" role="status" hidden></div>
      <p id="warnings" role="status"></p>
    </div>
    <div id="review-workspace" class="card stack" hidden>
      <h3 class="with-icon">${icon('shield')}Human review</h3>
      <div class="grid-2">
        <div><h4>Original source</h4><pre id="review-source-text"></pre></div>
        <div><h4>Generated translation</h4><pre id="review-generated-text"></pre></div>
      </div>
      <label for="reviewed-output-input">Reviewed translation</label>
      <textarea id="reviewed-output-input" rows="3" aria-describedby="review-banner"></textarea>
      <div class="actions">
        <button id="approve-review-btn" class="primary">${icon('check')}Approve reviewed translation</button>
        <button id="source-fallback-btn">Use original source</button>
      </div>
    </div>
    <div id="comparison-panel" class="card stack" hidden>
      <h3 class="with-icon">${icon('compare')}Mode comparison</h3>
      <div class="grid-2">
        <div class="stack"><h4>Baseline · Context off</h4><pre id="base-output"></pre><p id="base-meta" class="muted"></p></div>
        <div class="stack"><h4>Enhanced · Context on</h4><pre id="enh-output"></pre><p id="enh-meta" class="muted"></p></div>
      </div>
    </div>
    <div class="card stack settings">
      <div class="section-heading"><h3>${icon('tune')}Translation settings</h3>
        <label class="toggle"><input id="ctx-enabled" type="checkbox" role="switch" checked>Domain context</label>
      </div>
      <div class="grid-2">
        <label>Translation engine
          <select id="engine-select">
            <option value="auto" selected>Auto (Recommended Model)</option>
            <option value="indictrans2">IndicTrans2 (200M/320M INT8)</option>
            <option value="marianmt">MarianMT (OPUS-MT Baseline)</option>
          </select>
        </label>
        <label>Domain
          <select id="domain-select">
            <option value="solar">Solar &amp; electrical</option>
            <option value="battery_management">Battery management</option>
            <option value="service">Service</option>
            <option value="billing">Billing</option>
            <option value="general">General</option>
          </select>
        </label>
        <label>Context hint <small>Optional</small><input id="ctx-hint" type="text" placeholder="e.g. Solar panel maintenance"></label>
        <label>Protected terms <small>Comma-separated</small><input id="protected-terms" type="text" placeholder="e.g. INV-03, SolYield"></label>
      </div>
      <details class="runtime">
        <summary>Model &amp; performance details</summary>
        <div class="section-heading"><div class="muted"><div id="translator-model"></div>
          <p id="status" role="status">Status: Idle</p><p id="route"></p><p id="latency">No measurement yet</p></div>
          <button id="unload-btn">Unload model</button></div>
      </details>
    </div>

  `;

  const srcSelect = root.querySelector('#src-lang');
  const tgtSelect = root.querySelector('#tgt-lang');
  tgtSelect.value = 'ml';
  const engineSelect = root.querySelector('#engine-select');
  const swapBtn = root.querySelector('#swap-btn');
  const unloadBtn = root.querySelector('#unload-btn');
  const ctxEnabledEl = root.querySelector('#ctx-enabled');
  const domainEl = root.querySelector('#domain-select');
  const hintEl = root.querySelector('#ctx-hint');
  const protectedEl = root.querySelector('#protected-terms');
  const inputEl = root.querySelector('#input-text');
  const translateBtn = root.querySelector('#translate-btn');
  const compareBtn = root.querySelector('#compare-btn');
  const clearBtn = root.querySelector('#clear-btn');
  const copyBtn = root.querySelector('#copy-btn');
  const exportReviewedBtn = root.querySelector('#export-reviewed-btn');
  const statusEl = root.querySelector('#status');
  const modelEl = root.querySelector('#translator-model');
  state.engine.subscribe(({ modelStatus }) => { modelEl.textContent = modelStatus; });
  const warningsEl = root.querySelector('#warnings');
  const latencyEl = root.querySelector('#latency');
  const reviewBadgesEl = root.querySelector('#review-badges');
  const reviewBanner = root.querySelector('#review-banner');
  const outputEl = root.querySelector('#output-text');
  const reviewWorkspace = root.querySelector('#review-workspace');
  const reviewSourceEl = root.querySelector('#review-source-text');
  const reviewGeneratedEl = root.querySelector('#review-generated-text');
  const reviewedInputEl = root.querySelector('#reviewed-output-input');
  const approveReviewBtn = root.querySelector('#approve-review-btn');
  const fallbackBtn = root.querySelector('#source-fallback-btn');
  const comparisonPanel = root.querySelector('#comparison-panel');
  const baseMeta = root.querySelector('#base-meta');
  const baseOutput = root.querySelector('#base-output');
  const enhMeta = root.querySelector('#enh-meta');
  const enhOutput = root.querySelector('#enh-output');

  let busy = false;
  const resultNote = root.querySelector('#result-note');
  const outputLabel = root.querySelector('#output-label');
  const placeholder = root.querySelector('.empty-translation div');
  const route = root.querySelector('#route');
  const translation = root.querySelector('.translation');
  function setBusy(value) {
    busy = value;
    translation.setAttribute('aria-busy', String(value));
    placeholder.textContent = value ? 'Translating on this device…' : 'Your translation will appear here';
    syncDirectionState();
    if (!value && currentReviewState?.reviewStatus === 'source_fallback') outputEl.lang = srcSelect.value;
  }

  function updateInputs() {
    root.querySelector('#count').textContent = Array.from(inputEl.value).length + ' characters';
    inputEl.lang = srcSelect.value;
    outputEl.lang = reviewedInputEl.lang = tgtSelect.value;
    domainEl.disabled = hintEl.disabled = !ctxEnabledEl.checked;
    reviewSourceEl.lang = srcSelect.value;
    reviewGeneratedEl.lang = baseOutput.lang = enhOutput.lang = tgtSelect.value;
  }
  inputEl.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      translateBtn.click();
    }
  });
  let revision = 0;
  function invalidate() {
    revision++;
    currentReviewState = null;
    updateReviewStatusUi();
    comparisonPanel.hidden = true;
    outputEl.textContent = '';
    statusEl.textContent = 'Status: Ready to translate';
    latencyEl.textContent = 'No measurement yet';
    warningsEl.textContent = '';
    syncDirectionState();
  }

  for (const field of [inputEl, engineSelect, ctxEnabledEl, domainEl, hintEl, protectedEl]) {
    field.addEventListener('input', invalidate);
    field.addEventListener('change', invalidate);
  }
  state.subscribe(invalidate);
  let currentReviewState = null;

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function syncDirectionState() {
    const dir = `${srcSelect.value}-${tgtSelect.value}`;
    const spec = resolveEngineSpec(srcSelect.value, tgtSelect.value, { engine: engineSelect.value });
    if (!spec) {
      warningsEl.textContent = `Warnings: Unsupported direction "${dir}". Supported: en-ml, ml-en, en-hi, hi-en, ml-hi, hi-ml.`;
      translateBtn.disabled = true;
      compareBtn.disabled = true;
      return;
    }
    const unavailable = (spec.stages || [dir])
      .map(stage => state.packManager.isDirectionReady(stage, spec.engineFamily))
      .find(readiness => !readiness.ready);
    route.textContent = spec.pivot ? 'MarianMT via English · ' + spec.stages.join(' → ')
      : spec.engineFamily + ' · ' + spec.localModelId;
    if (unavailable) warningsEl.textContent = unavailable.warning + ' Check Language Packs.';
    translateBtn.disabled = compareBtn.disabled = busy || Boolean(unavailable) || !inputEl.value.trim();
    updateInputs();
  }

  function parseProtectedTerms() {
    return protectedEl.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function updateReviewStatusUi() {
    if (!currentReviewState) {
      reviewBadgesEl.innerHTML = '';
      outputLabel.textContent = 'Translation';
      copyBtn.disabled = true;
      resultNote.textContent = 'Waiting for translation';
      reviewBanner.hidden = true;
      reviewWorkspace.hidden = true;
      exportReviewedBtn.disabled = true;
      return;
    }

    const { structuralValid, semanticRisk, reviewStatus, reasons, sourceText, generatedText } = currentReviewState;
    const pending = reviewStatus === 'pending_review';
    copyBtn.disabled = !outputEl.textContent;
    approveReviewBtn.disabled = reviewStatus === 'approved';
    outputEl.lang = reviewStatus === 'source_fallback' ? srcSelect.value : tgtSelect.value;
    outputLabel.textContent = reviewStatus === 'source_fallback' ? 'Original source' :
      reviewStatus === 'approved' ? 'Reviewed translation' :
      currentReviewState.reviewedText !== null ? 'Edited draft' : 'Generated translation';
    resultNote.textContent = pending ? 'Review required for export' : 'Ready to export';
    resultNote.textContent += ' · ' + currentReviewState.engineFamily;
    const reviewLabel =
      reviewStatus === 'approved'
        ? 'Approved (Reviewed)'
        : reviewStatus === 'source_fallback'
        ? 'Source Fallback Active'
        : reviewStatus === 'pending_review'
        ? 'Pending Human Review'
        : 'No discrepancies detected';

    reviewBadgesEl.innerHTML = `
      <span class="badge ${structuralValid ? 'good' : 'critical'}">Structural Integrity: ${structuralValid ? 'VALID' : 'FAILED'}</span>
      <span class="badge ${semanticRisk === 'high' ? 'critical' : semanticRisk === 'medium' ? 'attention' : ''}">Semantic Risk: ${escapeHtml(semanticRisk)}</span>
      <span class="badge">Human Review Status: ${escapeHtml(reviewLabel)}</span>
    `;

    exportReviewedBtn.disabled = pending;
    reviewBanner.hidden = !pending;
    if (pending) {
      reviewBanner.className = !structuralValid || semanticRisk === 'high' ? 'banner-error'
        : semanticRisk === 'medium' ? 'banner-warn' : 'muted';
      reviewBanner.textContent = [...reasons, ...currentReviewState.advisories, 'Human verification required.'].join(' ');
    }
    if (reviewStatus !== 'low_risk_auto') {
      reviewWorkspace.hidden = false;
      reviewSourceEl.textContent = sourceText;
      reviewGeneratedEl.textContent = generatedText;
    } else {
      reviewWorkspace.hidden = true;
    }
  }

  function renderReviewFlag(res) {
    const integrity = res?.localization?.integrity;
    const semantic = res?.localization?.semantic;
    const structuralValid = integrity?.valid === true && Boolean(res.text.trim());
    const semanticRisk = semantic?.semanticRisk || 'low';
    const needsReview = Boolean(!structuralValid || semantic?.isSafetyCritical || res.metrics.pivot || semanticRisk !== 'low' || integrity?.requiresReview || semantic?.requiresReview);
    const reasons = Array.from(
      new Set([...(integrity?.warnings || []), ...(semantic?.reviewReasons || [])])
    );

    const otherWarnings = res.warnings.filter(w => !reasons.includes(w));
    warningsEl.textContent = otherWarnings.join(' | ');
    currentReviewState = {
      sourceText: inputEl.value,
      reviewedText: null,
      pivot: res.metrics.pivot,
      context: { enabled: res.localization.contextEnabled, domain: domainEl.value,
        hint: hintEl.value.trim(), protectedTerms: parseProtectedTerms() },
      generatedChecks: { integrity, semantic },
      advisories: semantic.advisories || [],
      generatedText: res?.text || '',
      finalText: res?.text || '',
      direction: res?.metrics?.direction || `${srcSelect.value}-${tgtSelect.value}`,
      engineFamily: res?.metrics?.engineFamily || 'auto',
      segmentedFallback: Boolean(res.localization.segmentedFallback),
      modelId: res?.metrics?.modelId || '',
      structuralValid,
      semanticRisk,
      needsReview,
      reasons,
      reviewStatus: needsReview ? 'pending_review' : 'low_risk_auto',
    };
    reviewedInputEl.value = res?.text || '';
    updateReviewStatusUi();
  }

  function checkEdit() {
    const review = currentReviewState;
    if (!review) return;
    const [srcLang, tgtLang] = review.direction.split('-');
    const reviewedText = reviewedInputEl.value.trim();
    const { integrity, semantic } = validateTranslation({
      sourceText: review.sourceText, translatedText: reviewedText, srcLang, tgtLang,
      dictionaryStore: state.dictionaryStore, context: review.context, pivot: review.pivot,
    });
    Object.assign(review, {
      reviewedText, reviewedChecks: { integrity, semantic }, finalText: null,
      structuralValid: integrity.valid, semanticRisk: semantic.semanticRisk,
      reasons: [...integrity.warnings, ...semantic.reviewReasons], advisories: semantic.advisories,
      reviewStatus: 'pending_review', needsReview: true,
    });
    outputEl.textContent = reviewedText;
    statusEl.textContent = 'Status: Pending human review';
    updateReviewStatusUi();
  }
  reviewedInputEl.addEventListener('input', checkEdit);

  approveReviewBtn.addEventListener('click', () => {
    checkEdit();
    if (!currentReviewState) return;
    const approvedText = reviewedInputEl.value.trim();
    if (!approvedText) {
      resultNote.textContent = 'Enter a translation before approval';
      statusEl.textContent = 'Status: Reviewed translation cannot be empty';
      return;
    }
    if (!currentReviewState.structuralValid || !currentReviewState.sourceText.trim()) {
      resultNote.textContent = 'Correct structural errors before approval';
      statusEl.textContent = 'Status: Correct structural errors before approval';
      return;
    }
    currentReviewState.finalText = approvedText;
    currentReviewState.reviewStatus = 'approved';
    outputEl.textContent = approvedText;
    state.approvedTranslations.push({
      ...currentReviewState,
      approvedText,
      approvedAt: new Date().toISOString(),
    });
    updateReviewStatusUi();
    statusEl.textContent = 'Status: Reviewed translation approved';
  });

  fallbackBtn.addEventListener('click', () => {
    if (!currentReviewState) return;
    currentReviewState.finalText = currentReviewState.sourceText;
    currentReviewState.reviewStatus = 'source_fallback';
    // Preserve generatedText untouched inside #review-generated-text; show source fallback as active output
    outputEl.textContent = currentReviewState.sourceText;
    updateReviewStatusUi();
    statusEl.textContent = 'Status: Reverted to explicit source fallback (generated translation preserved)';
  });

  exportReviewedBtn.addEventListener('click', () => {
    if (!currentReviewState) return;
    if (currentReviewState.reviewStatus === 'pending_review') return;
    if (currentReviewState.reviewStatus === 'approved' &&
        reviewedInputEl.value.trim() !== currentReviewState.reviewedText) {
      checkEdit();
      return;
    }
    const payload = {
      ...currentReviewState,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `locallingo-translation-${currentReviewState.direction}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  srcSelect.addEventListener('change', () => {
    if (srcSelect.value === tgtSelect.value) {
      tgtSelect.value = srcSelect.value === 'en' ? 'ml' : 'en';
    }
    invalidate();
  });

  tgtSelect.addEventListener('change', () => {
    if (tgtSelect.value === srcSelect.value) {
      srcSelect.value = tgtSelect.value === 'en' ? 'ml' : 'en';
    }
    invalidate();
  });

  swapBtn.addEventListener('click', () => {
    const prev = srcSelect.value;
    srcSelect.value = tgtSelect.value;
    tgtSelect.value = prev;
    invalidate();
  });

  clearBtn.addEventListener('click', () => {
    inputEl.value = '';
    invalidate();
    inputEl.focus();
  });

  copyBtn.addEventListener('click', async () => {
    const txt = outputEl.textContent || '';
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      resultNote.textContent = 'Copied to clipboard';
    } catch {
      resultNote.textContent = 'Select and copy the output manually';
    }
  });

  unloadBtn.addEventListener('click', async () => {
    unloadBtn.disabled = true;
    try {
      await state.engine.unloadAll();
      statusEl.textContent = 'Status: Unload complete';
    } catch (error) {
      statusEl.textContent = 'Status: Model release failed. ' + error.message;
    } finally {
      unloadBtn.disabled = false;
    }
  });

  translateBtn.addEventListener('click', async () => {
    const srcLang = srcSelect.value;
    const tgtLang = tgtSelect.value;
    const text = inputEl.value;
    invalidate();
    const request = revision;
    if (!text.trim()) return;

    setBusy(true);
    outputEl.textContent = '';
    reviewBanner.hidden = true;
    warningsEl.textContent = '';
    latencyEl.textContent = 'Latency: measuring...';
    statusEl.textContent = `Status: Running ${srcLang}->${tgtLang} in browser (WASM)...`;

    try {
      const res = await state.engine.translate({
        text,
        srcLang,
        tgtLang,
        engine: engineSelect.value,
        context: {
          enabled: ctxEnabledEl.checked,
          domain: domainEl.value,
          hint: hintEl.value.trim(),
          protectedTerms: parseProtectedTerms(),
        },
        dictionaryStore: state.dictionaryStore,
      });
      if (request !== revision) return;
      outputEl.textContent = res.text;
      warningsEl.textContent = '';
      const m = res.metrics;
      const disposedNote = m.disposedDirections.length
        ? ` | disposed: ${m.disposedDirections.join(', ')}`
        : '';
      latencyEl.textContent = `Latency: ${m.totalMs} ms (load: ${m.loadMs} ms, inference: ${m.inferenceMs} ms, cold: ${m.coldLoad}${disposedNote})`;
      statusEl.textContent = `Status: Done (${m.direction} via ${m.engineFamily || 'marianmt'}:${m.modelId})`;
      renderReviewFlag(res);
      resultNote.textContent += ' · ' + m.totalMs + ' ms';
    } catch (err) {
      if (request !== revision) return;
      reviewBanner.className = 'banner-error';
      reviewBanner.textContent = err?.message || String(err);
      reviewBanner.hidden = false;
      latencyEl.textContent = 'Latency: failed';
      statusEl.textContent = 'Status: Error';
    } finally {
      setBusy(false);
    }
  });

  compareBtn.addEventListener('click', async () => {
    const srcLang = srcSelect.value;
    const tgtLang = tgtSelect.value;
    const text = inputEl.value;
    invalidate();
    const request = revision;
    if (!text.trim()) return;

    setBusy(true);
    placeholder.textContent = 'Comparing context off and on…';
    statusEl.textContent = `Status: Comparing Baseline vs Enhanced (${srcLang}->${tgtLang})...`;

    try {
      const baseline = await state.engine.translate({
        text,
        srcLang,
        tgtLang,
        engine: engineSelect.value,
        context: { enabled: false, protectedTerms: parseProtectedTerms() },
        dictionaryStore: state.dictionaryStore,
      });
      if (request !== revision) return;
      const enhanced = await state.engine.translate({
        text,
        srcLang,
        tgtLang,
        engine: engineSelect.value,
        context: {
          enabled: true,
          domain: domainEl.value,
          hint: hintEl.value.trim(),
          protectedTerms: parseProtectedTerms(),
        },
        dictionaryStore: state.dictionaryStore,
      });

      if (request !== revision) return;
      comparisonPanel.hidden = false;
      latencyEl.textContent = 'Baseline ' + baseline.metrics.totalMs + ' ms · Enhanced ' + enhanced.metrics.totalMs + ' ms';
      baseMeta.textContent = `Structural integrity: ${baseline.localization.integrity.valid ? "valid" : "failed"} | Latency: ${baseline.metrics.totalMs} ms (inference: ${baseline.metrics.inferenceMs} ms)`;
      enhMeta.textContent = `Latency: ${enhanced.metrics.totalMs} ms (inference: ${enhanced.metrics.inferenceMs} ms) | Integrity valid: ${enhanced.localization.integrity.valid}`;
      for (const [meta, result] of [[baseMeta, baseline], [enhMeta, enhanced]]) {
        const risk = result.localization.semantic;
        meta.className = risk.semanticRisk === 'high' ? 'banner-error'
          : risk.semanticRisk === 'medium' ? 'banner-warn' : 'muted';
        if (risk.requiresReview) meta.textContent += ' · Human review required. ' + risk.reviewReasons.join(' ');
      }
      baseOutput.textContent = baseline.text;
      enhOutput.textContent = enhanced.text;

      outputEl.textContent = enhanced.text;
      warningsEl.textContent = '';
      renderReviewFlag(enhanced);
      statusEl.textContent = `Status: Comparison complete (${srcLang}->${tgtLang} via ${enhanced.metrics.engineFamily}: ${enhanced.metrics.modelId})`;
    } catch (err) {
      if (request !== revision) return;
      statusEl.textContent = 'Status: Error';
      reviewBanner.className = 'banner-error';
      reviewBanner.textContent = err.message;
      reviewBanner.hidden = false;
    } finally {
      setBusy(false);
    }
  });

  syncDirectionState();
}
