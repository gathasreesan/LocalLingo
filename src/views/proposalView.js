import {
  pendingReview,
  isFinalVariant,
  translateTemplate,
  populateMissingCategoryDrafts,
  editTemplateVariant,
  confirmVariantReview,
  validateTemplateVariant,
  approveTemplateVariant,
  renderProposal,
} from '../proposals/index.js';

function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function mountProposalView(root, state) {
  root.innerHTML = `
    <div class="card stack">
      <ol class="steps" aria-label="Proposal stages">
        ${['Select','Generate','Edit','Validate','Review','Approve','Render'].map(step => '<li>' + step + '</li>').join('')}
      </ol>
      <div class="studio-setup">
        <label>Template<select id="prop-template"></select></label>
        <label>Language<select id="prop-locale">
          <option value="ml">Malayalam (ml)</option>
          <option value="hi">Hindi (hi)</option>
          <option value="en">English (en)</option>
        </select></label>
        <label>Customer<select id="prop-customer"></select></label>
      </div>
      <div class="actions">
        <button class="primary" id="gen-draft-btn" type="button">Generate draft</button>
        <button id="export-variants-btn" type="button">Export Variants JSON</button>
        <label class="file-button">Import Variants <input id="import-variants-input" type="file" accept=".json" /></label>
      </div>
      </div><div class="card stack">
      <div class="section-heading"><h2>Approval requirements</h2><span id="prop-status" role="status" class="muted"></span></div>
      <details id="proposal-dictionary">
        <summary></summary>
        <p>Check the category labels and glossary below. Edits are saved locally. Glossary changes also require a fresh template review.</p>
        <div id="proposal-terms" style="max-height: 22rem; overflow: auto"></div>
        <button id="approve-proposal-dictionary" type="button">Approve reviewed dictionary</button>
        <span role="status" id="dictionary-feedback"></span>
      </details>
      <div id="variant-review" role="status"></div>
      <div class="actions">
        <button id="validate-tpl-btn" type="button">Validate placeholders</button>
        <button id="confirm-risk-review-btn" type="button">Confirm Human Review</button>
        <button class="primary" id="approve-tpl-btn" type="button" aria-describedby="variant-review">Approve &amp; Save Variant</button>
        <button id="render-prop-btn" type="button">Render without AI</button>
      </div>
      <div role="alert" id="prop-alert" hidden></div>
    </div>

    <div class="grid-2 document-grid">
      <div class="card stack">
        <h2>Template editor</h2>
        <div class="stack" id="variant-editor">Select a template and generate or load a localized variant.</div>
      </div>
      <div class="card stack">
        <div class="actions">
          <h2>Customer preview</h2>
          <button id="export-rendered-btn" type="button" disabled>Export JSON</button>
        </div>
        <p id="render-model-note" class="muted"></p>
        <div id="proposal-preview">Approve a template variant, then click Render Proposal.</div>
      </div>
    </div>
  `;

  const tplSelect = root.querySelector('#prop-template');
  const locSelect = root.querySelector('#prop-locale');
  const custSelect = root.querySelector('#prop-customer');
  const genDraftBtn = root.querySelector('#gen-draft-btn');
  const validateBtn = root.querySelector('#validate-tpl-btn');
  const approveBtn = root.querySelector('#approve-tpl-btn');
  const confirmBtn = root.querySelector('#confirm-risk-review-btn');
  const panel = root.querySelector('#variant-review');
  const dictionary = root.querySelector('#proposal-dictionary');
  const terms = root.querySelector('#proposal-terms');
  const approveDictionary = root.querySelector('#approve-proposal-dictionary');
  const dictionaryFeedback = root.querySelector('#dictionary-feedback');
  const renderBtn = root.querySelector('#render-prop-btn');
  const exportVariantsBtn = root.querySelector('#export-variants-btn');
  const importVariantsInput = root.querySelector('#import-variants-input');
  const exportRenderedBtn = root.querySelector('#export-rendered-btn');
  const statusEl = root.querySelector('#prop-status');
  const alertEl = root.querySelector('#prop-alert');
  const editorEl = root.querySelector('#variant-editor');
  const previewEl = root.querySelector('#proposal-preview');
  const renderModelNote = root.querySelector('#render-model-note');

  let activeVariant = null;
  let lastRendered = null;
  let previewInputs = null;
  let dictionaryRevision = 0;

  function showModelStatus({ modelStatus }) {
    renderModelNote.textContent = lastRendered
      ? modelStatus + ' | Rendered without AI inference | Currency: ' + lastRendered.currency + ' (no FX conversion)'
      : modelStatus;
  }
  state.engine.subscribe(showModelStatus);

  function invalidatePreview() {
    lastRendered = previewInputs = null;
    clearAlert();
    statusEl.textContent = 'Select or generate a draft.';
    previewEl.replaceChildren();
    showModelStatus(state.engine.getStatus());
    exportRenderedBtn.disabled = true;
  }
  custSelect.addEventListener('change', () => {
    invalidatePreview();
    updateReview();
  });

  function renderDictionary() {
    const locale = locSelect.value;
    dictionary.hidden = locale === 'en';
    dictionaryFeedback.textContent = '';
    if (dictionary.hidden) return;
    const { categories, glossary } = state.dictionaryStore.exportState();
    let rows = '';
    for (const [group, entries] of Object.entries(categories.translations.en)) {
      for (const [id, source] of Object.entries(entries)) {
        const value = categories.translations[locale]?.[group]?.[id] || '';
        rows += `<tr><th scope="row">${escapeHtml(source)}</th><td>
          <input aria-label="${escapeAttr(source)}" data-group="${escapeAttr(group)}" data-id="${escapeAttr(id)}"
            type="text" value="${escapeAttr(value)}"></td></tr>`;
      }
    }
    for (const entry of glossary.terms) {
      const value = entry.preferredTranslations?.[locale] || '';
      rows += `<tr><th scope="row">${escapeHtml(entry.term)}</th><td>${entry.preserveExact
        ? escapeHtml(entry.term) + ' (keep exact)'
        : `<input aria-label="${escapeAttr(entry.term)}" data-term="${escapeAttr(entry.term)}"
             type="text" value="${escapeAttr(value)}">`}</td></tr>`;
    }
    terms.innerHTML = `<table><thead><tr><th>English</th><th>${locale === 'ml' ? 'Malayalam' : 'Hindi'}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  terms.addEventListener('change', ({ target }) => {
    const { term, group, id } = target.dataset;
    const locale = locSelect.value;
    const value = target.value.trim();
    if (term) state.dictionaryStore.upsertGlossaryTerm({ term, preferredTranslations: { [locale]: value } });
    else state.dictionaryStore.setCategoryTranslation(locale, group, id, value);
    state.packManager.persistState();
    target.value = value;
    dictionaryFeedback.textContent = 'Saved locally. Review any changes before approving.';
    state.notify(term ? 'dictionary' : 'labels', locale, root);
  });

  approveDictionary.addEventListener('click', () => {
    try {
      state.dictionaryStore.approve(locSelect.value);
      state.packManager.persistState();
      state.notify('labels', locSelect.value);
      dictionary.open = false;
    } catch (error) {
      dictionaryFeedback.textContent = error.message;
    }
  });

  state.subscribe((change, locale, origin) => {
    if (change === 'dictionary') {
      for (const variant of state.variantStore.listVariants({ locale })) {
        if (variant.locale === 'en') continue;
        variant.preserveExactTerms = state.dictionaryStore.getPreserveExactTerms();
        const draft = editTemplateVariant(variant);
        draft.riskAssessment.requiresReview = true;
        state.variantStore.saveVariant(draft);
      }
    }
    if (locale && locale !== locSelect.value) return;
    if (change === 'dictionary') {
      dictionaryRevision++;
      loadStoredVariant(origin);
    } else {
      invalidatePreview();
      if (origin !== root) renderDictionary();
      updateReview();
    }
  });

  function showAlert(cls, msg) {
    alertEl.hidden = false;
    alertEl.className = cls;
    alertEl.textContent = msg;
  }

  function clearAlert() {
    alertEl.hidden = true;
    alertEl.textContent = '';
  }

  function populateSelectors() {
    tplSelect.innerHTML = state.templates
      .map((t) => `<option value="${t.templateId}">${escapeHtml(t.title)}</option>`)
      .join('');
    custSelect.innerHTML = state.customers
      .map(
        (c) =>
          `<option value="${c.customerId}">${escapeHtml(c.customerName)} · ${c.customerId} · ${c.currency}</option>`
      )
      .join('');
  }

  function getSelectedTemplate() {
    return state.templates.find((t) => t.templateId === tplSelect.value) || null;
  }

  function getSelectedCustomer() {
    return state.customers.find((c) => c.customerId === custSelect.value) || null;
  }

  function loadStoredVariant(origin) {
    const tpl = getSelectedTemplate();
    if (!tpl) return;
    activeVariant = state.variantStore.getVariant(tpl.templateId, tpl.schemaVersion ?? 1, locSelect.value);
    if (origin !== root) renderDictionary();
    renderVariantEditor();
  }

  function renderVariantEditor() {
    invalidatePreview();
    if (!activeVariant) {
      editorEl.innerHTML = '<p class="muted">Generate or import a variant to edit its wording and placeholders.</p>';
      updateReview();
      return;
    }

    const v = activeVariant;
    let html = `
      <label for="ed-title">Title · ${escapeHtml(v.sourceTitle)}</label>
      <input id="ed-title" type="text" style="width:100%;box-sizing:border-box;margin-bottom:8px;" value="${escapeAttr(v.translatedTitle)}" />
    `;

    for (const block of v.blocks || []) {
      if (block.type === 'text' || block.type === 'conditionalText') {
        html += `
          <div class="stack">
            <label for="field-${escapeAttr(block.id)}"><strong>${escapeHtml(block.id.replaceAll("_"," "))}</strong>${block.type === "conditionalText" ? " · Conditional" : ""} · <span class="muted">${escapeHtml(block.sourceText)}</span></label>
            <textarea id="field-${escapeAttr(block.id)}" data-block-id="${block.id}" rows="2">${escapeHtml(block.translatedText)}</textarea>
          </div>
        `;
      } else if (block.type === 'serviceTable') {
        html += `
          <div class="stack">
            <label for="ed-services"><strong>Service table</strong> · <span class="muted">${escapeHtml(block.sourceText)}</span></label>
            <input id="ed-services" type="text" data-table-heading="${block.id}" style="width:100%;box-sizing:border-box;" value="${escapeAttr(block.translatedText)}" />
            <div class="grid-2">
              ${(block.columns || [])
                .map(
                  (col) => `
                  <label>${escapeHtml(col.sourceText)}: <input type="text" data-col-block="${block.id}" data-col-id="${col.id}" value="${escapeAttr(col.translatedText)}" /></label>
                `
                )
                .join('')}
            </div>
          </div>
        `;
      } else if (block.type === 'totals') {
        const labels = block.translatedLabels || {};
        html += `
          <div class="stack">
            <h3>Billing labels</h3>
            <div class="grid-2">
              ${Object.keys(block.labels || {})
                .map(
                  (k) => `<label>${escapeHtml(block.labels[k])}: <input type="text" data-totals-block="${block.id}" data-totals-key="${k}" value="${escapeAttr(labels[k] || '')}" /></label>`
                )
                .join('')}
            </div>
          </div>
        `;
      }
    }

    editorEl.innerHTML = html;
    for (const field of editorEl.querySelectorAll('textarea,input')) field.lang = locSelect.value;

    updateReview();
    editorEl.querySelector('#ed-title').addEventListener('input', (e) => {
      activeVariant = editTemplateVariant(activeVariant, { translatedTitle: e.target.value });
      state.variantStore.saveVariant(activeVariant);
    });
    editorEl.querySelectorAll('textarea[data-block-id]').forEach((el) => {
      el.addEventListener('input', (e) => {
        const id = e.target.getAttribute('data-block-id');
        activeVariant = editTemplateVariant(activeVariant, {
          blocks: { [id]: { translatedText: e.target.value } },
        });
        state.variantStore.saveVariant(activeVariant);
      });
    });
    editorEl.querySelectorAll('input[data-table-heading]').forEach((el) => {
      el.addEventListener('input', (e) => {
        const id = e.target.getAttribute('data-table-heading');
        activeVariant = editTemplateVariant(activeVariant, {
          blocks: { [id]: { translatedText: e.target.value } },
        });
        state.variantStore.saveVariant(activeVariant);
      });
    });
    editorEl.querySelectorAll('input[data-col-id]').forEach((el) => {
      el.addEventListener('input', (e) => {
        const bId = e.target.getAttribute('data-col-block');
        const cId = e.target.getAttribute('data-col-id');
        activeVariant = editTemplateVariant(activeVariant, {
          blocks: { [bId]: { columns: { [cId]: e.target.value } } },
        });
        state.variantStore.saveVariant(activeVariant);
      });
    });
    editorEl.querySelectorAll('input[data-totals-key]').forEach((el) => {
      el.addEventListener('input', (e) => {
        const bId = e.target.getAttribute('data-totals-block');
        const k = e.target.getAttribute('data-totals-key');
        activeVariant = editTemplateVariant(activeVariant, {
          blocks: { [bId]: { labels: { [k]: e.target.value } } },
        });
        state.variantStore.saveVariant(activeVariant);
      });
    });
  }

  function updateReview() {
    const v = activeVariant;
    const locale = locSelect.value;
    const busy = genDraftBtn.disabled;
    const dictionaryReady = state.dictionaryStore.isApproved(locale);
    const validation = v && validateTemplateVariant(v, getSelectedTemplate());
    const pending = v && pendingReview({ ...v, validation });
    const valid = Boolean(validation?.valid);
    const ready = !busy && valid && !pending && dictionaryReady;
    const approved = ready && isFinalVariant(v);
    const language = locale === 'ml' ? 'Malayalam' : 'Hindi';
    dictionary.querySelector('summary').textContent = language + ' dictionary: ' +
      (dictionaryReady ? 'approved (view or edit)' : 'review and approve here');
    dictionary.inert = busy;
    approveDictionary.disabled = busy || dictionaryReady;
    approveDictionary.textContent = dictionaryReady ? 'Dictionary approved' : 'Approve reviewed ' + language + ' dictionary';
    approveBtn.disabled = !ready || approved;
    renderBtn.disabled = !approved;
    validateBtn.disabled = !v || busy;
    confirmBtn.hidden = !pending;
    confirmBtn.disabled = busy || !valid || !dictionaryReady;

    const stage = !v || busy ? 2 : approved ? 7 : ready ? 6 : valid ? 5 : 3;
    root.querySelectorAll('.steps li').forEach((step, i) => {
      step.classList.toggle('done', i < stage - 1);
      if (i + 1 === stage) step.setAttribute('aria-current','step');
      else step.removeAttribute('aria-current');
    });
    genDraftBtn.textContent = busy ? "Generating…" : v ? "Update draft" : "Generate draft";
    panel.className = 'muted';
    if (busy || !v) {
      statusEl.textContent = busy ? 'Generating draft…' : 'Awaiting draft';
      panel.textContent = busy ? 'Generating draft...' : 'Generate a draft or import a saved variant to begin.';
      return;
    }
    const risk = v.riskAssessment;
    const levels = [risk.semanticRisk, ...validation.findings.map(f => f.semantic.semanticRisk)];
    if (!valid || (pending && levels.includes('high'))) panel.className = 'banner-error';
    else if (pending && levels.includes('medium')) panel.className = 'banner-warn';
    const issues = [
      ...validation.errors,
      ...validation.missingPlaceholders.map(m => m.blockId + ': restore ' + m.placeholder),
      ...validation.extraPlaceholders.map(m => m.blockId + ': remove unexpected ' + m.placeholder),
    ];
    if (pending) {
      issues.push(...(risk.reviewReasons || []));
      for (const { field, semantic } of validation.findings) {
        for (const reason of [...semantic.reviewReasons, ...semantic.advisories]) issues.push(field + ': ' + reason);
      }
    }
    const steps = [
      valid ? 'Structural checks passed.' : 'Correct the fields listed below.',
      pending ? 'Compare the draft with the source, then confirm human review.' :
        risk.reviewed ? 'Template review confirmed.' : 'No additional review required.',
    ];
    if (!dictionaryReady) steps.unshift('Open the ' + language + ' dictionary above and approve the labels.');
    panel.innerHTML = '<ul>' + [...steps, ...new Set(issues)].map(s => '<li>' + escapeHtml(s) + '</li>').join('') + '</ul>';
    statusEl.textContent = approved ? 'Saved and approved. Ready to render.' :
      ready ? 'Ready to approve and save.' : 'Approval pending. Complete the requirements above.';
  }

  confirmBtn.addEventListener('click', () => {
    updateReview();
    if (confirmBtn.disabled || confirmBtn.hidden) return;
    try {
      activeVariant = state.variantStore.saveVariant(confirmVariantReview(activeVariant, { reviewer: 'ui-reviewer' }));
      updateReview();
    } catch (error) {
      showAlert('banner-error', error.message);
    }
  });

  editorEl.addEventListener('input', () => {
    invalidatePreview();
    updateReview();
  });

  function renderProposalPreview(rendered) {
    lastRendered = rendered;
    previewInputs = JSON.stringify([getSelectedCustomer(), activeVariant]);
    exportRenderedBtn.disabled = rendered.warnings.length > 0 || !isFinalVariant(activeVariant);
    showModelStatus(state.engine.getStatus());

    let html = `<div class="letterhead">SolYield</div><h4>${escapeHtml(rendered.title)}</h4>`;
    html += `<p class="muted">Proposal: ${escapeHtml(rendered.proposalId)} | Customer: ${escapeHtml(rendered.customerId)}</p>`;
    if (rendered.warnings.length) {
      html += `<div class="banner-warn">${rendered.warnings.map(escapeHtml).join('<br/>')}</div>`;
    }

    for (const block of rendered.blocks) {
      if (block.type === 'text' || block.type === 'conditionalText') {
        html += `<p>${escapeHtml(block.text)}</p>`;
      } else if (block.type === 'serviceTable') {
        html += `<h5>${escapeHtml(block.heading)}</h5><div class="table-scroll"><table><thead><tr>`;
        for (const col of block.columns) html += `<th>${escapeHtml(col.label)}</th>`;
        html += '</tr></thead><tbody>';
        for (const row of block.rows) {
          html += '<tr>';
          for (const col of block.columns) html += `<td>${escapeHtml(row.cells[col.id])}</td>`;
          html += '</tr>';
        }
        html += '</tbody></table></div>';
        if (block.excludedRows?.length) {
          html += `<p class="muted">Excluded rows: ${block.excludedRows.map((r) => `${r.serviceId} (${r.excludedReason})`).join(', ')}</p>`;
        }
      } else if (block.type === 'totals') {
        html += '<table class="bill"><tbody>';
        for (const item of block.items) {
          html += `<tr><th>${escapeHtml(item.label)}</th><td>${escapeHtml(item.formatted)}</td></tr>`;
        }
        html += '</tbody></table>';
      }
    }

    previewEl.lang = locSelect.value;
    previewEl.innerHTML = html;
  }

  genDraftBtn.addEventListener('click', async () => {
    const tpl = getSelectedTemplate();
    if (!tpl) return;
    clearAlert();
    invalidatePreview();
    const revision = dictionaryRevision;
    editorEl.inert = true;
    importVariantsInput.disabled = true;
    tplSelect.disabled = locSelect.disabled = true;
    genDraftBtn.disabled = true;
    updateReview();
    statusEl.textContent = `Status: Translating template "${tpl.templateId}" to "${locSelect.value}"...`;

    try {
      if (locSelect.value !== 'en') {
        await populateMissingCategoryDrafts(state.dictionaryStore, {
          locale: locSelect.value,
          engine: state.engine,
        });
        state.packManager.persistState();
        state.notify('labels');
      }
      const existing = state.variantStore.getVariant(tpl.templateId, tpl.schemaVersion ?? 1, locSelect.value);
      const draft = await translateTemplate(tpl, {
        locale: locSelect.value,
        engine: state.engine,
        dictionaryStore: state.dictionaryStore,
        existingVariant: existing,
      });
      if (dictionaryRevision !== revision) throw new Error('Glossary changed during generation. Retry the draft.');
      activeVariant = state.variantStore.saveVariant(draft);
      renderVariantEditor();
      const engine = activeVariant.enginesUsed.join(', ') || 'no inference';
      showAlert('muted', 'Draft saved (' + engine + ').' +
        (activeVariant.segmentedFallback ? ' Protected segments were retried separately.' : ''));
    } catch (err) {
      showAlert('banner-error', err?.message || String(err));
      statusEl.textContent = 'Status: Draft generation failed';
    } finally {
      editorEl.inert = false;
      importVariantsInput.disabled = tplSelect.disabled = locSelect.disabled = genDraftBtn.disabled = false;
      updateReview();
    }
  });

  validateBtn.addEventListener('click', () => {
    const tpl = getSelectedTemplate();
    if (!activeVariant || !tpl) return;
    updateReview();
    const res = validateTemplateVariant(activeVariant, tpl);
    if (res.valid) {
      showAlert('banner-ok', 'Validation passed: all schema fields and {{placeholders}} are intact.');
    } else {
      showAlert('banner-error', 'Correct the listed fields before approving.');
    }
  });

  approveBtn.addEventListener('click', () => {
    updateReview();
    if (approveBtn.disabled) return;
    const tpl = getSelectedTemplate();
    if (!activeVariant || !tpl) return;
    try {
      const approved = approveTemplateVariant(activeVariant, { sourceTemplate: tpl });
      activeVariant = state.variantStore.saveVariant(approved);
      renderVariantEditor();
      showAlert('banner-ok', `Approved variant ${activeVariant.templateId} v${activeVariant.schemaVersion} (${activeVariant.locale}).`);
      statusEl.textContent = 'Status: Approved and saved to localStorage';
    } catch (err) {
      showAlert('banner-error', err?.message || String(err));
    }
  });

  function renderCurrent() {
    const tpl = getSelectedTemplate();
    const customer = getSelectedCustomer();
    if (!tpl || !customer || !activeVariant) throw new Error('Select a saved variant and customer.');
    const saved = state.variantStore.getVariant(tpl.templateId, tpl.schemaVersion, locSelect.value);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(activeVariant) ||
        !validateTemplateVariant(saved, tpl).valid) {
      throw new Error('Template changed. Reopen and validate the selected variant.');
    }
    return renderProposal({ templateVariant: saved, customer, dictionaryStore: state.dictionaryStore });
  }

  renderBtn.addEventListener('click', () => {
    invalidatePreview();
    try {
      const rendered = renderCurrent();
      renderProposalPreview(rendered);
      statusEl.textContent = `Status: Rendered ${rendered.proposalId} without invoking AI model`;
    } catch (err) {
      showAlert('banner-error', err?.message || String(err));
    }
  });

  exportVariantsBtn.addEventListener('click', () => {
    downloadJson('locallingo-template-variants.json', state.variantStore.exportVariants());
  });

  importVariantsInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      importVariantsInput.value = '';
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data?.variants)) throw new Error('Expected a variants list.');
      for (const item of data.variants) {
        const template = state.templates.find(t => t.templateId === item.templateId);
        if (!template || !['ml', 'hi', 'en'].includes(item.locale) || !Array.isArray(item.blocks) ||
            validateTemplateVariant(item, template).errors.some(e => e.startsWith('Source '))) {
          throw new Error('Template source or language does not match the local templates.');
        }
      }
      const conflicts = data.variants.some(item => {
        const local = state.variantStore.getVariant(item.templateId, item.schemaVersion, item.locale);
        return local && JSON.stringify(local) !== JSON.stringify(item);
      });
      if (conflicts && !window.confirm('Replace conflicting saved variants and their manual edits?')) return;
      const count = state.variantStore.importVariants(data);
      loadStoredVariant();
      showAlert('banner-ok', `Imported ${count} template variant(s).`);
    } catch (err) {
      showAlert('banner-error', `Import failed: ${err?.message || err}`);
    }
  });

  exportRenderedBtn.addEventListener('click', () => {
    if (!lastRendered) return;
    try {
      const current = renderCurrent();
      if (current.warnings.length || previewInputs !== JSON.stringify([getSelectedCustomer(), activeVariant]) ||
          JSON.stringify(current) !== JSON.stringify(lastRendered)) {
        throw new Error('Proposal changed or contains unresolved values. Render and verify again.');
      }
      downloadJson(`proposal-${current.proposalId}-${current.locale}.json`, {
        ...current, renderedAt: new Date().toISOString(),
      });
    } catch (error) {
      invalidatePreview();
      showAlert('banner-error', error.message);
    }
  });

  tplSelect.addEventListener('change', loadStoredVariant);
  locSelect.addEventListener('change', loadStoredVariant);

  populateSelectors();
  loadStoredVariant();
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, '&quot;');
}
