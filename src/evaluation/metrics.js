import { protectContent } from '../localization/protector.js';
import { NEGATION_PATTERNS } from '../localization/validator.js';

/**
 * chrF++ (Popović, 2017): F2-score (beta = 2, weighting recall higher than precision)
 * averaged uniformly over character n-grams (order 1..6, whitespace stripped or preserved)
 * and word n-grams (order 1..2).
 *
 * Ref: Maja Popović (2017), "chrF++: words helping character n-grams", WMT 2017.
 */
export const CHRF_PLUS_PLUS_SPEC = {
  metric: 'chrF++',
  charNgramOrder: 6,
  wordNgramOrder: 2,
  beta: 2,
  scale: '0-100',
  description:
    'Uniform arithmetic mean of character 1..6-gram F2 and word 1..2-gram F2 scores over normalized UTF-8 strings.',
};

function normalizeForNgrams(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNgramCounts(tokens, n) {
  const counts = new Map();
  if (tokens.length < n) return counts;
  for (let i = 0; i <= tokens.length - n; i += 1) {
    const gram = tokens.slice(i, i + n).join('\u0001');
    counts.set(gram, (counts.get(gram) || 0) + 1);
  }
  return counts;
}

function ngramFScore(hypTokens, refTokens, maxOrder, beta = 2) {
  if (!hypTokens.length && !refTokens.length) return 1;
  if (!hypTokens.length || !refTokens.length) return 0;

  const betaSq = beta * beta;
  let orderSum = 0;
  let activeOrders = 0;

  for (let n = 1; n <= maxOrder; n += 1) {
    const hypCounts = extractNgramCounts(hypTokens, n);
    const refCounts = extractNgramCounts(refTokens, n);
    const hypTotal = Array.from(hypCounts.values()).reduce((a, b) => a + b, 0);
    const refTotal = Array.from(refCounts.values()).reduce((a, b) => a + b, 0);
    if (hypTotal === 0 && refTotal === 0) continue;

    activeOrders += 1;
    if (hypTotal === 0 || refTotal === 0) continue;

    let overlap = 0;
    for (const [gram, count] of hypCounts.entries()) {
      const refCount = refCounts.get(gram) || 0;
      if (refCount > 0) overlap += Math.min(count, refCount);
    }

    const precision = overlap / hypTotal;
    const recall = overlap / refTotal;
    if (precision + recall > 0) {
      orderSum += ((1 + betaSq) * precision * recall) / (betaSq * precision + recall);
    }
  }

  return activeOrders > 0 ? orderSum / activeOrders : 0;
}

export function computeChrF(hypothesis, reference, { charNgramOrder = 6, beta = 2 } = {}) {
  const hypChars = Array.from(normalizeForNgrams(hypothesis).replace(/\s+/g, ''));
  const refChars = Array.from(normalizeForNgrams(reference).replace(/\s+/g, ''));
  const score = ngramFScore(hypChars, refChars, charNgramOrder, beta);
  return Number((score * 100).toFixed(2));
}

export function computeChrFPlusPlus(
  hypothesis,
  reference,
  { charNgramOrder = 6, wordNgramOrder = 2, beta = 2 } = {}
) {
  const hypNorm = normalizeForNgrams(hypothesis);
  const refNorm = normalizeForNgrams(reference);
  const hypChars = Array.from(hypNorm.replace(/\s+/g, ''));
  const refChars = Array.from(refNorm.replace(/\s+/g, ''));
  const hypWords = hypNorm ? hypNorm.split(/[\s.,!?;:()"'“”‘’।]+/).filter(Boolean) : [];
  const refWords = refNorm ? refNorm.split(/[\s.,!?;:()"'“”‘’।]+/).filter(Boolean) : [];

  const charF = ngramFScore(hypChars, refChars, charNgramOrder, beta);
  const wordF = ngramFScore(hypWords, refWords, wordNgramOrder, beta);
  const totalOrders = charNgramOrder + wordNgramOrder;
  const combined = (charF * charNgramOrder + wordF * wordNgramOrder) / totalOrders;
  return Number((combined * 100).toFixed(2));
}

export function measureGlossaryAccuracy(sourceText, outputText, { dictionaryStore = null, domain = null, srcLang = 'en', tgtLang = 'ml' } = {}) {
  if (!dictionaryStore) {
    return { applicableTerms: 0, matchedTerms: 0, accuracy: null };
  }
  const entries = dictionaryStore.getGlossaryTerms({ domain, includeGeneral: false });
  const srcRaw = String(sourceText || '');
  const srcLower = srcRaw.toLowerCase();
  const outLower = String(outputText || '').toLowerCase();

  let applicable = 0;
  let matched = 0;

  for (const entry of entries) {
    const srcTerm = srcLang === 'en' ? entry.term : entry.preferredTranslations?.[srcLang];
    const tgtTerm = tgtLang === 'en' ? entry.term : entry.preferredTranslations?.[tgtLang];
    if (!srcTerm || !String(srcTerm).trim() || !tgtTerm || !String(tgtTerm).trim()) continue;

    let hit = false;
    if (srcLang === 'en') {
      const escaped = String(srcTerm).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      hit = new RegExp(`\\b${escaped}\\b`, 'i').test(srcLower);
    } else {
      hit = srcRaw.includes(String(srcTerm).trim());
    }

    if (hit) {
      applicable += 1;
      if (outLower.includes(String(tgtTerm).trim().toLowerCase())) {
        matched += 1;
      }
    }
  }

  return {
    applicableTerms: applicable,
    matchedTerms: matched,
    accuracy: applicable > 0 ? Number(((matched / applicable) * 100).toFixed(2)) : null,
  };
}

/**
 * Computes structural integrity metrics independently of semantic chrF++ scores.
 */
export function evaluateStructuralIntegrity(
  sourceText,
  outputText,
  { srcLang = 'en', tgtLang = 'ml', protectedTerms = [], preserveExactTerms = [] } = {}
) {
  const { tokens } = protectContent(sourceText, { protectedTerms, preserveExactTerms });
  const out = String(outputText ?? '');

  const placeholderTokens = tokens.filter((t) => t.category === 'placeholder');
  const numericTokens = tokens.filter((t) =>
    ['number', 'measurement', 'currency', 'date', 'time', 'identifier', 'protectedTerm', 'preserveExact'].includes(t.category)
  );
  const signedTokens = tokens.filter((t) => t.original.startsWith('-') || /\d+\s*(?:kW|kWp|kWh|%)/i.test(t.original));

  const missingPlaceholders = placeholderTokens.filter((t) => !out.includes(t.original)).map((t) => t.original);
  const missingNumericOrIds = numericTokens.filter((t) => !out.includes(t.original)).map((t) => t.original);
  const missingSignedUnits = signedTokens.filter((t) => !out.includes(t.original)).map((t) => t.original);
  const missingExplicitTerms = (protectedTerms || []).filter((term) => term && !out.includes(term));

  const srcNeg = NEGATION_PATTERNS[srcLang];
  const tgtNeg = NEGATION_PATTERNS[tgtLang];
  const negationConsistent = !(srcNeg && tgtNeg && srcNeg.test(sourceText) && !tgtNeg.test(out));

  const srcExport = /\bexport(?:ed|ing|s)?\b|കയറ്റുമതി|निर्यात/i.test(sourceText);
  const srcImport = /\bimport(?:ed|ing|s)?\b|ഇറക്കുമതി|आयात/i.test(sourceText);
  let energyFlowConsistent = true;
  if (tgtLang === 'en') {
    const outExport = /\bexport(?:ed|ing|s)?\b/i.test(out);
    const outImport = /\bimport(?:ed|ing|s)?\b/i.test(out);
    if ((srcExport && !srcImport && outImport && !outExport) || (srcImport && !srcExport && outExport && !outImport)) {
      energyFlowConsistent = false;
    }
  } else if (tgtLang === 'ml') {
    const outExport = /കയറ്റുമതി|\bexport(?:ed|ing|s)?\b/i.test(out);
    const outImport = /ഇറക്കുമതി|\bimport(?:ed|ing|s)?\b/i.test(out);
    if ((srcExport && !srcImport && outImport && !outExport) || (srcImport && !srcExport && outExport && !outImport)) {
      energyFlowConsistent = false;
    }
  } else if (tgtLang === 'hi') {
    const outExport = /निर्यात|\bexport(?:ed|ing|s)?\b/i.test(out);
    const outImport = /आयात|\bimport(?:ed|ing|s)?\b/i.test(out);
    if ((srcExport && !srcImport && outImport && !outExport) || (srcImport && !srcExport && outExport && !outImport)) {
      energyFlowConsistent = false;
    }
  }

  const allMissing = Array.from(new Set([...missingPlaceholders, ...missingNumericOrIds, ...missingExplicitTerms]));
  const integrityFailures = [];
  if (missingPlaceholders.length) integrityFailures.push(`Missing placeholders: ${missingPlaceholders.join(', ')}`);
  if (missingNumericOrIds.length) integrityFailures.push(`Missing values/IDs: ${missingNumericOrIds.join(', ')}`);
  if (missingSignedUnits.length) integrityFailures.push(`Altered/missing signed units: ${missingSignedUnits.join(', ')}`);
  if (missingExplicitTerms.length) integrityFailures.push(`Missing protectedTerms: ${missingExplicitTerms.join(', ')}`);
  if (!negationConsistent) integrityFailures.push('Negation mismatch');
  if (!energyFlowConsistent) integrityFailures.push('Energy-flow direction mismatch');

  const placeholderPreservation = placeholderTokens.length
    ? Number((((placeholderTokens.length - missingPlaceholders.length) / placeholderTokens.length) * 100).toFixed(2))
    : 100;
  const numericIntegrity = numericTokens.length
    ? Number((((numericTokens.length - missingNumericOrIds.length) / numericTokens.length) * 100).toFixed(2))
    : 100;
  const signedUnitPreservation = signedTokens.length
    ? Number((((signedTokens.length - missingSignedUnits.length) / signedTokens.length) * 100).toFixed(2))
    : 100;

  return {
    passed: allMissing.length === 0 && negationConsistent && energyFlowConsistent,
    placeholderPreservation,
    numericIntegrity,
    signedUnitPreservation,
    negationConsistent,
    energyFlowConsistent,
    missingItems: allMissing,
    integrityFailures,
  };
}

export function evaluateSampleMetrics({
  sourceText,
  referenceText = null,
  outputText,
  srcLang,
  tgtLang,
  protectedTerms = [],
  dictionaryStore = null,
  domain = null,
} = {}) {
  const preserveExactTerms = dictionaryStore ? dictionaryStore.getPreserveExactTerms() : [];
  const chrf = referenceText !== null ? computeChrF(outputText, referenceText) : null;
  const chrfPlusPlus = referenceText !== null ? computeChrFPlusPlus(outputText, referenceText) : null;
  const glossary = measureGlossaryAccuracy(sourceText, outputText, {
    dictionaryStore,
    domain,
    srcLang,
    tgtLang,
  });
  const structural = evaluateStructuralIntegrity(sourceText, outputText, {
    srcLang,
    tgtLang,
    protectedTerms,
    preserveExactTerms,
  });

  return {
    semantic: {
      chrf,
      chrfPlusPlus,
      glossaryAccuracy: glossary.accuracy,
      glossaryMatched: glossary.matchedTerms,
      glossaryApplicable: glossary.applicableTerms,
    },
    structural,
  };
}
