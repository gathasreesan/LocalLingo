import { createPackCatalog } from './catalog.js';
import { validateGlossaryEntry } from '../localization/dictionaries.js';

function toHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export async function sha256Hex(arrayBuffer) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('WebCrypto subtle.digest is required for SHA-256 pack verification.');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', arrayBuffer);
  return toHex(digest);
}

function defaultFetchAssetLoader(fetchImpl = globalThis.fetch) {
  return async (assetPath) => {
    const res = await fetchImpl(assetPath);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${assetPath}`);
    }
    const contentType = res.headers?.get?.('content-type') || '';
    if (contentType.includes('text/html') && !assetPath.endsWith('.html')) {
      throw new Error(`Unexpected HTML fallback for ${assetPath}`);
    }
    return res.arrayBuffer();
  };
}

function defaultHeadLoader(fetchImpl = globalThis.fetch) {
  return async (assetPath) => {
    const head = await fetchImpl(assetPath, { method: 'HEAD' });
    if (!head.ok) {
      throw new Error(`HTTP ${head.status}`);
    }
    const lenHeader = head.headers?.get?.('content-length');
    return {
      size: lenHeader ? Number(lenHeader) : null,
    };
  };
}

/**
 * Manages offline language-pack discovery, SHA-256/size validation,
 * installation, activation, dependency-safe removal, and reload persistence.
 */
export function createPackManager({
  catalog,
  assetLoader = null,
  headLoader = null,
  storage = null,
  storageKey = 'locallingo.packs.v1',
  dictionaryStore = null,
  dictionaryStorageKey = 'locallingo.dictionaries.v1',
} = {}) {
  if (!catalog) {
    throw new Error('PackManager requires a PackCatalog instance.');
  }

  const readAsset = assetLoader || defaultFetchAssetLoader();
  const readHead = headLoader || (!assetLoader && typeof globalThis.fetch === 'function' ? defaultHeadLoader() : null);
  const packStates = new Map();
  const assetStates = new Map();
  const assetRefCounts = new Map();

  function ensurePackState(locale) {
    if (!packStates.has(locale)) {
      const def = catalog.getPack(locale);
      packStates.set(locale, {
        locale,
        version: def?.version || '0.0.0',
        installed: false,
        active: false,
        integrityValid: false,
        checksumVerified: false,
        verificationState: 'unverified',
        status: 'not_installed',
        lastCheckedAt: null,
        lastValidatedAt: null,
        lastSha256VerifiedAt: null,
        installedAt: null,
        warnings: [],
        optionalWarnings: [],
        optionalAssets: {},
      });
    }
    return packStates.get(locale);
  }

  function recomputeAssetRefs() {
    assetRefCounts.clear();
    for (const [locale, state] of packStates.entries()) {
      if (!state.installed) continue;
      const def = catalog.getPack(locale);
      for (const depId of def?.dependencies || []) {
        assetRefCounts.set(depId, (assetRefCounts.get(depId) || 0) + 1);
      }
    }
  }

  function persistState() {
    if (!storage) return;
    const payload = {
      schemaVersion: 2,
      packs: Object.fromEntries(packStates.entries()),
      assets: Object.fromEntries(assetStates.entries()),
    };
    storage.setItem(storageKey, JSON.stringify(payload));
    if (dictionaryStore) {
      storage.setItem(dictionaryStorageKey, JSON.stringify(dictionaryStore.exportState()));
    }
  }

  function restorePersistedState() {
    if (!storage) return { restoredPacks: 0, restoredDictionaries: false };
    let restoredPacks = 0;
    let restoredDictionaries = false;

    try {
      const rawPacks = storage.getItem(storageKey);
      if (rawPacks) {
        const parsed = JSON.parse(rawPacks);
        for (const [locale, state] of Object.entries(parsed?.packs || {})) {
          if (catalog.getPack(locale)) {
            packStates.set(locale, {
              checksumVerified: false,
              verificationState: state?.integrityValid ? 'availability_checked' : 'unverified',
              optionalWarnings: [],
              optionalAssets: {},
              ...state,
            });
            restoredPacks += 1;
          }
        }
        for (const [assetId, aState] of Object.entries(parsed?.assets || {})) {
          if (catalog.getAsset(assetId)) {
            assetStates.set(assetId, { ...aState });
          }
        }
        recomputeAssetRefs();
      }
    } catch {
      // Ignore corrupt persisted pack state cleanly
    }

    if (dictionaryStore) {
      try {
        const rawDict = storage.getItem(dictionaryStorageKey);
        if (rawDict) {
          const parsedDict = JSON.parse(rawDict);
          dictionaryStore.importState(parsedDict);
          restoredDictionaries = true;
        }
      } catch {
        // Ignore corrupt persisted dictionaries cleanly
      }
    }

    return { restoredPacks, restoredDictionaries };
  }

  async function validateFileList(
    files,
    { locale = null, verifyChecksums = true, quickCheck = false, onProgress = null, phase = 'required' } = {}
  ) {
    const missingFiles = [];
    const sizeMismatches = [];
    const hashMismatches = [];
    const warnings = [];
    const loadedPayloads = new Map();
    let usedHeadCheck = false;
    const totalFiles = files.length;
    const totalBytes = files.reduce((sum, f) => sum + (Number(f?.size) || 0), 0);
    let completedFiles = 0;
    let completedBytes = 0;
    const reportProgress = (currentFile = null) => {
      if (typeof onProgress !== 'function') return;
      onProgress({
        locale,
        phase,
        completedFiles,
        totalFiles,
        completedBytes,
        totalBytes,
        currentFile: currentFile?.path || currentFile?.missingAssetId || null,
        mode: quickCheck && !verifyChecksums ? 'availability' : verifyChecksums ? 'sha256' : 'size',
      });
    };

    for (const file of files) {
      reportProgress(file);
      if (!file.path) {
        missingFiles.push(file.missingAssetId || 'unknown-asset');
        warnings.push(`Missing catalog asset definition "${file.missingAssetId}".`);
        completedFiles += 1;
        reportProgress(file);
        continue;
      }

      if (quickCheck && file.owner !== `pack:${locale}` && readHead) {
        usedHeadCheck = true;
        try {
          const head = await readHead(file.path);
          if (head?.size !== null && head?.size !== undefined && typeof file.size === 'number' && head.size !== file.size) {
            sizeMismatches.push({ path: file.path, expected: file.size, actual: head.size });
            warnings.push(`Size mismatch for "${file.path}": expected ${file.size} B, got ${head.size} B.`);
          }
          completedFiles += 1;
          completedBytes += Number(file.size) || 0;
          reportProgress(file);
          continue;
        } catch (err) {
          missingFiles.push(file.path);
          warnings.push(`Missing asset "${file.path}": ${err?.message || err}`);
          completedFiles += 1;
          completedBytes += Number(file.size) || 0;
          reportProgress(file);
          continue;
        }
      }

      let buffer;
      try {
        buffer = await readAsset(file.path);
      } catch (err) {
        missingFiles.push(file.path);
        warnings.push(`Missing asset "${file.path}": ${err?.message || err}`);
        completedFiles += 1;
        completedBytes += Number(file.size) || 0;
        reportProgress(file);
        continue;
      }

      if (typeof file.size === 'number' && buffer.byteLength !== file.size) {
        sizeMismatches.push({
          path: file.path,
          expected: file.size,
          actual: buffer.byteLength,
        });
        warnings.push(`Size mismatch for "${file.path}": expected ${file.size} B, got ${buffer.byteLength} B.`);
      }

      if (verifyChecksums && file.sha256) {
        const actualHash = await sha256Hex(buffer);
        if (actualHash !== file.sha256.toLowerCase()) {
          hashMismatches.push({
            path: file.path,
            expected: file.sha256.toLowerCase(),
            actual: actualHash,
          });
          warnings.push(`SHA-256 mismatch for "${file.path}".`);
        }
      }

      if (locale && file.owner === `pack:${locale}`) {
        loadedPayloads.set(file.role || file.path, buffer);
      }
      completedFiles += 1;
      completedBytes += Number(file.size) || buffer.byteLength || 0;
      reportProgress(file);
    }

    let status = 'valid';
    if (missingFiles.length === files.length && files.length > 0) {
      status = 'missing';
    } else if (missingFiles.length > 0) {
      status = 'incomplete';
    } else if (sizeMismatches.length > 0 || hashMismatches.length > 0) {
      status = 'corrupted';
    }

    const valid = status === 'valid';
    const checksumVerified = valid && Boolean(verifyChecksums) && !usedHeadCheck;
    const verificationState = !valid
      ? 'failed'
      : checksumVerified
      ? 'sha256_verified'
      : usedHeadCheck
      ? 'availability_checked'
      : 'unverified';

    return {
      valid,
      status,
      checksumVerified,
      verificationState,
      usedHeadCheck,
      missingFiles,
      sizeMismatches,
      hashMismatches,
      warnings,
      loadedPayloads,
    };
  }

  async function validatePack(locale, { verifyChecksums = true, quickCheck = false, onProgress = null } = {}) {
    const def = catalog.getPack(locale);
    if (!def) {
      return {
        locale,
        valid: false,
        status: 'missing',
        checksumVerified: false,
        verificationState: 'failed',
        missingFiles: [],
        sizeMismatches: [],
        hashMismatches: [],
        warnings: [`Language pack "${locale}" is not defined in catalog.`],
        optionalWarnings: [],
        optionalAssets: {},
      };
    }

    const files = catalog.getPackFiles(locale);
    const reqRes = await validateFileList(files, { locale, verifyChecksums, quickCheck, onProgress, phase: 'required' });
    const nowIso = new Date().toISOString();

    // Record per-asset verification state for required dependencies
    for (const depId of def.dependencies || []) {
      const assetFiles = catalog.getAssetFiles(depId);
      const assetPaths = new Set(assetFiles.map((f) => f.path).filter(Boolean));
      const missingForAsset = reqRes.missingFiles.filter((p) => p === depId || assetPaths.has(p));
      const sizeForAsset = reqRes.sizeMismatches.filter((m) => assetPaths.has(m.path));
      const hashForAsset = reqRes.hashMismatches.filter((m) => assetPaths.has(m.path));
      let aStatus = 'valid';
      if (missingForAsset.length === assetFiles.length && assetFiles.length > 0) aStatus = 'missing';
      else if (missingForAsset.length > 0) aStatus = 'incomplete';
      else if (sizeForAsset.length > 0 || hashForAsset.length > 0) aStatus = 'corrupted';

      assetStates.set(depId, {
        id: depId,
        available: aStatus === 'valid',
        checksumVerified: aStatus === 'valid' && reqRes.checksumVerified,
        verificationState: aStatus === 'valid' ? reqRes.verificationState : 'failed',
        status: aStatus,
        missingFiles: missingForAsset,
        lastCheckedAt: nowIso,
      });
    }

    // Check optional assets (optional engines / regional routes) without failing the pack itself
    const optionalAssets = {};
    const optionalWarnings = [];
    for (const optId of def.optionalDependencies || []) {
      const optFiles = catalog.getAssetFiles(optId);
      const optRes = await validateFileList(optFiles, {
        locale,
        verifyChecksums,
        quickCheck,
        onProgress: onProgress ? (p) => onProgress({ ...p, assetId: optId }) : null,
        phase: 'optional',
      });
      const optState = {
        id: optId,
        available: optRes.valid,
        checksumVerified: optRes.checksumVerified,
        verificationState: optRes.verificationState,
        status: optRes.status,
        missingFiles: optRes.missingFiles,
        warnings: optRes.warnings,
        lastCheckedAt: nowIso,
      };
      assetStates.set(optId, optState);
      optionalAssets[optId] = optState;
      if (!optRes.valid) {
        optionalWarnings.push(`Optional asset "${optId}" (${optRes.status}): ${optRes.warnings.join(' ')}`);
      }
    }

    const current = ensurePackState(locale);
    current.integrityValid = reqRes.valid;
    current.checksumVerified = reqRes.checksumVerified;
    current.verificationState = reqRes.verificationState;
    current.lastCheckedAt = nowIso;
    current.lastValidatedAt = nowIso;
    if (reqRes.checksumVerified) {
      current.lastSha256VerifiedAt = nowIso;
    }
    current.warnings = [...reqRes.warnings];
    current.optionalWarnings = optionalWarnings;
    current.optionalAssets = optionalAssets;
    if (!reqRes.valid && current.installed) {
      current.status = reqRes.status;
      current.active = false;
    } else if (reqRes.valid && current.installed) {
      current.status = current.active ? 'active' : 'installed';
    }
    persistState();

    return {
      locale,
      valid: reqRes.valid,
      status: reqRes.status,
      checksumVerified: reqRes.checksumVerified,
      verificationState: reqRes.verificationState,
      missingFiles: reqRes.missingFiles,
      sizeMismatches: reqRes.sizeMismatches,
      hashMismatches: reqRes.hashMismatches,
      warnings: reqRes.warnings,
      optionalWarnings,
      optionalAssets,
      loadedPayloads: reqRes.loadedPayloads,
    };
  }

  function mergeGlossary(locale, terms) {
    const existing = new Map(dictionaryStore.getGlossaryTerms().map(t => [t.term.toLowerCase(), t]));
    for (const term of terms) {
      validateGlossaryEntry(term);
      const key = term.term.toLowerCase();
      const local = existing.get(key);
      const value = term.preferredTranslations?.[locale];
      if (local && (!value?.trim() || local.preferredTranslations?.[locale]?.trim())) continue;
      // A pack may fill its own missing label, never reset protection or other locales.
      const saved = dictionaryStore.upsertGlossaryTerm({
        ...(local ? { term: local.term } : term),
        preferredTranslations: value ? { [locale]: value } : {},
      });
      existing.set(key, saved);
    }
  }

  function mergePackDictionaries(locale, loadedPayloads) {
    if (!dictionaryStore || !loadedPayloads) return;
    const decoder = new TextDecoder();

    const catBuf = loadedPayloads.get('categories');
    if (catBuf) {
      try {
        const catJson = JSON.parse(decoder.decode(catBuf));
        for (const [group, entries] of Object.entries(catJson?.translations || {})) {
          for (const [cid, val] of Object.entries(entries || {})) {
            const existing = dictionaryStore.resolveCategory(group, cid, locale);
            if (existing.missing && typeof val === 'string' && val.trim()) {
              dictionaryStore.setCategoryTranslation(locale, group, cid, val);
            }
          }
        }
      } catch {
        // Ignore malformed pack categories
      }
    }

    const glossaryBuf = loadedPayloads.get('glossary');
    if (glossaryBuf) {
      try {
        const glossaryJson = JSON.parse(decoder.decode(glossaryBuf));
        mergeGlossary(locale, glossaryJson.terms || []);
      } catch {
        // Ignore malformed pack glossary
      }
    }
  }

  async function installPack(locale, { activate = true, verifyChecksums = true, quickCheck = false, onProgress = null } = {}) {
    const def = catalog.getPack(locale);
    if (!def) {
      throw new Error(`Cannot install unknown language pack "${locale}".`);
    }

    const validation = await validatePack(locale, { verifyChecksums, quickCheck, onProgress });
    return finishInstallation(def, validation, activate);
  }

  function finishInstallation(def, validation, activate) {
    const { locale } = def;
    const state = ensurePackState(locale);

    if (!validation.valid) {
      state.installed = false;
      state.active = false;
      state.integrityValid = false;
      state.checksumVerified = false;
      state.verificationState = 'failed';
      state.status = validation.status;
      state.warnings = [...validation.warnings];
      recomputeAssetRefs();
      persistState();
      return {
        installed: false,
        active: false,
        validation,
      };
    }

    mergePackDictionaries(locale, validation.loadedPayloads);

    state.version = def.version;
    state.installed = true;
    state.active = Boolean(activate);
    state.integrityValid = true;
    state.checksumVerified = Boolean(validation.checksumVerified);
    state.verificationState = validation.verificationState;
    state.status = activate ? 'active' : 'installed';
    state.installedAt = state.installedAt || new Date().toISOString();
    state.warnings = [];

    recomputeAssetRefs();
    persistState();

    return {
      installed: true,
      active: state.active,
      validation,
      retainedAssets: Array.from(assetRefCounts.keys()),
    };
  }

  async function activatePack(locale, { revalidate = false, onProgress = null } = {}) {
    const state = ensurePackState(locale);
    if (!state.installed) {
      throw new Error(`Language pack "${locale}" is not installed.`);
    }
    if (revalidate) {
      const check = await validatePack(locale, { onProgress });
      if (!check.valid) {
        throw new Error(`Language pack "${locale}" failed validation (${check.status}).`);
      }
    }
    if (!state.integrityValid) {
      throw new Error(`Language pack "${locale}" cannot be activated due to integrity failure (${state.status}).`);
    }
    state.active = true;
    state.status = 'active';
    persistState();
    return getPackStatus(locale);
  }

  function deactivatePack(locale) {
    const state = ensurePackState(locale);
    if (!state.installed) return getPackStatus(locale);
    state.active = false;
    state.status = 'installed';
    persistState();
    return getPackStatus(locale);
  }

  function removePack(locale) {
    const def = catalog.getPack(locale);
    const state = ensurePackState(locale);
    const depsBefore = new Set(def?.dependencies || []);

    state.installed = false;
    state.active = false;
    state.integrityValid = false;
    state.checksumVerified = false;
    state.verificationState = 'unverified';
    state.status = 'not_installed';
    state.warnings = [];

    recomputeAssetRefs();
    persistState();

    const retainedSharedDependencies = [];
    const releasedDependencies = [];
    for (const depId of depsBefore) {
      const asset = catalog.getAsset(depId);
      if ((assetRefCounts.get(depId) || 0) > 0) {
        retainedSharedDependencies.push(depId);
      } else {
        releasedDependencies.push({ id: depId, shared: Boolean(asset?.shared) });
      }
    }

    return {
      locale,
      removed: true,
      storageSemantics: 'state_only_static_assets_retained',
      retainedSharedDependencies,
      releasedDependencies,
      preservedDictionaries: Boolean(dictionaryStore),
      preservedProposals: true,
    };
  }

  async function importPack(
    manifestJson,
    { activate = true, verifyChecksums = true, quickCheck = false, onProgress = null } = {}
  ) {
    if (!manifestJson || typeof manifestJson !== 'object' || !manifestJson.locale) {
      throw new Error('Invalid local pack manifest: requires a "locale" field.');
    }
    const packDef = {
      locale: String(manifestJson.locale),
      name: manifestJson.name || `${manifestJson.locale} <-> English (en)`,
      baseLocale: manifestJson.baseLocale || 'en',
      version: manifestJson.version || '1.0.0',
      license: manifestJson.license || 'MIT',
      directions: Array.isArray(manifestJson.directions)
        ? manifestJson.directions
        : [`en-${manifestJson.locale}`, `${manifestJson.locale}-en`],
      dependencies: Array.isArray(manifestJson.dependencies) ? manifestJson.dependencies : [],
      optionalDependencies: Array.isArray(manifestJson.optionalDependencies)
        ? manifestJson.optionalDependencies
        : [],
      dictionaries: Array.isArray(manifestJson.dictionaries) ? manifestJson.dictionaries : [],
    };
    const assetDefs = Array.isArray(manifestJson.assets) ? manifestJson.assets : [];
    const { locale, dependencies, optionalDependencies, directions } = packDef;
    const original = catalog.getPack(locale);
    if (!original || !dependencies.length || !manifestJson.version || !manifestJson.license ||
        original.dependencies.some(id => !dependencies.includes(id)) ||
        directions.length !== 2 || !['en-' + locale, locale + '-en'].every(d => directions.includes(d))) {
      throw new Error('Invalid pack manifest. Check locale, version, license, directions and required dependencies.');
    }
    // Check the candidate in isolation. Failed imports must leave both shared assets and local edits intact.
    const candidate = createPackCatalog(catalog.exportCatalog());
    for (const asset of assetDefs) {
      if (!asset?.id || ![...dependencies, ...optionalDependencies].includes(asset.id) || !asset.files?.length) {
        throw new Error('Invalid pack asset.');
      }
      const pinned = catalog.getAsset(asset.id);
      if (pinned && JSON.stringify(asset.files) !== JSON.stringify(pinned.files)) {
        throw new Error('Asset files conflict with the installed catalog: ' + asset.id);
      }
    }
    candidate.registerPackDefinition(packDef, assetDefs);
    for (const file of candidate.getPackFiles(locale, { includeOptional: true })) {
      if (!/^\/(?!\/)/.test(file.path) || /[\\\s]/.test(file.path) ||
          !Number.isSafeInteger(file.size) || file.size <= 0 || !/^[a-f0-9]{64}$/i.test(file.sha256)) {
        throw new Error('Expected local path, byte size and SHA-256 for ' + (file.path || file.missingAssetId));
      }
    }
    const data = manifestJson.dictionaryData;
    if (data && (typeof data !== 'object' || Array.isArray(data) ||
        (data.glossary !== undefined && !Array.isArray(data.glossary)))) {
      throw new Error('Invalid manifest dictionary data.');
    }
    for (const term of data?.glossary ?? []) validateGlossaryEntry(term);
    if (data?.categories && dictionaryStore) {
      const labels = dictionaryStore.exportState().categories.translations.en;
      for (const [group, entries] of Object.entries(data.categories)) {
        for (const [id, value] of Object.entries(entries)) {
          if (!Object.hasOwn(labels, group) || !Object.hasOwn(labels[group], id) || typeof value !== 'string') {
            throw new Error('Invalid pack category ' + group + '.' + id);
          }
        }
      }
    }
    const staged = createPackManager({ catalog: candidate, assetLoader: readAsset, headLoader: readHead });
    const validation = await staged.validatePack(locale, { verifyChecksums, quickCheck, onProgress });
    if (!validation.valid) return { imported: false, installed: false, locale, validation };

    catalog.registerPackDefinition(packDef, assetDefs);
    for (const id of [...dependencies, ...optionalDependencies]) assetStates.set(id, staged.getAssetStatus(id));
    const state = ensurePackState(locale);
    const checked = staged.getPackStatus(locale);
    for (const key of ['lastCheckedAt', 'lastValidatedAt', 'lastSha256VerifiedAt', 'optionalWarnings', 'optionalAssets']) {
      state[key] = checked[key];
    }

    if (dictionaryStore && manifestJson.dictionaryData) {
      const { categories, glossary } = manifestJson.dictionaryData;
      if (categories && typeof categories === 'object') {
        for (const [group, entries] of Object.entries(categories)) {
          for (const [cid, val] of Object.entries(entries || {})) {
            const existing = dictionaryStore.resolveCategory(group, cid, packDef.locale);
            if (existing.missing && typeof val === 'string' && val.trim()) {
              dictionaryStore.setCategoryTranslation(packDef.locale, group, cid, val);
            }
          }
        }
      }
      if (Array.isArray(glossary)) {
        mergeGlossary(locale, glossary);
      }
    }

    const res = finishInstallation(packDef, validation, activate);
    return {
      imported: res.installed,
      locale: packDef.locale,
      ...res,
    };
  }

  function getPackStatus(locale) {
    const def = catalog.getPack(locale);
    const state = ensurePackState(locale);
    return {
      ...state,
      name: def?.name || locale,
      baseLocale: def?.baseLocale || 'en',
      directions: def?.directions || [],
      dependencies: def?.dependencies || [],
      optionalDependencies: def?.optionalDependencies || [],
      license: def?.license || 'unknown',
      totalSizeBytes: catalog.getPackTotalSize(locale),
    };
  }

  function getAssetStatus(assetId) {
    return assetStates.get(assetId) ? { ...assetStates.get(assetId) } : null;
  }

  function listPacks() {
    return catalog.listImplementedLocales().map((loc) => getPackStatus(loc));
  }

  function checkPackStateReady(locale, direction) {
    const state = ensurePackState(locale);
    if (!state.installed) {
      return {
        ready: false,
        direction,
        locale,
        warning: `Required language pack "${locale}" for "${direction}" is not installed.`,
      };
    }
    if (!state.active) {
      return {
        ready: false,
        direction,
        locale,
        warning: `Language pack "${locale}" for "${direction}" is installed but inactive.`,
      };
    }
    if (!state.integrityValid) {
      return {
        ready: false,
        direction,
        locale,
        warning: `Language pack "${locale}" failed integrity verification (${state.status}).`,
      };
    }
    return { ready: true, direction, locale, warning: null };
  }

  function checkDirectionAssetsReady(direction, engineFamily = 'auto') {
    const requiredAssets = catalog.getRequiredAssetsForDirection?.(direction, engineFamily) || [];
    const missingAssets = [];
    for (const assetId of requiredAssets) {
      const aState = assetStates.get(assetId);
      if (aState && !aState.available) {
        missingAssets.push(assetId);
      }
    }
    if (missingAssets.length > 0) {
      return {
        ready: false,
        direction,
        engineFamily,
        missingAssets,
        warning: `Required asset(s) for "${direction}" (${engineFamily}) unavailable: ${missingAssets.join(', ')}.`,
      };
    }
    return { ready: true, direction, engineFamily, missingAssets: [], warning: null };
  }

  function isDirectionReady(direction, engineFamily = 'auto') {
    if (direction === 'ml-hi' || direction === 'hi-ml') {
      const mlCheck = checkPackStateReady('ml', direction);
      if (!mlCheck.ready) return mlCheck;
      const hiCheck = checkPackStateReady('hi', direction);
      if (!hiCheck.ready) return hiCheck;
      return checkDirectionAssetsReady(direction, engineFamily);
    }
    const { pack } = catalog.findPackForDirection(direction);
    if (!pack) {
      return {
        ready: false,
        direction,
        locale: null,
        warning: `No language pack registered for direction "${direction}".`,
      };
    }
    const packCheck = checkPackStateReady(pack.locale, direction);
    if (!packCheck.ready) return packCheck;
    return { ...packCheck, ...checkDirectionAssetsReady(direction, engineFamily) };
  }

  function getSharedAssetUsage() {
    return Object.fromEntries(assetRefCounts.entries());
  }

  restorePersistedState();

  return {
    discoverPacks: listPacks,
    listPacks,
    getPackStatus,
    getAssetStatus,
    validatePack,
    installPack,
    importPack,
    activatePack,
    deactivatePack,
    removePack,
    isDirectionReady,
    getSharedAssetUsage,
    persistState,
    restorePersistedState,
  };
}
