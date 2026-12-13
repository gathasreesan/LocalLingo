import { MODEL_REGISTRY, resolveEngineSpec } from '../translator/modelRegistry.js';

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function createPackCatalog(catalogJson) {
  if (!catalogJson || !Array.isArray(catalogJson.packs) || !Array.isArray(catalogJson.assets)) {
    throw new Error('Invalid pack catalog: requires packs[] and assets[].');
  }

  const catalog = deepClone(catalogJson);
  const packMap = new Map();
  const assetMap = new Map();

  for (const asset of catalog.assets) {
    if (asset?.id) {
      assetMap.set(asset.id, asset);
    }
  }
  for (const pack of catalog.packs) {
    if (pack?.locale) {
      packMap.set(pack.locale, pack);
    }
  }

  function registerPackDefinition(packDef, assetDefs = []) {
    if (!packDef?.locale) {
      throw new Error('Pack definition requires locale.');
    }
    for (const asset of assetDefs) {
      if (asset?.id) assetMap.set(asset.id, deepClone(asset));
    }
    packMap.set(packDef.locale, deepClone(packDef));
  }

  function getPack(locale) {
    const p = packMap.get(locale);
    return p ? deepClone(p) : null;
  }

  function listImplementedLocales() {
    return Array.from(packMap.keys());
  }

  function getExtensibleLocales() {
    return Array.isArray(catalog.extensibleLocales) ? [...catalog.extensibleLocales] : [];
  }

  function getAsset(assetId) {
    const a = assetMap.get(assetId);
    return a ? deepClone(a) : null;
  }

  function getAssetFiles(assetId) {
    const asset = assetMap.get(assetId);
    if (!asset) {
      return [{ path: null, missingAssetId: assetId, owner: `asset:${assetId}` }];
    }
    return (asset.files || []).map((f) => ({
      ...f,
      owner: `asset:${assetId}`,
      shared: Boolean(asset.shared),
    }));
  }

  function getPackFiles(locale, { includeOptional = false } = {}) {
    const pack = packMap.get(locale);
    if (!pack) return [];
    const files = [];
    for (const dict of pack.dictionaries || []) {
      files.push({ ...dict, owner: `pack:${locale}` });
    }
    for (const depId of pack.dependencies || []) {
      files.push(...getAssetFiles(depId));
    }
    if (includeOptional) {
      for (const optId of pack.optionalDependencies || []) {
        files.push(...getAssetFiles(optId).map((f) => ({ ...f, optional: true })));
      }
    }
    return files;
  }

  function getOptionalPackFiles(locale) {
    const pack = packMap.get(locale);
    if (!pack) return [];
    const files = [];
    for (const optId of pack.optionalDependencies || []) {
      files.push(...getAssetFiles(optId).map((f) => ({ ...f, optional: true })));
    }
    return files;
  }

  function getRequiredAssetsForDirection(direction, engineFamily = 'auto') {
    const [srcLang, tgtLang] = String(direction || '').split('-');
    if (!srcLang || !tgtLang) return [];
    const spec = resolveEngineSpec(srcLang, tgtLang, { engine: engineFamily || 'auto' });
    if (!spec) return [];
    if (spec.engineFamily === 'indictrans2') {
      return ['ort-wasm-runtime', spec.bundleId].filter(Boolean);
    }
    if (spec.pivot && Array.isArray(spec.stages)) {
      const stageModels = spec.stages
        .map((st) => MODEL_REGISTRY[st]?.localModelId)
        .filter(Boolean);
      return ['ort-wasm-runtime', ...stageModels];
    }
    return ['ort-wasm-runtime', spec.localModelId].filter(Boolean);
  }

  function getPackTotalSize(locale) {
    return getPackFiles(locale).reduce((sum, f) => sum + Number(f.size || 0), 0);
  }

  function findPackForDirection(direction) {
    const spec = MODEL_REGISTRY[direction];
    for (const pack of packMap.values()) {
      if ((pack.directions || []).includes(direction)) {
        return { pack: deepClone(pack), modelSpec: spec || null };
      }
    }
    return { pack: null, modelSpec: spec || null };
  }

  function exportCatalog() {
    return {
      schemaVersion: catalog.schemaVersion ?? 1,
      baseLocale: catalog.baseLocale || 'en',
      extensibleLocales: getExtensibleLocales(),
      packs: Array.from(packMap.values()).map(deepClone),
      assets: Array.from(assetMap.values()).map(deepClone),
    };
  }

  return {
    registerPackDefinition,
    getPack,
    listImplementedLocales,
    getExtensibleLocales,
    getAsset,
    getAssetFiles,
    getPackFiles,
    getOptionalPackFiles,
    getRequiredAssetsForDirection,
    getPackTotalSize,
    findPackForDirection,
    exportCatalog,
  };
}

export async function loadPackCatalogFromUrl(
  url = '/packs/catalog.json',
  fetchImpl = globalThis.fetch
) {
  const res = await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`Failed to load pack catalog from ${url}: ${res.status}`);
  }
  const json = await res.json();
  return createPackCatalog(json);
}
