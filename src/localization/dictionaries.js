export function validateGlossaryEntry(entry) {
  const { term, domains, preferredTranslations, preserveExact, definition } = entry || {};
  if (typeof term !== 'string' || !term.trim() || term !== term.trim() ||
      (domains !== undefined && (!Array.isArray(domains) || domains.some(d => typeof d !== 'string'))) ||
      (definition !== undefined && typeof definition !== 'string') ||
      (preserveExact !== undefined && typeof preserveExact !== 'boolean') ||
      (preferredTranslations !== undefined && (!preferredTranslations || typeof preferredTranslations !== 'object' ||
        Array.isArray(preferredTranslations) || Object.values(preferredTranslations).some(v => typeof v !== 'string')))) {
    throw new Error('Invalid glossary entry: ' + (term || 'missing term'));
  }
}

export const SUPPORTED_LOCALES = ['en', 'ml', 'hi'];
export const DOMAINS = ['solar', 'battery_management', 'service', 'billing', 'general'];

function deepClone(obj) {
  return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
}

/**
 * In-memory dictionary store wrapping starter-kit categories, glossary,
 * context examples, regional pack seeds, and user manual edits without
 * mutating original input objects or files.
 */
export function createDictionaryStore({
  categories = {},
  glossary = {},
  contextExamples = {},
  dictionaryApprovals = {},
  packCategories = {},
  packGlossaries = {},
} = {}) {
  const approvals = deepClone(dictionaryApprovals);
  const catData = deepClone(categories) || { schemaVersion: 1, sourceLocale: 'en', translations: {} };
  catData.translations = catData.translations || {};

  for (const [locale, pack] of Object.entries(packCategories)) {
    if (!pack?.translations) continue;
    catData.translations[locale] = catData.translations[locale] || {};
    for (const [group, entries] of Object.entries(pack.translations)) {
      catData.translations[locale][group] = {
        ...(catData.translations[locale][group] || {}),
        ...deepClone(entries),
      };
    }
  }

  const glossaryData = deepClone(glossary) || { sourceLocale: 'en', terms: [], contextExamples: [] };
  glossaryData.terms = Array.isArray(glossaryData.terms) ? glossaryData.terms : [];

  const termIndex = new Map();
  for (const entry of glossaryData.terms) {
    if (entry?.term) {
      termIndex.set(entry.term.toLowerCase(), entry);
    }
  }

  for (const [locale, pack] of Object.entries(packGlossaries)) {
    if (!Array.isArray(pack?.terms)) continue;
    for (const packTerm of pack.terms) {
      if (!packTerm?.term) continue;
      const key = packTerm.term.toLowerCase();
      const existing = termIndex.get(key);
      if (existing) {
        existing.preferredTranslations = {
          ...(existing.preferredTranslations || {}),
          ...(packTerm.preferredTranslations || {}),
        };
        if (typeof packTerm.preserveExact === 'boolean') {
          existing.preserveExact = packTerm.preserveExact;
        }
        if (Array.isArray(packTerm.domains) && packTerm.domains.length) {
          existing.domains = Array.from(new Set([...(existing.domains || []), ...packTerm.domains]));
        }
      } else {
        const cloned = deepClone(packTerm);
        cloned.preferredTranslations = cloned.preferredTranslations || {};
        if (!cloned.preferredTranslations[locale] && pack.locale === locale) {
          cloned.preferredTranslations[locale] = cloned.preferredTranslations[locale] ?? '';
        }
        glossaryData.terms.push(cloned);
        termIndex.set(key, cloned);
      }
    }
  }

  const contextEntries = [
    ...(Array.isArray(contextExamples?.entries) ? deepClone(contextExamples.entries) : []),
    ...(contextExamples.complete ? [] : normalizeGlossaryContextExamples(glossaryData.contextExamples)),
  ];

  function normalizeGlossaryContextExamples(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
      if (!item?.term || !item?.senses) continue;
      for (const [domainKey, sense] of Object.entries(item.senses)) {
        out.push({
          term: item.term,
          domain: domainKey,
          sense,
        });
      }
    }
    return out;
  }

  function resolveCategory(group, canonicalId, locale) {
    const localized = catData.translations?.[locale]?.[group]?.[canonicalId];
    if (typeof localized === 'string' && localized.trim().length > 0) {
      return { value: localized, missing: false, canonicalId, locale };
    }
    const fallbackEn = catData.translations?.en?.[group]?.[canonicalId];
    return {
      value: typeof fallbackEn === 'string' ? fallbackEn : String(canonicalId),
      missing: true,
      canonicalId,
      locale,
    };
  }

  function setCategoryTranslation(locale, group, canonicalId, value) {
    if (!SUPPORTED_LOCALES.includes(locale) || ['__proto__', 'constructor', 'prototype'].includes(group)) {
      throw new Error('Invalid category locale or group.');
    }
    if (catData.translations[locale]?.[group]?.[canonicalId] !== value) delete approvals[locale];
    catData.translations[locale] = catData.translations[locale] || {};
    catData.translations[locale][group] = catData.translations[locale][group] || {};
    catData.translations[locale][group][canonicalId] = String(value);
  }

  function getGlossaryTerms({ domain = null, includeGeneral = true } = {}) {
    const filtered = glossaryData.terms.filter((entry) => {
      if (!domain) return true;
      const domains = Array.isArray(entry.domains) ? entry.domains : [];
      if (domains.includes(domain)) return true;
      return includeGeneral && domains.includes('general');
    });
    return [...filtered].sort((a, b) => b.term.length - a.term.length);
  }

  function upsertGlossaryTerm({ term, definition = '', preferredTranslations = {}, preserveExact, domains }) {
    if (!term || typeof term !== 'string') {
      throw new Error('Glossary term must be a non-empty string.');
    }
    const key = term.toLowerCase();
    const existing = termIndex.get(key);
    if (existing) {
      if (definition) existing.definition = definition;
      if (preserveExact !== undefined) existing.preserveExact = Boolean(preserveExact);
      existing.domains = Array.isArray(domains) && domains.length ? [...domains] : existing.domains;
      existing.preferredTranslations = {
        ...(existing.preferredTranslations || {}),
        ...preferredTranslations,
      };
      return existing;
    }
    const created = {
      term,
      definition,
      preferredTranslations: { ...preferredTranslations },
      preserveExact: Boolean(preserveExact),
      domains: Array.isArray(domains) && domains.length ? [...domains] : ['general'],
    };
    glossaryData.terms.push(created);
    termIndex.set(key, created);
    return created;
  }

  function getPreserveExactTerms() {
    return glossaryData.terms
      .filter((t) => t.preserveExact)
      .map((t) => t.term)
      .sort((a, b) => b.length - a.length);
  }

  function getContextSenses(term) {
    const key = String(term || '').toLowerCase();
    return contextEntries.filter((e) => e.term.toLowerCase() === key);
  }

  function getAmbiguousTerms() {
    return Array.from(new Set(contextEntries.map((e) => e.term.toLowerCase())));
  }

  function dictionarySnapshot(locale) {
    return JSON.stringify([catData.translations.en, catData.translations[locale],
      glossaryData.terms.map(t => [t.term, t.domains, t.preserveExact, t.preferredTranslations?.[locale]]),
      contextEntries]);
  }

  function isApproved(locale) {
    return locale === 'en' || approvals[locale] === dictionarySnapshot(locale);
  }

  function approve(locale) {
    if (!['ml', 'hi'].includes(locale)) throw new Error('Choose Malayalam or Hindi.');
    const groups = catData.translations.en;
    if (!groups || !Object.keys(groups).length) throw new Error('Missing source categories.');
    for (const [group, labels] of Object.entries(groups)) {
      for (const id of Object.keys(labels)) {
        if (resolveCategory(group, id, locale).missing) {
          throw new Error('Complete ' + locale + ' label for ' + group + '.' + id + ' before approval.');
        }
      }
    }
    approvals[locale] = dictionarySnapshot(locale);
  }

  function importState(data) {
    const groups = data?.categories?.translations;
    const terms = data?.glossary?.terms;
    const entries = data?.contextExamples?.entries;
    if (!groups?.en || !Array.isArray(terms) || !Array.isArray(entries) ||
        terms.some(t => typeof t?.term !== 'string' || !t.term.trim()) ||
        entries.some(e => typeof e?.term !== 'string' || typeof e.sense !== 'string')) {
      throw new Error('Invalid dictionary JSON.');
    }
    const seen = new Set();
    for (const entry of terms) {
      const key = entry.term.trim().toLowerCase();
      if (seen.has(key)) throw new Error('Duplicate glossary term: ' + entry.term);
      seen.add(key);
      validateGlossaryEntry(entry);
    }
    for (const [group, labels] of Object.entries(catData.translations.en || {})) {
      for (const [id, label] of Object.entries(labels)) {
        if (groups.en[group]?.[id] !== label) throw new Error('Source category mismatch: ' + group + '.' + id);
      }
    }
    for (const locale of SUPPORTED_LOCALES) {
      for (const [group, labels] of Object.entries(groups[locale] || {})) {
        for (const [id, value] of Object.entries(labels)) {
          if (!Object.hasOwn(groups.en, group) || !Object.hasOwn(groups.en[group], id) || typeof value !== 'string') {
            throw new Error('Invalid category label.');
          }
        }
      }
    }
    catData.translations = deepClone(groups);
    glossaryData.terms = deepClone(terms);
    termIndex.clear();
    for (const term of glossaryData.terms) termIndex.set(term.term.toLowerCase(), term);
    contextEntries.splice(0, contextEntries.length, ...deepClone(entries));
    for (const locale of ['ml', 'hi']) {
      delete approvals[locale];
      if (data.dictionaryApprovals?.[locale] === dictionarySnapshot(locale)) approve(locale);
    }
  }

  function exportState() {
    return {
      categories: deepClone(catData),
      glossary: deepClone(glossaryData),
      contextExamples: { complete: true, entries: deepClone(contextEntries) },
      dictionaryApprovals: Object.fromEntries(['ml', 'hi'].filter(isApproved).map(loc => [loc, approvals[loc]])),
    };
  }

  return {
    resolveCategory,
    setCategoryTranslation,
    getGlossaryTerms,
    upsertGlossaryTerm,
    getPreserveExactTerms,
    getContextSenses,
    getAmbiguousTerms,
    approve,
    isApproved,
    importState,
    exportState,
  };
}

export async function loadStarterDictionariesFromUrl(baseUrl = '/starter-kit', fetchImpl = globalThis.fetch) {
  async function readJson(url) {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Failed to fetch dictionary ${url}: ${res.status}`);
    return res.json();
  }

  const [categories, glossary, contextExamples, mlCat, hiCat, mlGlossary, hiGlossary] = await Promise.all([
    readJson(`${baseUrl}/dictionaries/categories.json`),
    readJson(`${baseUrl}/dictionaries/glossary.json`),
    readJson(`${baseUrl}/dictionaries/context_examples.json`),
    readJson(`${baseUrl}/packs/ml/categories.json`).catch(() => null),
    readJson(`${baseUrl}/packs/hi/categories.json`).catch(() => null),
    readJson(`${baseUrl}/packs/ml/glossary.json`).catch(() => null),
    readJson(`${baseUrl}/packs/hi/glossary.json`).catch(() => null),
  ]);

  return createDictionaryStore({
    categories,
    glossary,
    contextExamples,
    packCategories: {
      ...(mlCat ? { ml: mlCat } : {}),
      ...(hiCat ? { hi: hiCat } : {}),
    },
    packGlossaries: {
      ...(mlGlossary ? { ml: mlGlossary } : {}),
      ...(hiGlossary ? { hi: hiGlossary } : {}),
    },
  });
}
