function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2)} MiB`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

function renderTimeTag(iso) {
  if (!iso) return 'Not yet checked';
  return `<time datetime="${escapeHtml(iso)}" title="${escapeHtml(iso)}">${escapeHtml(formatTimestamp(iso))}</time>`;
}

const PACK_STATUS_LABELS = {
  active: 'Active',
  installed: 'Installed (inactive)',
  not_installed: 'Not installed',
  missing: 'Files missing',
  incomplete: 'Incomplete',
  corrupted: 'Checksum mismatch',
};

function assetByteSize(catalog, assetId) {
  const files = catalog.getAsset(assetId)?.files;
  return files?.length ? files.reduce((sum, f) => sum + (Number(f.size) || 0), 0) : 0;
}

function summarizePackStorage(catalog, pack) {
  const def = catalog.getPack(pack.locale);
  const dictBytes = (def?.dictionaries || []).reduce((sum, d) => sum + (Number(d.size) || 0), 0);
  let requiredSharedBytes = 0;
  let requiredLocaleBytes = dictBytes;
  for (const depId of pack.dependencies || []) {
    const asset = catalog.getAsset(depId);
    const bytes = assetByteSize(catalog, depId);
    if (asset?.shared) requiredSharedBytes += bytes;
    else requiredLocaleBytes += bytes;
  }

  let optionalSharedBytes = 0;
  let optionalLocaleBytes = 0;
  for (const optId of pack.optionalDependencies || []) {
    const asset = catalog.getAsset(optId);
    const bytes = assetByteSize(catalog, optId);
    if (asset?.shared) optionalSharedBytes += bytes;
    else optionalLocaleBytes += bytes;
  }
  return { requiredSharedBytes, requiredLocaleBytes, optionalSharedBytes, optionalLocaleBytes };
}

function describeVerification(p) {
  if (p.verificationState === 'sha256_verified' && p.checksumVerified) {
    const optIds = p.optionalDependencies || [];
    const optStates = optIds.map((id) => p.optionalAssets?.[id]).filter(Boolean);
    const allOptionalSha = optStates.length === optIds.length && optStates.every((s) => s.available && s.checksumVerified);
    if (p.optionalWarnings?.length) {
      return 'Required files SHA-256 verified (optional route warnings present)';
    }
    return allOptionalSha
      ? 'SHA-256 verified (required and optional files intact)'
      : 'SHA-256 verified (required files intact)';
  }
  if (p.verificationState === 'availability_checked') {
    return 'File presence checked only (HEAD) — run Verify SHA-256 to verify file contents';
  }
  if (p.verificationState === 'failed') {
    const label = PACK_STATUS_LABELS[p.status] || p.status.replaceAll('_', ' ');
    return `Verification failed (${label})`;
  }
  return 'Not verified — install or run Verify SHA-256';
}

function formatProgressText(actLabel, p) {
  const phaseLabel = p.phase === 'optional' ? 'optional routes' : 'required files';
  const fileName = p.currentFile ? p.currentFile.split('/').slice(-2).join('/') : '';
  const bytePart = p.totalBytes
    ? ` · ${formatBytes(p.completedBytes)} / ${formatBytes(p.totalBytes)}`
    : '';
  const suffix = fileName ? ` — ${fileName}` : '';
  return `${actLabel} (${phaseLabel}: ${p.completedFiles}/${p.totalFiles} files${bytePart})${suffix}`;
}

export function mountPacksView(root, state) {
  root.innerHTML = `
    <fieldset class="stack" aria-label="Local pack management">
      <div class="card stack">
        <div class="section-heading"><h2>Local model sessions</h2><button id="unload-models">Unload models</button></div>
        <p class="muted" id="packs-model"></p>
        <p class="notice" role="status" aria-live="polite" id="packs-status">Startup checks verify local file presence only. Click Verify SHA-256 on a pack to verify full cryptographic checksums.</p>
      </div>
      <div id="packs-list" class="grid-2"></div>
      <div class="card stack">
        <h2>Import a local manifest</h2>
        <p class="muted">Select a UTF-8 JSON pack manifest describing a locale pack (see <code>public/packs/catalog.json</code> for format). Supported fields: <code>locale</code>, <code>name</code>, <code>version</code>, <code>license</code>, <code>directions</code>, <code>dependencies</code>, <code>optionalDependencies</code>, <code>assets[]</code>, and optional <code>dictionaryData</code>.</p>
        <p class="pack-meta-line">Referenced model and dictionary paths must exist under this app&rsquo;s local static origin so SHA-256 verification can run offline. Shared runtime and IndicTrans2 weights are stored once across packs; removing a pack clears browser registration and releases unused sessions while static files on disk, saved dictionaries, and approved proposals remain intact.</p>
        <div class="actions">
          <input type="file" aria-label="Pack manifest" id="pack-import-file" accept=".json" />
          <button type="button" id="pack-import-btn">Import and verify</button>
        </div>
        <div id="pack-import-feedback" role="status" aria-live="polite" hidden></div>
      </div>
    </fieldset>
    <div class="card stack">
      <h3>Unsupported languages</h3>
      <p class="muted">
        The architecture reserves extension hooks for <strong>Tamil (ta)</strong> and <strong>Swahili (sw)</strong>,
        but these packs are <strong>not implemented or shipped</strong> in this build.
      </p>
      <div id="extensible-locales"></div>
    </div>
  `;

  const statusEl = root.querySelector('#packs-status');
  const listEl = root.querySelector('#packs-list');
  const extEl = root.querySelector('#extensible-locales');
  const importFileEl = root.querySelector('#pack-import-file');
  const importBtn = root.querySelector('#pack-import-btn');
  const importFeedbackEl = root.querySelector('#pack-import-feedback');

  const modelEl = root.querySelector('#packs-model');
  const controls = root.querySelector('fieldset');
  const unload = root.querySelector('#unload-models');

  let busyOp = null; // { locale, act, label, text, percent }
  const cardFeedback = {}; // locale -> { tone, text }

  function setStatus(text, tone = 'notice') {
    statusEl.className = tone;
    statusEl.textContent = text;
  }

  function setImportFeedback(text, tone = 'notice') {
    if (!text) {
      importFeedbackEl.hidden = true;
      importFeedbackEl.textContent = '';
      importFeedbackEl.className = '';
      return;
    }
    importFeedbackEl.hidden = false;
    importFeedbackEl.className = tone;
    importFeedbackEl.textContent = text;
  }

  function syncUnloadButton() {
    const engineState = state.engine.getStatus();
    unload.disabled = controls.disabled || Boolean(engineState.loadingModel) || !engineState.loadedModels?.length;
  }

  state.engine.subscribe(({ modelStatus, loadedModels, loadingModel }) => {
    modelEl.textContent = modelStatus;
    unload.disabled = controls.disabled || Boolean(loadingModel) || !loadedModels.length;
  });

  unload.onclick = async () => {
    controls.disabled = true;
    setStatus('Unloading loaded model sessions…', 'notice');
    try {
      await state.engine.unloadAll();
      setStatus('All loaded models unloaded. Active language packs remain ready.', 'banner-ok');
    } catch (error) {
      setStatus(`Failed to unload models: ${error?.message || error}`, 'banner-error');
    } finally {
      controls.disabled = false;
      syncUnloadButton();
    }
  };

  function assetSize(id) {
    const bytes = assetByteSize(state.catalog, id);
    return bytes ? formatBytes(bytes) : 'Size unavailable';
  }

  function formatAssetState(assetState) {
    if (!assetState) return 'not checked';
    if (assetState.available) {
      return assetState.checksumVerified ? 'SHA-256 verified' : 'file present (HEAD only)';
    }
    return PACK_STATUS_LABELS[assetState.status] || assetState.status;
  }

  function updateProgressDom(locale, text, percent) {
    if (busyOp && busyOp.locale === locale) {
      busyOp.text = text;
      busyOp.percent = percent;
    }
    setStatus(text, 'notice');
    const cardProgText = listEl.querySelector(`[data-pack-progress-text="${locale}"]`);
    const cardProgBar = listEl.querySelector(`[data-pack-progress-bar="${locale}"]`);
    if (cardProgText) cardProgText.textContent = text;
    if (cardProgBar) {
      if (typeof percent === 'number') cardProgBar.value = percent;
      else cardProgBar.removeAttribute('value');
    }
  }

  function renderPacks() {
    const packs = state.packManager.listPacks();

    listEl.innerHTML = packs
      .map((p) => {
        const isCardBusy = busyOp?.locale === p.locale;
        const badgeCls =
          p.status === 'active'
            ? 'good'
            : p.status === 'corrupted' || p.status === 'incomplete' || p.status === 'missing'
            ? 'critical'
            : 'attention';
        const statusLabel = PACK_STATUS_LABELS[p.status] || p.status.replaceAll('_', ' ');
        const storage = summarizePackStorage(state.catalog, p);
        const verificationLabel = describeVerification(p);
        const fb = cardFeedback[p.locale];

        const optDepsHtml = (p.optionalDependencies || [])
          .map((d) => {
            const asset = state.catalog.getAsset(d);
            const aState = state.packManager.getAssetStatus?.(d) || p.optionalAssets?.[d];
            const scope = asset?.shared ? 'shared ml↔hi' : 'locale-specific';
            return `<li><code>${escapeHtml(d)}</code> · ${assetSize(d)} (${scope}) · ${escapeHtml(formatAssetState(aState))}</li>`;
          })
          .join('');

        const reqDepsHtml = (p.dependencies || [])
          .map((d) => {
            const asset = state.catalog.getAsset(d);
            const aState = state.packManager.getAssetStatus?.(d);
            const activeLocales = packs.filter((pk) => pk.active && (pk.dependencies || []).includes(d)).map((pk) => pk.locale);
            const sharedNote = asset?.shared
              ? activeLocales.length
                ? `shared — active in ${activeLocales.join(', ')}`
                : 'shared — currently inactive'
              : 'locale-specific';
            const stateSuffix = aState ? ` · ${formatAssetState(aState)}` : '';
            return `<li><code>${escapeHtml(d)}</code> · ${assetSize(d)} (${escapeHtml(sharedNote)})${escapeHtml(stateSuffix)}</li>`;
          })
          .join('');

        const validateBtnLabel = isCardBusy && busyOp.act === 'validate' ? 'Verifying SHA-256…' : 'Verify SHA-256';
        const installBtnLabel = isCardBusy && busyOp.act === 'install' ? 'Installing…' : 'Install';
        const activateBtnLabel = isCardBusy && busyOp.act === 'activate' ? 'Activating…' : 'Activate';

        return `
          <section class="card stack" aria-busy="${isCardBusy ? 'true' : 'false'}">
            <div class="section-heading">
              <h2>${escapeHtml(p.name)}</h2>
              <span class="badge ${badgeCls}">${escapeHtml(statusLabel)}</span>
            </div>
            <p class="muted">v${escapeHtml(p.version)} · ${escapeHtml(p.license)}<br>${escapeHtml(p.directions.join(' · '))}</p>
            <div class="notice stack">
              <div>
                <strong>${formatBytes(p.totalSizeBytes)}</strong> required total
                <span class="muted">(${formatBytes(storage.requiredSharedBytes)} shared across ml/hi + ${formatBytes(storage.requiredLocaleBytes)} pack files)</span>
              </div>
              <div>
                <strong>${formatBytes(storage.optionalLocaleBytes + storage.optionalSharedBytes)}</strong> optional routes
                <span class="muted">(${formatBytes(storage.optionalLocaleBytes)} locale-specific + ${formatBytes(storage.optionalSharedBytes)} shared ml↔hi)</span>
              </div>
              <div><strong>Verification:</strong> ${escapeHtml(verificationLabel)}</div>
              <div class="pack-meta-line">
                Last checked: ${renderTimeTag(p.lastCheckedAt)}${
                  p.lastSha256VerifiedAt && p.lastSha256VerifiedAt !== p.lastCheckedAt
                    ? ` · SHA-256 verified: ${renderTimeTag(p.lastSha256VerifiedAt)}`
                    : ''
                }
              </div>
            </div>
            <details><summary>Required dependencies (${(p.dependencies || []).length})</summary>
              <ul class="pack-meta-list">${reqDepsHtml}</ul>
            </details>
            ${
              optDepsHtml
                ? `<details><summary>Optional engines and regional routes (${(p.optionalDependencies || []).length})</summary><ul class="pack-meta-list">${optDepsHtml}</ul></details>`
                : ''
            }
            ${
              p.warnings?.length
                ? `<div class="banner-error">${p.warnings.map(escapeHtml).join('<br/>')}</div>`
                : ''
            }
            ${
              p.optionalWarnings?.length
                ? `<div class="banner-warn">${p.optionalWarnings.map(escapeHtml).join('<br/>')}</div>`
                : ''
            }
            ${
              isCardBusy
                ? `<div class="pack-progress" role="status" aria-live="polite">
                    <span data-pack-progress-text="${escapeHtml(p.locale)}">${escapeHtml(busyOp.text)}</span>
                    <progress data-pack-progress-bar="${escapeHtml(p.locale)}" max="100"${typeof busyOp.percent === 'number' ? ` value="${busyOp.percent}"` : ''}></progress>
                  </div>`
                : fb
                ? `<div class="${escapeHtml(fb.tone)}" role="status" aria-live="polite">${escapeHtml(fb.text)}</div>`
                : ''
            }
            <div class="row">
              <button type="button" class="primary" data-pack-act="validate" data-locale="${escapeHtml(p.locale)}">${escapeHtml(validateBtnLabel)}</button>
              <button type="button" data-pack-act="install" ${p.installed ? 'hidden' : ''} data-locale="${escapeHtml(p.locale)}">${escapeHtml(installBtnLabel)}</button>
              <button type="button" data-pack-act="activate" data-locale="${escapeHtml(p.locale)}" ${!p.installed || p.active ? 'hidden' : ''}>${escapeHtml(activateBtnLabel)}</button>
              <button type="button" data-pack-act="deactivate" data-locale="${escapeHtml(p.locale)}" ${!p.active ? 'hidden' : ''}>Deactivate</button>
              <button type="button" class="danger" data-pack-act="remove" data-locale="${escapeHtml(p.locale)}" ${!p.installed ? 'hidden' : ''}>Remove</button>
            </div>
          </section>
        `;
      })
      .join('');

    const ext = state.catalog.getExtensibleLocales();
    extEl.innerHTML = ext
      .map((loc) => `<span class="badge" style="margin-right:6px;">${escapeHtml(loc)}: unsupported / not installed</span>`)
      .join('');

    listEl.querySelectorAll('button[data-pack-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.getAttribute('data-pack-act');
        const locale = btn.getAttribute('data-locale');
        if (act === 'remove' && !window.confirm('Remove this pack from LocalLingo? Hosted files and saved work will remain.')) return;

        const actionLabel =
          act === 'validate'
            ? `Verifying SHA-256 for "${locale}"`
            : act === 'install'
            ? `Installing "${locale}" pack`
            : act === 'activate'
            ? `Verifying and activating "${locale}" pack`
            : act === 'deactivate'
            ? `Deactivating "${locale}" pack`
            : `Removing "${locale}" pack`;

        busyOp = {
          locale,
          act,
          label: actionLabel,
          text: `${actionLabel} — controls paused until completion…`,
          percent: null,
        };
        delete cardFeedback[locale];
        controls.disabled = true;
        renderPacks();
        syncUnloadButton();
        setStatus(busyOp.text, 'notice');

        const makeProgressHandler = (label) => (prog) => {
          const pct = prog.totalBytes
            ? Math.min(100, Math.round((prog.completedBytes / prog.totalBytes) * 100))
            : prog.totalFiles
            ? Math.min(100, Math.round((prog.completedFiles / prog.totalFiles) * 100))
            : 0;
          updateProgressDom(locale, formatProgressText(label, prog), pct);
        };

        try {
          if (act === 'validate') {
            const res = await state.packManager.validatePack(locale, {
              onProgress: makeProgressHandler(`Verifying SHA-256 ("${locale}")`),
            });
            const timeNow = formatTimestamp(new Date().toISOString());
            if (res.valid && !res.optionalWarnings?.length) {
              const msg = `SHA-256 verification passed for "${locale}": all required and optional checksums intact (${timeNow}).`;
              cardFeedback[locale] = { tone: 'banner-ok', text: msg };
              setStatus(msg, 'banner-ok');
            } else if (res.valid) {
              const msg = `Required SHA-256 checksums passed for "${locale}", with optional route warnings: ${res.optionalWarnings.join('; ')}`;
              cardFeedback[locale] = { tone: 'banner-warn', text: msg };
              setStatus(msg, 'banner-warn');
            } else {
              const msg = `Verification failed for "${locale}" (${res.status}): ${res.warnings.join('; ')}`;
              cardFeedback[locale] = { tone: 'banner-error', text: msg };
              setStatus(msg, 'banner-error');
            }
          } else if (act === 'install') {
            const res = await state.packManager.installPack(locale, {
              onProgress: makeProgressHandler(`Installing & verifying "${locale}"`),
            });
            if (res.installed) {
              const msg = `Installed and activated "${locale}" pack (${res.validation.optionalWarnings?.length ? 'optional route warnings present' : 'all SHA-256 checksums verified'}).`;
              cardFeedback[locale] = {
                tone: res.validation.optionalWarnings?.length ? 'banner-warn' : 'banner-ok',
                text: msg,
              };
              setStatus(msg, cardFeedback[locale].tone);
            } else {
              const msg = `Install failed (${res.validation.status}): ${res.validation.warnings.join('; ')}`;
              cardFeedback[locale] = { tone: 'banner-error', text: msg };
              setStatus(msg, 'banner-error');
            }
          } else if (act === 'activate') {
            await state.packManager.activatePack(locale, {
              revalidate: true,
              onProgress: makeProgressHandler(`Verifying before activation ("${locale}")`),
            });
            const msg = `Verified and activated "${locale}" pack.`;
            cardFeedback[locale] = { tone: 'banner-ok', text: msg };
            setStatus(msg, 'banner-ok');
          } else if (act === 'deactivate') {
            state.packManager.deactivatePack(locale);
            const msg = `Deactivated "${locale}" pack. Installed files and dictionaries remain saved.`;
            cardFeedback[locale] = { tone: 'notice', text: msg };
            setStatus(msg, 'notice');
          } else if (act === 'remove') {
            const res = state.packManager.removePack(locale);
            const kept = res.retainedSharedDependencies.length
              ? `Shared assets retained for other active pack: ${res.retainedSharedDependencies.join(', ')}.`
              : 'No other active packs use its shared dependencies.';
            const msg = `Removed "${locale}" pack registration. ${kept} Hosted files and saved dictionaries preserved.`;
            cardFeedback[locale] = { tone: 'notice', text: msg };
            setStatus(msg, 'notice');
          }
          await state.engine.unloadUnavailable();
          state.notify();
        } catch (err) {
          const msg = `${actionLabel} error: ${err?.message || err}`;
          cardFeedback[locale] = { tone: 'banner-error', text: msg };
          setStatus(msg, 'banner-error');
        } finally {
          busyOp = null;
          controls.disabled = false;
          renderPacks();
          syncUnloadButton();
        }
      });
    });
  }

  importBtn.addEventListener('click', async () => {
    const file = importFileEl.files?.[0];
    if (!file) {
      const msg = 'Select a local pack manifest (.json) file before clicking Import and verify.';
      setStatus(msg, 'banner-warn');
      setImportFeedback(msg, 'banner-warn');
      return;
    }
    controls.disabled = true;
    syncUnloadButton();
    setImportFeedback(`Reading "${file.name}"…`, 'notice');
    try {
      const json = JSON.parse(await file.text());
      const loc = String(json.locale || 'unknown');
      busyOp = {
        locale: loc,
        act: 'install',
        label: `Importing "${loc}"`,
        text: `Importing and verifying local manifest "${file.name}" (${loc})…`,
        percent: null,
      };
      renderPacks();
      setStatus(busyOp.text, 'notice');
      setImportFeedback(busyOp.text, 'notice');

      const before = JSON.stringify(state.dictionaryStore.exportState().glossary);
      const res = await state.packManager.importPack(json, {
        activate: true,
        verifyChecksums: true,
        onProgress: (prog) => {
          const pct = prog.totalBytes
            ? Math.min(100, Math.round((prog.completedBytes / prog.totalBytes) * 100))
            : prog.totalFiles
            ? Math.min(100, Math.round((prog.completedFiles / prog.totalFiles) * 100))
            : 0;
          const msg = formatProgressText(`Importing "${loc}"`, prog);
          updateProgressDom(loc, msg, pct);
          setImportFeedback(msg, 'notice');
        },
      });
      if (res.imported) {
        await state.engine.unloadUnavailable();
        const changed = before !== JSON.stringify(state.dictionaryStore.exportState().glossary);
        state.notify(changed ? 'dictionary' : undefined);
        const msg = `Imported, verified, and activated "${res.locale}" pack from "${file.name}".`;
        cardFeedback[res.locale] = { tone: 'banner-ok', text: msg };
        setStatus(msg, 'banner-ok');
        setImportFeedback(msg, 'banner-ok');
      } else {
        const msg = `Import failed for "${res.locale}" (${res.validation.status}): ${res.validation.warnings.join('; ')}`;
        cardFeedback[res.locale] = { tone: 'banner-error', text: msg };
        setStatus(msg, 'banner-error');
        setImportFeedback(msg, 'banner-error');
      }
    } catch (err) {
      const msg = `Manifest import error: ${err?.message || err}`;
      setStatus(msg, 'banner-error');
      setImportFeedback(msg, 'banner-error');
    } finally {
      busyOp = null;
      controls.disabled = false;
      renderPacks();
      syncUnloadButton();
    }
  });

  renderPacks();
  syncUnloadButton();
}
