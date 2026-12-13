function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ML_SUFFIX_PATTERN =
  '(?:ിന്റെ|ന്റെ|യുടെ|ിൽ|ൽ|ും|െ|ക്ക്|ക്കു|ക്കൾ|കൾ|ോട്|ആണ്|ആയി|ിലേക്കുള്ള|ിൽനിന്ന്|ത്തിന്)?';
const HI_SUFFIX_PATTERN = '(?:ों|ें|ी|ियों)?';

const ACTION_LEXICON = [
  {
    key: 'disconnect',
    en: ['disconnect', 'unplug', 'isolate', 'cut off'],
    ml: ['വിച്ഛേദിക്കുക', 'വിച്ഛേദിക്കൂ', 'വിഛേദിക്കുക', 'വിച്ഛേദിക്കരുത്', 'വിഛേദിക്കാതിരിക്കുക', 'വേർപെടുത്തുക'],
    hi: ['डिस्कनेक्ट', 'अलग करें', 'हटाएं'],
    preferredMl: 'വിച്ഛേദിക്കുക',
    preferredMlNeg: 'വിച്ഛേദിക്കരുത്',
    preferredHi: 'डिस्कनेक्ट करें',
  },
  {
    key: 'connect',
    en: ['connect', 'reconnect', 'attach'],
    ml: ['ബന്ധിപ്പിക്കുക', 'ബന്ധിപ്പിക്കൂ', 'ബന്ധിപ്പിക്കരുത്', 'ഘടിപ്പിക്കുക'],
    hi: ['कनेक्ट', 'जोड़ें'],
    preferredMl: 'ബന്ധിപ്പിക്കുക',
    preferredMlNeg: 'ബന്ധിപ്പിക്കരുത്',
    preferredHi: 'कनेक्ट करें',
  },
];

// Known OPUS-MT lexical drift patterns for glossary/action repair (only applied when source confirms term)
const EN_TO_ML_DRIFT = [
  { whenSourceHas: /\bdo\s+not\s+disconnect\b/i, replaceRe: /വിന്യസിക്കരുത്|വിഛേദിക്കാതിരിക്കുക/g, replacement: 'വിച്ഛേദിക്കരുത്' },
  { whenSourceHas: /\bdisconnect\b/i, replaceRe: /വിന്യസിക്കൂ|വിന്യസിക്കുക/g, replacement: 'വിച്ഛേദിക്കുക' },
  { whenSourceHas: /\bgrid\s+export\b/i, replaceRe: /ഗ്രിഡ്\s+എക്സ്പോർട്ട്/g, replacement: null }, // filled from preferredTranslations.ml
];

const EN_TO_HI_DRIFT = [
  { whenSourceHas: /\binverter\b/i, replaceRe: /पलटने\s+वाले|उलटने\s*वाला/g, replacement: null }, // filled from preferredTranslations.hi
];

const ML_TO_EN_DRIFT = [
  { whenKey: 'inverter', replaceRe: /\b(?:insuranceator|indator|inflex|invertator|insurator)\b(?:'s)?/gi },
  { whenKey: 'grid export', replaceRe: /\bthe\s+bell\b/gi },
  { whenKey: 'solar panel', replaceRe: /\b(?:the\s+soaps|soaps|the\s+sun's\s+energy)\b/gi },
];

const HI_TO_EN_DRIFT = [
  { whenKey: 'inverter', replaceRe: /\b(?:invertators?|insights|intender|operator)\b/gi },
];

function buildMalayalamStemRegexPart(term) {
  let stem = term.trim();
  const chilluAlternations = [
    ['\u0D7C', '(?:\u0D7C|\u0D30|\u0D31)'], // ർ -> ർ / ര / റ (ഇൻവെർട്ടർ -> ഇൻവെർട്ടറിന്റെ / ഇൻവെർട്ടറിൽ)
    ['\u0D7D', '(?:\u0D7D|\u0D32)'],        // ൽ -> ൽ / ല (പാനൽ -> പാനലുകൾ)
    ['\u0D7B', '(?:\u0D7B|\u0D28)'],        // ൻ -> ൻ / ന
    ['\u0D7A', '(?:\u0D7A|\u0D23)'],        // ൺ -> ൺ / ണ
    ['\u0D7E', '(?:\u0D7E|\u0D33)'],        // ൾ -> ൾ / ള
  ];
  for (const [ch, alt] of chilluAlternations) {
    if (stem.endsWith(ch)) {
      return escapeRegex(stem.slice(0, -1)) + alt;
    }
  }
  if (stem.endsWith('\u0D4D')) {
    return escapeRegex(stem.slice(0, -1)) + '\u0D4D?';
  }
  return escapeRegex(stem);
}

const ML_INFLECTION_SUFFIX =
  '(?:[\\u0D3E-\\u0D4C\\u0D57]?(?:ിന്റെ|ന്റെ|യുടെ|ുകളുടെ|ികൾ|കൾ|ക്കൾ|ിൽ|ൽ|ും|െ|ക്ക്|ക്കു|ോട്|ആണ്|ആയി|ിലേക്കുള്ള|ിൽനിന്ന്|ത്തിന്)?)';

function buildTermRegex(term, lang) {
  const escaped = escapeRegex(term.trim());
  if (lang === 'en') {
    return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?:s|es)?(?![A-Za-z0-9_])`, 'gi');
  }
  if (lang === 'ml') {
    const stemPart = buildMalayalamStemRegexPart(term);
    return new RegExp(`(?<![\\u0D00-\\u0D7F])${stemPart}${ML_INFLECTION_SUFFIX}(?![\\u0D00-\\u0D7F])`, 'g');
  }
  if (lang === 'hi') {
    return new RegExp(`(?<![\\u0900-\\u097F])${escaped}${HI_SUFFIX_PATTERN}(?![\\u0900-\\u097F])`, 'g');
  }
  return new RegExp(escaped, 'gi');
}

/**
 * Matches glossary terms (and Malayalam/Hindi inflections) bidirectionally in sourceText.
 */
export function matchGlossaryInSource(
  sourceText,
  { srcLang = 'en', tgtLang = 'ml', dictionaryStore = null, domain = null } = {}
) {
  if (!dictionaryStore || typeof sourceText !== 'string' || !sourceText.trim()) {
    return [];
  }

  const entries = dictionaryStore.getGlossaryTerms({ domain, includeGeneral: true });
  const matched = [];
  const coveredSpans = [];

  for (const entry of entries) {
    const sourcePattern = srcLang === 'en' ? entry.term : entry.preferredTranslations?.[srcLang];
    if (!sourcePattern || !String(sourcePattern).trim()) continue;

    const targetTerm = tgtLang === 'en' ? entry.term : entry.preferredTranslations?.[tgtLang];
    const re = buildTermRegex(sourcePattern, srcLang);
    let m;
    while ((m = re.exec(sourceText)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (coveredSpans.some((s) => start < s.end && end > s.start)) continue;
      coveredSpans.push({ start, end });
      matched.push({
        canonicalTerm: entry.term,
        sourceForm: m[0],
        targetTerm: targetTerm ? String(targetTerm).trim() : null,
        preserveExact: Boolean(entry.preserveExact),
        domains: entry.domains || [],
      });
    }
  }

  return matched;
}

/**
 * Post-translation bidirectional glossary & electrical action enforcement.
 * Repairs known MarianMT mistranslations when confirmed by source glossary,
 * and reports any matched glossary concepts missing from target output.
 */
export function enforceBidirectionalGlossary(
  translatedText,
  { sourceText, srcLang, tgtLang, dictionaryStore = null, domain = null, repair = true } = {}
) {
  let text = String(translatedText ?? '');
  const matchedSourceTerms = matchGlossaryInSource(sourceText, {
    srcLang,
    tgtLang,
    dictionaryStore,
    domain,
  });
  const repairedTerms = [];
  const unverifiedTerms = [];

  // 1. Repair known OPUS-MT drift in en -> ml / hi
  if (repair && srcLang === 'en' && tgtLang === 'ml') {
    for (const rule of EN_TO_ML_DRIFT) {
      if (!rule.whenSourceHas.test(sourceText)) continue;
      let rep = rule.replacement;
      if (!rep) {
        const hit = matchedSourceTerms.find((m) => m.canonicalTerm.toLowerCase() === 'grid export');
        rep = hit?.targetTerm || null;
      }
      if (rep && rule.replaceRe.test(text)) {
        text = text.replace(rule.replaceRe, rep);
        repairedTerms.push({ from: rule.replaceRe.source, to: rep });
      }
    }
  } else if (repair && srcLang === 'en' && tgtLang === 'hi') {
    for (const rule of EN_TO_HI_DRIFT) {
      if (!rule.whenSourceHas.test(sourceText)) continue;
      const hit = matchedSourceTerms.find((m) => m.canonicalTerm.toLowerCase() === 'inverter');
      if (hit?.targetTerm && rule.replaceRe.test(text)) {
        text = text.replace(rule.replaceRe, hit.targetTerm);
        repairedTerms.push({ from: rule.replaceRe.source, to: hit.targetTerm });
      }
    }
  } else if (repair && srcLang === 'ml' && tgtLang === 'en') {
    for (const rule of ML_TO_EN_DRIFT) {
      const hit = matchedSourceTerms.find((m) =>
        m.canonicalTerm.toLowerCase().startsWith(rule.whenKey)
      );
      if (hit && rule.replaceRe.test(text)) {
        text = text.replace(rule.replaceRe, hit.canonicalTerm);
        repairedTerms.push({ from: rule.replaceRe.source, to: hit.canonicalTerm });
      }
    }
  } else if (repair && srcLang === 'hi' && tgtLang === 'en') {
    for (const rule of HI_TO_EN_DRIFT) {
      const hit = matchedSourceTerms.find((m) =>
        m.canonicalTerm.toLowerCase().startsWith(rule.whenKey)
      );
      if (hit && rule.replaceRe.test(text)) {
        text = text.replace(rule.replaceRe, hit.canonicalTerm);
        repairedTerms.push({ from: rule.replaceRe.source, to: hit.canonicalTerm });
      }
    }
  }

  // 2. Verify whether each matched glossary concept is present in the output
  for (const item of matchedSourceTerms) {
    if (!item.targetTerm) continue;
    const targetRe = buildTermRegex(item.targetTerm, tgtLang);
    if (!targetRe.test(text)) {
      unverifiedTerms.push({
        canonicalTerm: item.canonicalTerm,
        sourceForm: item.sourceForm,
        expectedTarget: item.targetTerm,
      });
    }
  }

  return {
    text,
    matchedSourceTerms,
    repairedTerms,
    unverifiedTerms,
    actionLexicon: ACTION_LEXICON,
  };
}
