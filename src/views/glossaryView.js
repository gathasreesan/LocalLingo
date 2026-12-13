import { DOMAINS } from '../localization/index.js';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function mountGlossaryView(root, state) {
  const domains = DOMAINS.map(d => `<option value="${d}">${d.replaceAll('_',' ')}</option>`).join('');
  root.innerHTML = `
    <section class="card stack">
      <div class="section-heading">
        <h2>Regional dictionaries</h2>
        <div class="actions">
          <label class="file-button">Import JSON<input id="import-dict-input" type="file" accept=".json" /></label>
          <button id="export-dict-btn" type="button">Export JSON</button>
        </div>
      </div>
      <p class="muted">Review terms and category labels before approval. Changes save locally and can invalidate dictionary and proposal approvals.</p>
      <div class="actions">
        <button type="button" data-approve-dict="ml"></button>
        <button type="button" data-approve-dict="hi"></button>
      </div>
      <details><summary>Category labels</summary><div class="table-scroll" id="cat-table-wrap"></div></details>
      <details><summary>Context examples</summary><div class="table-scroll" id="ctx-table-wrap"></div></details>
      <p id="gl-status" role="status" class="notice">Edits save automatically on this device.</p>
    </section>
    <div class="card stack">
      <div class="section-heading">
        <h2>Terminology <span class="badge" id="term-count"></span></h2>
        <button class="primary" id="toggle-term" aria-controls="term-fields" aria-expanded="false">+ Add or update term</button>
      </div>
      <div hidden id="term-fields" class="notice grid-3">
        <label>English term<input id="new-term" type="text" required /></label>
        <label>Definition<input id="new-def" type="text" /></label>
        <label>Domain<select id="new-domain">${domains}</select></label>
        <label>Malayalam<input id="new-ml" lang="ml" type="text" /></label>
        <label>Hindi<input id="new-hi" lang="hi" type="text" /></label>
        <div class="actions">
          <label><input id="new-exact" type="checkbox" /> Protect spelling</label>
          <button id="add-term-btn" type="button">Save term</button>
        </div>
      </div>
      <div class="term-filter">
        <input id="gl-search" aria-label="Search terms" type="search" placeholder="Search terms, definitions or translations" />
        <select aria-label="Filter by domain" id="gl-domain"><option value="">All domains</option>${domains}</select>
      </div>
      <div class="table-scroll" id="gl-table-wrap"></div>
    </div>
  `;

  const searchEl = root.querySelector('#gl-search');
  const domainEl = root.querySelector('#gl-domain');
  const exportBtn = root.querySelector('#export-dict-btn');
  const importInput = root.querySelector('#import-dict-input');
  const newTermEl = root.querySelector('#new-term');
  const newDefEl = root.querySelector('#new-def');
  const newMlEl = root.querySelector('#new-ml');
  const newHiEl = root.querySelector('#new-hi');
  const newDomainEl = root.querySelector('#new-domain');
  const newExactEl = root.querySelector('#new-exact');
  const addBtn = root.querySelector('#add-term-btn');
  const statusEl = root.querySelector('#gl-status');
  const glTableWrap = root.querySelector('#gl-table-wrap');
  const catTableWrap = root.querySelector('#cat-table-wrap');
  const ctxTableWrap = root.querySelector('#ctx-table-wrap');

  const toggle = root.querySelector('#toggle-term');
  const fields = root.querySelector('#term-fields');
  toggle.onclick = () => {
    fields.hidden = !fields.hidden;
    toggle.setAttribute('aria-expanded', String(!fields.hidden));
    toggle.textContent = fields.hidden ? '+ Add or update term' : 'Close editor';
    if (!fields.hidden) newTermEl.focus();
  };
  const approvalButtons = root.querySelectorAll('[data-approve-dict]');
  for (const button of approvalButtons) {
    button.addEventListener('click', () => {
      const locale = button.dataset.approveDict;
      try {
        state.dictionaryStore.approve(locale);
        state.packManager.persistState();
        state.notify('labels', locale);
        statusEl.textContent = 'Approved and saved ' + locale + ' dictionary.';
      } catch (error) {
        statusEl.textContent = error.message;
      }
    });
  }

  function renderTables(change, locale, origin) {
    for (const button of approvalButtons) {
      const locale = button.dataset.approveDict;
      button.disabled = state.dictionaryStore.isApproved(locale);
      const name = locale === 'ml' ? 'Malayalam' : 'Hindi';
      button.textContent = button.disabled ? name + ' approved' : 'Approve reviewed ' + name + ' dictionary';
    }
    // Replacing fields on blur would discard the next click or Tab destination.
    if (origin === root) return;
    const query = searchEl.value.trim().toLowerCase();
    const dom = domainEl.value || null;
    const terms = state.dictionaryStore
      .getGlossaryTerms({ domain: dom, includeGeneral: !dom })
      .filter((t) => !query || t.term.toLowerCase().includes(query) || [t.definition, t.preferredTranslations?.ml, t.preferredTranslations?.hi].join(' ').toLowerCase().includes(query));
    root.querySelector('#term-count').textContent = terms.length;

    glTableWrap.innerHTML = `
      <table>
        <thead>
          <tr><th>Term</th><th>Handling</th><th>Malayalam (ml)</th><th>Hindi (hi)</th></tr>
        </thead>
        <tbody>
          ${terms
            .map(
              (t) => `
              <tr>
                <td><strong>${escapeHtml(t.term)}</strong><br/><span class="muted">${escapeHtml(t.definition)}</span><br><small>${escapeHtml((t.domains || []).join(', ').replaceAll('_',' '))}</small></td>
                <td><label class="badge ${t.preserveExact ? 'good' : ''}"><input type="checkbox" data-gl-exact="${escapeAttr(t.term)}" ${t.preserveExact ? 'checked' : ''} /> ${t.preserveExact ? 'Protected' : 'Translate'}</label></td>
                <td><input type="text" lang="ml" aria-label="${escapeAttr(t.term)} (ml)" data-gl-lang="ml" data-gl-term="${escapeAttr(t.term)}" value="${escapeAttr(t.preferredTranslations?.ml || '')}" /></td>
                <td><input type="text" lang="hi" aria-label="${escapeAttr(t.term)} (hi)" data-gl-lang="hi" data-gl-term="${escapeAttr(t.term)}" value="${escapeAttr(t.preferredTranslations?.hi || '')}" /></td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    `;

    if (!terms.length) glTableWrap.innerHTML = '<p class="notice">No matching terms. Try another domain or search.</p>';
    glTableWrap.querySelectorAll('input[data-gl-lang]').forEach((input) => {
      input.addEventListener('change', (e) => {
        const term = e.target.getAttribute('data-gl-term');
        const lang = e.target.getAttribute('data-gl-lang');
        state.dictionaryStore.upsertGlossaryTerm({
          term,
          preferredTranslations: { [lang]: e.target.value.trim() },
        });
        state.packManager.persistState();
        e.target.value = e.target.value.trim();
        state.notify('dictionary', lang, root);
        statusEl.textContent = `Saved glossary edit for "${term}" (${lang}).`;
      });
    });

    glTableWrap.querySelectorAll('input[data-gl-exact]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const term = e.target.getAttribute('data-gl-exact');
        state.dictionaryStore.upsertGlossaryTerm({
          term,
          preserveExact: e.target.checked,
        });
        state.packManager.persistState();
        state.notify('dictionary');
        statusEl.textContent = `${e.target.checked ? "Protected" : "Enabled translation for"} "${term}".`;
      });
    });

    const exported = state.dictionaryStore.exportState();
    const enGroups = exported.categories?.translations?.en || {};
    const mlGroups = exported.categories?.translations?.ml || {};
    const hiGroups = exported.categories?.translations?.hi || {};

    let catRows = '';
    for (const [group, entries] of Object.entries(enGroups)) {
      for (const [cid, enLabel] of Object.entries(entries || {})) {
        catRows += `
          <tr>
            <td>${escapeHtml(group)}.${escapeHtml(cid)}<br/><span class="muted">${escapeHtml(enLabel)}</span></td>
            <td><input type="text" data-cat-group="${escapeAttr(group)}" data-cat-id="${escapeAttr(cid)}" lang="ml" aria-label="${escapeAttr(enLabel)} (ml)" data-cat-lang="ml" value="${escapeAttr(mlGroups[group]?.[cid] || '')}" /></td>
            <td><input type="text" data-cat-group="${escapeAttr(group)}" data-cat-id="${escapeAttr(cid)}" lang="hi" aria-label="${escapeAttr(enLabel)} (hi)" data-cat-lang="hi" value="${escapeAttr(hiGroups[group]?.[cid] || '')}" /></td>
          </tr>
        `;
      }
    }
    catTableWrap.innerHTML = `<table><thead><tr><th>Canonical ID</th><th>ml</th><th>hi</th></tr></thead><tbody>${catRows}</tbody></table>`;

    catTableWrap.querySelectorAll('input[data-cat-lang]').forEach((input) => {
      input.addEventListener('change', (e) => {
        const group = e.target.getAttribute('data-cat-group');
        const cid = e.target.getAttribute('data-cat-id');
        const lang = e.target.getAttribute('data-cat-lang');
        state.dictionaryStore.setCategoryTranslation(lang, group, cid, e.target.value.trim());
        state.packManager.persistState();
        e.target.value = e.target.value.trim();
        state.notify('labels', lang, root);
        statusEl.textContent = `Saved category "${group}.${cid}" (${lang}).`;
      });
    });

    const ctxEntries = exported.contextExamples?.entries || [];
    ctxTableWrap.innerHTML = `
      <table>
        <thead><tr><th>Term</th><th>Domain</th><th>Sense</th></tr></thead>
        <tbody>
          ${ctxEntries
            .map(
              (c) => `<tr><td>${escapeHtml(c.term)}</td><td>${escapeHtml(c.domain)}</td><td>${escapeHtml(c.sense)}</td></tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  addBtn.addEventListener('click', () => {
    const term = newTermEl.value.trim();
    if (!term) {
      newTermEl.value = '';
      statusEl.textContent = 'Enter a non-empty English term.';
      return newTermEl.reportValidity();
    }
    state.dictionaryStore.upsertGlossaryTerm({
      term,
      definition: newDefEl.value.trim(),
      preferredTranslations: {
        ...(newMlEl.value.trim() ? { ml: newMlEl.value.trim() } : {}),
        ...(newHiEl.value.trim() ? { hi: newHiEl.value.trim() } : {}),
      },
      preserveExact: newExactEl.checked,
      domains: [newDomainEl.value],
    });
    state.packManager.persistState();
    state.notify('dictionary');
    newTermEl.value = '';
    newDefEl.value = '';
    newMlEl.value = '';
    newHiEl.value = '';
    newExactEl.checked = false;
    statusEl.textContent = `Saved term "${term}".`;
    renderTables();
  });

  exportBtn.addEventListener('click', () => {
    downloadJson('locallingo-dictionaries.json', state.dictionaryStore.exportState());
  });

  importInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      importInput.value = '';
      const parsed = JSON.parse(await file.text());
      const current = state.dictionaryStore.exportState();
      if (JSON.stringify(parsed) !== JSON.stringify(current) &&
          !window.confirm('Replace the saved dictionaries and local edits with this file?')) return;
      state.dictionaryStore.importState(parsed);
      state.packManager.persistState();
      const contextChanged = JSON.stringify([parsed.glossary, parsed.contextExamples?.entries]) !==
        JSON.stringify([current.glossary, current.contextExamples.entries]);
      state.notify(contextChanged ? 'dictionary' : 'labels');
      statusEl.textContent = 'Imported dictionaries and persisted locally.';
      renderTables();
    } catch (err) {
      statusEl.textContent = `Dictionary import error: ${err?.message || err}`;
    }
  });

  searchEl.addEventListener('input', renderTables);
  domainEl.addEventListener('change', renderTables);
  state.subscribe(renderTables);
  renderTables();
}
