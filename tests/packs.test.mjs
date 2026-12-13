import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDictionaryStore } from '../src/localization/index.js';
import { createTranslationEngine } from '../src/translator/engine.js';
import { createPackCatalog, createPackManager } from '../src/packs/index.js';

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.resolve(relPath), 'utf8'));
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function resolveDiskAssetPath(webPath) {
  if (webPath.startsWith('/starter-kit/')) {
    return path.resolve(webPath.slice(1));
  }
  return path.resolve('public', webPath.slice(1));
}

function createDiskAssetLoader(overrides = {}) {
  return async (webPath) => {
    if (Object.prototype.hasOwnProperty.call(overrides, webPath)) {
      const val = overrides[webPath];
      if (val instanceof Error) throw val;
      return val;
    }
    const diskPath = resolveDiskAssetPath(webPath);
    const buf = fs.readFileSync(diskPath);
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  };
}

let passed = 0;
await test('empty and failed imports leave installed definitions and shared dependencies untouched', async () => {
  const catalog = createPackCatalog(readJson('public/packs/catalog.json'));
  const manager = createPackManager({ catalog, assetLoader: async () => { throw Error('missing'); } });
  const before = catalog.exportCatalog();
  await assert.rejects(manager.importPack({ locale:'ml' }), /manifest/);
  const failed = await manager.importPack({...catalog.getPack('ml'), version:'broken'});
  assert.equal(failed.imported, false);
  assert.deepEqual(catalog.exportCatalog(), before);
  assert.equal(manager.getAssetStatus('ort-wasm-runtime'), null);
});
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('discovers only Malayalam and Hindi as implemented while keeping Tamil/Swahili extensible', () => {
  const catalogJson = readJson('public/packs/catalog.json');
  const catalog = createPackCatalog(catalogJson);
  const manager = createPackManager({ catalog, assetLoader: createDiskAssetLoader() });

  const discovered = manager.discoverPacks();
  assert.deepEqual(
    discovered.map((p) => p.locale),
    ['ml', 'hi']
  );
  assert.deepEqual(catalog.getExtensibleLocales(), ['ta', 'sw']);
  assert.equal(catalog.getPack('ta'), null);

  // Extensibility check: registering a new pack definition dynamically works cleanly
  catalog.registerPackDefinition({
    locale: 'ta',
    name: 'Tamil (ta) <-> English (en)',
    baseLocale: 'en',
    version: '0.1.0',
    license: 'Apache-2.0',
    directions: ['en-ta', 'ta-en'],
    dependencies: ['ort-wasm-runtime'],
    dictionaries: [],
  });
  assert.ok(catalog.getPack('ta'));
});

await test('validates SHA-256 and sizes of all real local assets for ml and hi packs', async () => {
  const catalog = createPackCatalog(readJson('public/packs/catalog.json'));
  const manager = createPackManager({ catalog, assetLoader: createDiskAssetLoader() });

  const mlCheck = await manager.validatePack('ml');
  assert.equal(mlCheck.valid, true, `ml validation failed: ${mlCheck.warnings.join('; ')}`);
  assert.equal(mlCheck.status, 'valid');

  const hiCheck = await manager.validatePack('hi');
  assert.equal(hiCheck.valid, true, `hi validation failed: ${hiCheck.warnings.join('; ')}`);
  assert.equal(hiCheck.status, 'valid');
});

await test('handles missing, incomplete, and corrupted packs gracefully without crashing', async () => {
  const catalog = createPackCatalog(readJson('public/packs/catalog.json'));

  // Missing entire pack assets
  const missingMgr = createPackManager({
    catalog,
    assetLoader: async (p) => {
      throw new Error(`Not found: ${p}`);
    },
  });
  const missingRes = await missingMgr.installPack('ml');
  assert.equal(missingRes.installed, false);
  assert.equal(missingRes.validation.status, 'missing');

  // Incomplete pack (one required ONNX file missing)
  const incompleteMgr = createPackManager({
    catalog,
    assetLoader: createDiskAssetLoader({
      '/models/indictrans2-en-indic-int8/encoder_model.onnx': new Error('ENOENT'),
    }),
  });
  const incompleteRes = await incompleteMgr.validatePack('ml');
  assert.equal(incompleteRes.valid, false);
  assert.equal(incompleteRes.status, 'incomplete');
  assert.ok(incompleteRes.missingFiles.includes('/models/indictrans2-en-indic-int8/encoder_model.onnx'));

  // Corrupted pack (tampered bytes in required file -> size + SHA-256 mismatch)
  const corruptedMgr = createPackManager({
    catalog,
    assetLoader: createDiskAssetLoader({
      '/models/indictrans2-en-indic-int8/config.json': new TextEncoder().encode('{"corrupted":true}').buffer,
    }),
  });
  const corruptedRes = await corruptedMgr.installPack('hi');
  assert.equal(corruptedRes.installed, false);
  assert.equal(corruptedRes.validation.status, 'corrupted');
  assert.ok(corruptedRes.validation.hashMismatches.length >= 1);
});

await test('installs, activates, removes packs while retaining shared WASM runtime and user dictionary edits across reloads', async () => {
  const catalogJson = readJson('public/packs/catalog.json');
  const storage = createMemoryStorage();

  const dictStore1 = createDictionaryStore({
    categories: readJson('starter-kit/dictionaries/categories.json'),
    glossary: readJson('starter-kit/dictionaries/glossary.json'),
    contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
  });

  const mgr1 = createPackManager({
    catalog: createPackCatalog(catalogJson),
    assetLoader: createDiskAssetLoader(),
    storage,
    dictionaryStore: dictStore1,
  });

  // Install both packs
  const mlInstall = await mgr1.installPack('ml');
  const hiInstall = await mgr1.installPack('hi');
  assert.equal(mlInstall.installed, true);
  assert.equal(hiInstall.installed, true);
  assert.equal(mgr1.getSharedAssetUsage()['ort-wasm-runtime'], 2);

  // User edits dictionaries after install
  dictStore1.setCategoryTranslation('ml', 'serviceFrequency', 'annual', 'വാർഷിക');
  dictStore1.upsertGlossaryTerm({
    term: 'inverter',
    preferredTranslations: { ml: 'ഇൻവെർട്ടർ', hi: 'इन्वर्टर' },
    domains: ['solar'],
  });
  mgr1.persistState();

  // Remove Malayalam pack -> shared ort-wasm-runtime MUST remain retained for Hindi!
  const rmMl = mgr1.removePack('ml');
  assert.ok(rmMl.retainedSharedDependencies.includes('ort-wasm-runtime'));
  assert.equal(mgr1.getSharedAssetUsage()['ort-wasm-runtime'], 1);
  assert.equal(mgr1.getPackStatus('ml').installed, false);
  assert.equal(mgr1.getPackStatus('hi').active, true);

  // Simulate browser reload with new instances sharing storage
  const dictStore2 = createDictionaryStore({
    categories: readJson('starter-kit/dictionaries/categories.json'),
    glossary: readJson('starter-kit/dictionaries/glossary.json'),
    contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
  });
  const mgr2 = createPackManager({
    catalog: createPackCatalog(catalogJson),
    assetLoader: createDiskAssetLoader(),
    storage,
    dictionaryStore: dictStore2,
  });

  assert.equal(mgr2.getPackStatus('ml').installed, false);
  assert.equal(mgr2.getPackStatus('hi').active, true);
  assert.equal(dictStore2.resolveCategory('serviceFrequency', 'annual', 'ml').value, 'വാർഷിക');
  const invTerm = dictStore2.getGlossaryTerms().find((t) => t.term === 'inverter');
  assert.equal(invTerm?.preferredTranslations?.hi, 'इन्वर्टर');

  // Deactivate/reactivate Hindi, then remove Hindi -> shared ort-wasm-runtime now released
  mgr2.deactivatePack('hi');
  assert.equal(mgr2.isDirectionReady('en-hi').ready, false);
  await mgr2.activatePack('hi');
  assert.equal(mgr2.isDirectionReady('en-hi').ready, true);

  const rmHi = mgr2.removePack('hi');
  assert.ok(rmHi.releasedDependencies.some((d) => d.id === 'ort-wasm-runtime'));
  assert.equal(mgr2.getSharedAssetUsage()['ort-wasm-runtime'], undefined);
});

await test('emits explicit pack-missing error in translation engine without remote fallback', async () => {
  const catalog = createPackCatalog(readJson('public/packs/catalog.json'));
  const manager = createPackManager({
    catalog,
    assetLoader: createDiskAssetLoader(),
  });

  const engine = createTranslationEngine({
    packManager: manager,
    pipelineLoader: async (spec) => {
      const fn = async (txt) => [{ translation_text: `[${spec.tgtLang}] ${txt}` }];
      fn.dispose = async () => {};
      return fn;
    },
  });

  await assert.rejects(
    () => engine.translate({ text: 'Check inverter.', srcLang: 'en', tgtLang: 'ml' }),
    /not installed/
  );

  await manager.installPack('ml');
  const ok = await engine.translate({ text: 'Check inverter.', srcLang: 'en', tgtLang: 'ml' });
  assert.equal(ok.text, '[ml] Check inverter.');
});

await test('allows isolated ml-only or hi-only packs while gating missing optional MarianMT and Indic-Indic routes', async () => {
  const catalogJson = readJson('public/packs/catalog.json');
  const missingOptionalOverrides = {
    '/models/opus-mt-en-ml/config.json': new Error('ENOENT'),
    '/models/opus-mt-ml-en/config.json': new Error('ENOENT'),
    '/models/opus-mt-en-hi/config.json': new Error('ENOENT'),
    '/models/opus-mt-hi-en/config.json': new Error('ENOENT'),
    '/models/indictrans2-indic-indic-int8/config.json': new Error('ENOENT'),
  };

  const mgr = createPackManager({
    catalog: createPackCatalog(catalogJson),
    assetLoader: createDiskAssetLoader(missingOptionalOverrides),
  });

  // ml-only: English <-> Malayalam works via IndicTrans2 even without Marian or Indic-Indic
  const mlRes = await mgr.installPack('ml');
  assert.equal(mlRes.installed, true);
  assert.equal(mlRes.validation.optionalWarnings.length, 3);
  assert.equal(mgr.isDirectionReady('en-ml', 'indictrans2').ready, true);
  assert.equal(mgr.isDirectionReady('ml-en', 'indictrans2').ready, true);
  assert.equal(mgr.isDirectionReady('en-ml', 'marianmt').ready, false);
  assert.match(mgr.isDirectionReady('en-ml', 'marianmt').warning, /opus-mt-en-ml/);
  assert.equal(mgr.isDirectionReady('en-hi', 'indictrans2').ready, false);
  assert.equal(mgr.isDirectionReady('ml-hi', 'indictrans2').ready, false);

  // Install hi too: all 4 English directions ready, but ml-hi/hi-ml gated by missing indictrans2-indic-indic-int8
  const hiRes = await mgr.installPack('hi');
  assert.equal(hiRes.installed, true);
  assert.equal(mgr.isDirectionReady('en-hi', 'indictrans2').ready, true);
  assert.equal(mgr.isDirectionReady('hi-en', 'indictrans2').ready, true);
  assert.equal(mgr.isDirectionReady('ml-hi', 'indictrans2').ready, false);
  assert.match(mgr.isDirectionReady('ml-hi', 'indictrans2').warning, /indictrans2-indic-indic-int8/);
  assert.equal(mgr.isDirectionReady('hi-ml', 'marianmt').ready, false);
});

await test('distinguishes quick HEAD availability from SHA-256 verification across reload and detects tampering', async () => {
  const catalogJson = readJson('public/packs/catalog.json');
  const storage = createMemoryStorage();
  const assetSizes = new Map();
  for (const asset of catalogJson.assets) {
    for (const f of asset.files || []) {
      assetSizes.set(f.path, f.size);
    }
  }

  let headOverrides = {};
  const headLoader = async (webPath) => {
    if (Object.prototype.hasOwnProperty.call(headOverrides, webPath)) {
      const val = headOverrides[webPath];
      if (val instanceof Error) throw val;
      return val;
    }
    return { size: assetSizes.get(webPath) ?? null };
  };

  // Boot 1: quickCheck only -> available, NOT sha256_verified
  const mgr1 = createPackManager({
    catalog: createPackCatalog(catalogJson),
    assetLoader: createDiskAssetLoader(),
    headLoader,
    storage,
  });
  const quickInstall = await mgr1.installPack('ml', { quickCheck: true });
  assert.equal(quickInstall.installed, true);
  assert.equal(mgr1.getPackStatus('ml').checksumVerified, false);
  assert.equal(mgr1.getPackStatus('ml').verificationState, 'availability_checked');

  // Boot 2 (reload): still NOT sha256_verified; size change in HEAD is detected
  const mgr2 = createPackManager({
    catalog: createPackCatalog(catalogJson),
    assetLoader: createDiskAssetLoader(),
    headLoader,
    storage,
  });
  assert.equal(mgr2.getPackStatus('ml').checksumVerified, false);
  headOverrides = { '/models/indictrans2-en-indic-int8/config.json': { size: 999 } };
  const reloadCheck = await mgr2.validatePack('ml', { quickCheck: true });
  assert.equal(reloadCheck.valid, false);
  assert.equal(reloadCheck.status, 'corrupted');
  assert.equal(mgr2.getPackStatus('ml').active, false);

  // Full SHA-256 check with clean assets -> sha256_verified
  headOverrides = {};
  const fullCheck = await mgr2.validatePack('ml', { quickCheck: false, verifyChecksums: true });
  assert.equal(fullCheck.valid, true);
  assert.equal(fullCheck.checksumVerified, true);
  assert.equal(mgr2.getPackStatus('ml').checksumVerified, true);
  assert.equal(mgr2.getPackStatus('ml').verificationState, 'sha256_verified');
});

await test('imports local pack manifest without overwriting manual dictionary edits and releases unused sessions on removal', async () => {
  const catalogJson = readJson('public/packs/catalog.json');
  const storage = createMemoryStorage();
  const dictStore = createDictionaryStore({
    categories: readJson('starter-kit/dictionaries/categories.json'),
    glossary: readJson('starter-kit/dictionaries/glossary.json'),
    contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
  });
  dictStore.setCategoryTranslation('ml', 'serviceFrequency', 'annual', 'കസ്റ്റം വാർഷികം');

  const mgr = createPackManager({
    catalog: createPackCatalog(catalogJson),
    assetLoader: createDiskAssetLoader(),
    storage,
    dictionaryStore: dictStore,
  });

  dictStore.upsertGlossaryTerm({term:'inverter', preserveExact:true, preferredTranslations:{ml:'',hi:'local'}});
  const mlDef = catalogJson.packs.find((p) => p.locale === 'ml');
  const imported = await mgr.importPack({
    ...mlDef,
    dictionaryData: {
      glossary: [{term:'inverter', preserveExact:false, preferredTranslations:{hi:'wrong'}}],
      categories: { serviceFrequency: { annual: 'SHOULD_NOT_OVERWRITE' } },
    },
  });
  assert.equal(imported.imported, true);
  const inverter = dictStore.getGlossaryTerms().find(t=>t.term==='inverter');
  assert.equal(inverter.preserveExact, true);
  assert.equal(inverter.preferredTranslations.hi, 'local');
  assert.equal(dictStore.resolveCategory('serviceFrequency', 'annual', 'ml').value, 'കസ്റ്റം വാർഷികം');

  let disposed = 0;
  const engine = createTranslationEngine({
    packManager: mgr,
    indicBundleLoader: async () => ({
      translate: async (txt) => `[ml] ${txt}`,
      dispose: async () => { disposed += 1; },
    }),
  });
  await engine.translate({ text: 'Check inverter.', srcLang: 'en', tgtLang: 'ml' });
  const rm = mgr.removePack('ml');
  assert.equal(rm.storageSemantics, 'state_only_static_assets_retained');
  assert.equal(rm.preservedProposals, true);
  await engine.unloadUnavailable();
  assert.equal(disposed, 1);
});

await test('emits live progress updates during SHA-256 validation without breaking existing callers', async () => {
  const catalog = createPackCatalog(readJson('public/packs/catalog.json'));
  const manager = createPackManager({ catalog, assetLoader: createDiskAssetLoader() });
  const events = [];
  const res = await manager.validatePack('ml', {
    onProgress: (evt) => events.push(evt),
  });
  assert.equal(res.valid, true);
  assert.equal(res.checksumVerified, true);
  assert.ok(events.some((e) => e.phase === 'required' && e.totalFiles > 0 && e.completedFiles === e.totalFiles));
  assert.ok(events.some((e) => e.phase === 'optional' && e.totalFiles > 0 && e.completedFiles === e.totalFiles));
});

console.log(`ALL_PACK_TESTS_PASSED (${passed})`);
