import { fillRegionalDrafts } from '../localization/regionalTerms.js';
import { createDictionaryStore, loadStarterDictionariesFromUrl } from '../localization/index.js';
import { createTemplateVariantStore } from '../proposals/index.js';
import { createPackManager, loadPackCatalogFromUrl } from '../packs/index.js';
import { createTranslationEngine } from '../translator/engine.js';

const TEMPLATE_FILES = [
  'annual_maintenance.json',
  'asset_care.json',
  'performance_service.json',
  'safety_service.json',
  'service_renewal.json',
];

const CUSTOMER_FILES = Array.from({ length: 10 }, (_, i) =>
  `customer_${String(i + 1).padStart(2, '0')}.json`
);

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
  return res.json();
}

export async function initializeAppState() {
  const storage = typeof window !== 'undefined' ? window.localStorage : null;
  const hasPersistedPacks = Boolean(storage?.getItem('locallingo.packs.v1'));

  const [
    dictionaryStore,
    catalog,
    templates,
    customers,
    benchmarkReport,
    indicComparisonReport,
    freeTextSamples,
  ] = await Promise.all([
    loadStarterDictionariesFromUrl('/starter-kit').catch(() => createDictionaryStore()),
    loadPackCatalogFromUrl('/packs/catalog.json'),
    Promise.all(TEMPLATE_FILES.map((f) => fetchJson(`/starter-kit/templates/${f}`))).catch(() => []),
    Promise.all(CUSTOMER_FILES.map((f) => fetchJson(`/starter-kit/customers/${f}`))).catch(() => []),
    fetchJson('/benchmarks/evaluation-results.json').catch(() => null),
    fetchJson('/benchmarks/indictrans2-vs-marianmt-6dir.json').catch(() => null),
    fetchJson('/starter-kit/evaluation/free_text_samples.json').catch(() => null),
  ]);

  const packManager = createPackManager({
    catalog,
    storage,
    dictionaryStore,
  });

  // On initial boot with no persisted pack preference, verify local pack availability quickly.
  // On subsequent boots, quick-check installed packs so missing/changed files are detected without claiming SHA-256 verification.
  if (!hasPersistedPacks) {
    for (const loc of catalog.listImplementedLocales()) {
      await packManager.installPack(loc, { activate: true, verifyChecksums: true, quickCheck: true }).catch(() => {});
    }
  } else {
    for (const pack of packManager.listPacks()) {
      if (pack.installed) {
        await packManager.validatePack(pack.locale, { verifyChecksums: true, quickCheck: true }).catch(() => {});
      }
    }
  }

  // Apply defaults after restoring the user's local glossary and pack edits.
  fillRegionalDrafts(dictionaryStore);
  const variantStore = createTemplateVariantStore({ storage });
  const engine = createTranslationEngine({
    autoDisposeInactive: true,
    packManager,
  });

  return {
    dictionaryStore,
    catalog,
    packManager,
    variantStore,
    engine,
    templates,
    customers,
    benchmarkReport,
    indicComparisonReport,
    freeTextSamples,
    approvedTranslations: [],
    listeners: new Set(),
    notify(change, locale, origin) {
      for (const fn of this.listeners) fn(change, locale, origin);
    },
    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    },
  };
}
