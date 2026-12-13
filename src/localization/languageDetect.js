const SCRIPT_RANGES = {
  en: /[A-Za-z]/g,
  ml: /[\u0D00-\u0D7F]/g,
  hi: /[\u0900-\u097F]/g,
};

function stripNonLinguisticTokens(text) {
  return String(text || '')
    .replace(/\{\{[a-zA-Z0-9_.-]+\}\}/g, ' ')
    .replace(/\bhttps?:\/\/[^\s<>()]+/gi, ' ')
    .replace(/\b[A-Z]{2,}(?:-[A-Z0-9]+)+\b/g, ' ')
    .replace(/\b(?:kWp|kWh|kW|MWh|MW|kVA|VA|Hz|SOC|MPPT|DC|AC|INR|AUD|USD|EUR|AM|PM)\b/g, ' ');
}

export function detectDominantScript(text) {
  const cleaned = stripNonLinguisticTokens(text);
  const counts = {
    en: (cleaned.match(SCRIPT_RANGES.en) || []).length,
    ml: (cleaned.match(SCRIPT_RANGES.ml) || []).length,
    hi: (cleaned.match(SCRIPT_RANGES.hi) || []).length,
  };

  const total = counts.en + counts.ml + counts.hi;
  if (total === 0) {
    return { detected: null, counts, confident: false };
  }

  let best = 'en';
  if (counts.ml > counts[best]) best = 'ml';
  if (counts.hi > counts[best]) best = 'hi';

  const ratio = counts[best] / total;
  return {
    detected: best,
    counts,
    confident: counts[best] >= 3 && ratio >= 0.65,
  };
}

/**
 * Validates that input text script matches the selected source language,
 * preventing incorrect model routing (e.g. Malayalam text sent to hi-en).
 */
export function validateSourceLanguageMatch(text, srcLang) {
  const detection = detectDominantScript(text);
  if (!detection.confident || !detection.detected) {
    return { valid: true, detected: detection.detected, counts: detection.counts };
  }

  if (detection.detected !== srcLang) {
    const names = { en: 'English (Latin)', ml: 'Malayalam', hi: 'Hindi (Devanagari)' };
    return {
      valid: false,
      detected: detection.detected,
      counts: detection.counts,
      message: `Source language mismatch: detected ${names[detection.detected] || detection.detected} script, but selected source language is "${srcLang}". Switch source language to "${detection.detected}".`,
    };
  }

  return { valid: true, detected: detection.detected, counts: detection.counts };
}
