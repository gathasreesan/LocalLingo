function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const NEGATION_PATTERNS = {
  en: /\b(?:do\s+not|don't|never|cannot|can't|must\s+not|mustn't|not|no|without|prohibited|forbidden)\b/i,
  ml: /(?:അരുത്|രുത്|ാതിരിക്ക|ഇല്ല|യില്ല|അല്ലാതെ|(?<!\p{L})അല്ല(?!െ)|വേണ്ട|കഴിയില്ല|പാടില്ല|ഒരിക്കലും|കൂടാതെ)/u,
  hi: /(?<![\u0900-\u097F])(?:नहीं|न|मत|कभी\s+नहीं|बिना|वर्जित|मना)(?![\u0900-\u097F])/,
};

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count += 1;
    pos += needle.length;
  }
  return count;
}

/**
 * Restores protected placeholders and glossary terms, then validates
 * numbers, signs, units, identifiers, placeholders, negation, and
 * energy-flow direction.
 */
export function restoreAndValidate({
  translatedText,
  sourceText,
  tokens = [],
  protectedTerms = [],
  srcLang = 'en',
  tgtLang = 'en',
  tokenPrefix = '',
  tokenSuffix = '',
} = {}) {
  let restored = typeof translatedText === 'string' ? translatedText : '';
  const missingTokens = [];
  const missingProtectedTerms = [];
  const alteredSigns = [];
  const warnings = [];

  for (const tok of tokens) {
    const replacement = tok.targetOverride || tok.original;
    const exactPlaceholder = tok.placeholder;
    const prefix = tok.tokenPrefix ?? tokenPrefix;
    const suffix = tok.tokenSuffix ?? tokenSuffix;
    const exactNumericRe = /^\d+$/.test(exactPlaceholder)
      ? new RegExp(`(?<!\\d)${escapeRegex(exactPlaceholder)}(?!\\d)`)
      : null;
    const relaxedRe = prefix || suffix
      ? new RegExp(`${escapeRegex(prefix)}\\s*${tok.id}\\s*${escapeRegex(suffix)}`, 'i')
      : null;

    if (exactNumericRe && exactNumericRe.test(restored)) {
      restored = restored.replace(exactNumericRe, replacement);
    } else if (!exactNumericRe && restored.includes(exactPlaceholder)) {
      restored = restored.replace(exactPlaceholder, replacement);
    } else if (relaxedRe && relaxedRe.test(restored)) {
      restored = restored.replace(relaxedRe, replacement);
    } else {
      missingTokens.push({
        placeholder: exactPlaceholder,
        expected: replacement,
        original: tok.original,
        category: tok.category,
      });
      warnings.push(`Missing or altered protected ${tok.category}: "${tok.original}".`);
    }
  }

  // Verify every expected non-glossary protected item is present verbatim
  const requiredVerbatim = new Set(
    tokens
      .filter((t) => !t.targetOverride)
      .map((t) => t.original)
      .concat(protectedTerms.filter(Boolean))
  );

  for (const item of requiredVerbatim) {
    if (countOccurrences(restored, item) === 0) {
      if (!missingTokens.some((m) => m.original === item)) {
        missingProtectedTerms.push(item);
        warnings.push(`Protected value "${item}" missing from translated output.`);
      }
      if (item.startsWith('-')) {
        const unsigned = item.slice(1).trim();
        if (unsigned && restored.includes(unsigned)) {
          alteredSigns.push({ expected: item, found: unsigned });
          warnings.push(`Negative sign altered or dropped for "${item}".`);
        }
      }
    }
  }

  // Negation / prohibition preservation check
  const srcNegRe = NEGATION_PATTERNS[srcLang];
  const tgtNegRe = NEGATION_PATTERNS[tgtLang];
  if (srcNegRe && tgtNegRe && srcNegRe.test(sourceText) && !tgtNegRe.test(restored)) {
    warnings.push('Negation or prohibition in source may have been dropped or altered.');
  }

  // Energy-flow direction consistency check (import vs export)
  const srcHasExport = /\bexport(?:ed|ing|s)?\b|കയറ്റുമതി|निर्यात/i.test(sourceText);
  const srcHasImport = /\bimport(?:ed|ing|s)?\b|ഇറക്കുമതി|आयात/i.test(sourceText);
  if (tgtLang === 'en') {
    const tgtHasExport = /\bexport(?:ed|ing|s)?\b/i.test(restored);
    const tgtHasImport = /\bimport(?:ed|ing|s)?\b/i.test(restored);
    if (srcHasExport && !srcHasImport && tgtHasImport && !tgtHasExport) {
      warnings.push('Energy-flow direction mismatch: source indicates export, output says import.');
    } else if (srcHasImport && !srcHasExport && tgtHasExport && !tgtHasImport) {
      warnings.push('Energy-flow direction mismatch: source indicates import, output says export.');
    }
  } else if (tgtLang === 'ml') {
    const tgtHasExport = /കയറ്റുമതി|\bexport(?:ed|ing|s)?\b/i.test(restored);
    const tgtHasImport = /ഇറക്കുമതി|\bimport(?:ed|ing|s)?\b/i.test(restored);
    if (srcHasExport && !srcHasImport && tgtHasImport && !tgtHasExport) {
      warnings.push('Energy-flow direction mismatch: source indicates export, output says import.');
    } else if (srcHasImport && !srcHasExport && tgtHasExport && !tgtHasImport) {
      warnings.push('Energy-flow direction mismatch: source indicates import, output says export.');
    }
  } else if (tgtLang === 'hi') {
    const tgtHasExport = /निर्यात|\bexport(?:ed|ing|s)?\b/i.test(restored);
    const tgtHasImport = /आयात|\bimport(?:ed|ing|s)?\b/i.test(restored);
    if (srcHasExport && !srcHasImport && tgtHasImport && !tgtHasExport) {
      warnings.push('Energy-flow direction mismatch: source indicates export, output says import.');
    } else if (srcHasImport && !srcHasExport && tgtHasExport && !tgtHasImport) {
      warnings.push('Energy-flow direction mismatch: source indicates import, output says export.');
    }
  }

  const valid =
    missingTokens.length === 0 &&
    missingProtectedTerms.length === 0 &&
    alteredSigns.length === 0 &&
    warnings.length === 0;

  return {
    text: restored,
    integrity: {
      valid,
      missingTokens,
      missingProtectedTerms,
      alteredSigns,
      warnings,
      requiresReview: !valid,
    },
    sourceFallbackText: sourceText,
  };
}
