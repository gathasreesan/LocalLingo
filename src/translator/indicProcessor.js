// JS port of AI4Bharat IndicProcessor for offline IndicTrans2 inference.
// Handles script normalization, trivial tokenization/detokenization, and
// coordinated Unicode transliteration between Devanagari and Malayalam.

export const INDIC_LANG_TAGS = {
  en: 'eng_Latn',
  ml: 'mal_Mlym',
  hi: 'hin_Deva',
  ta: 'tam_Taml',
};

const SCRIPT_OFFSETS = {
  hi: 0x0900,
  ml: 0x0d00,
  ta: 0x0b80,
};

const INDIC_DIGITS = {
  '\u0966': '0', '\u0967': '1', '\u0968': '2', '\u0969': '3', '\u096a': '4',
  '\u096b': '5', '\u096c': '6', '\u096d': '7', '\u096e': '8', '\u096f': '9',
  '\u0d66': '0', '\u0d67': '1', '\u0d68': '2', '\u0d69': '3', '\u0d6a': '4',
  '\u0d6b': '5', '\u0d6c': '6', '\u0d6d': '7', '\u0d6e': '8', '\u0d6f': '9',
  '\u0be6': '0', '\u0be7': '1', '\u0be8': '2', '\u0be9': '3', '\u0bea': '4',
  '\u0beb': '5', '\u0bec': '6', '\u0bed': '7', '\u0bee': '8', '\u0bef': '9',
};

export function toIndicLangTag(lang) {
  return INDIC_LANG_TAGS[lang] || lang;
}

export function normalizeIndicDigits(text) {
  return String(text || '').replace(/[\u0966-\u096f\u0d66-\u0d6f\u0be6-\u0bef]/g, (ch) => INDIC_DIGITS[ch] ?? ch);
}

export function normalizeCommonPunctuation(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/[\uFEFF\uFFFE\u2060\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\u200B/g, ' ')
    .replace(/[`´‘‚’]/g, "'")
    .replace(/[„“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\.\.\./g, '...')
    .replace(/(\d)\s+%/g, '$1%')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMalayalamScript(text) {
  return text
    // Legacy Unicode 5.0 chillu sequences (consonant + virama + ZWJ) -> atomic chillu
    .replace(/\u0d23\u0d4d\u200d/g, '\u0d7a')
    .replace(/\u0d28\u0d4d\u200d/g, '\u0d7b')
    .replace(/\u0d30\u0d4d\u200d/g, '\u0d7c')
    .replace(/\u0d32\u0d4d\u200d/g, '\u0d7d')
    .replace(/\u0d33\u0d4d\u200d/g, '\u0d7e')
    .replace(/\u0d15\u0d4d\u200d/g, '\u0d7f')
    .replace(/[\u200C\u200D]/g, '')
    .replace(/\u0d64/g, '\u0964')
    .replace(/\u0d65/g, '\u0965')
    .replace(/\u0d46\u0d3e/g, '\u0d4a')
    .replace(/\u0d47\u0d3e/g, '\u0d4b')
    .replace(/\u0d46\u0d57/g, '\u0d4c')
    .replace(/\u0d57/g, '\u0d4c')
    .replace(/([\u0d00-\u0d7f]):/g, '$1\u0d03');
}

function correctTamilOffset(offset) {
  let next = offset;
  if (next >= 0x15 && next <= 0x28 && next !== 0x1c) {
    const rem = (next - 0x15) % 5;
    if (rem !== 0 && rem !== 4) {
      next = 0x15 + 5 * Math.floor((next - 0x15) / 5);
    }
  }
  if (next === 0x2b || next === 0x2c || next === 0x2d) next = 0x2a;
  if (next === 0x36) next = 0x37;
  return next;
}

/**
 * Rule-based coordinated Unicode transliteration among Brahmi-derived Indic scripts.
 */
export function transliterateScript(text, srcLang, tgtLang) {
  if (!text || srcLang === tgtLang || srcLang === 'en' || tgtLang === 'en') {
    return text;
  }
  const srcStart = SCRIPT_OFFSETS[srcLang];
  const tgtStart = SCRIPT_OFFSETS[tgtLang];
  if (srcStart === undefined || tgtStart === undefined) return text;

  const chars = new Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const offset = ch.charCodeAt(0) - srcStart;
    if (offset >= 0 && offset <= 0x6f && ch !== '\u0964' && ch !== '\u0965') {
      const mapped = tgtLang === 'ta' ? correctTamilOffset(offset) : offset;
      chars[i] = String.fromCharCode(tgtStart + mapped);
    } else {
      chars[i] = ch;
    }
  }
  return chars.join('');
}

function tokenizeIndicPunctuation(text) {
  return text
    .replace(/([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~\u0964\u0965])/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeEnglishPunctuation(text) {
  return text
    .replace(/([,;!?%)\]}])/g, ' $1 ')
    .replace(/([(\[{])/g, ' $1 ')
    .replace(/(\D)\.(?=\s|$)/g, '$1 .')
    .replace(/(\d)\.(?=\s|$)/g, '$1 .')
    .replace(/:(?=\s|$)/g, ' :')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Mirrors IndicProcessor.preprocess_batch for en, ml, and hi inputs.
 */
export function preprocessIndicTrans2(text, srcLang, tgtLang) {
  let normalized = normalizeIndicDigits(normalizeCommonPunctuation(text));

  if (srcLang === 'ml') {
    normalized = normalizeMalayalamScript(normalized);
  } else if (srcLang === 'hi') {
    normalized = normalized.replace(/[\u200C\u200D]/g, '').replace(/([\u0900-\u097f]):/g, '$1\u0903');
  }

  let prepared;
  if (srcLang === 'en') {
    prepared = tokenizeEnglishPunctuation(normalized);
  } else {
    const tokenized = tokenizeIndicPunctuation(normalized);
    prepared =
      srcLang === 'hi'
        ? tokenized
        : transliterateScript(tokenized, srcLang, 'hi').replace(/ \u094d /g, '\u094d');
  }

  return {
    srcTag: toIndicLangTag(srcLang),
    tgtTag: toIndicLangTag(tgtLang),
    normalized,
    prepared,
  };
}

/**
 * Mirrors indic_detokenize.trivial_detokenize_indic for Indic outputs.
 */
export function detokenizeIndicText(text) {
  let out = String(text || '');
  out = out.replace(/((?:\d+\s[,.:/]\s)+\d+)/g, (match) => match.replace(/\s+/g, ''));
  out = out.replace(/\s+([-/\\])\s+/g, '$1');
  out = out.replace(/\s+([!%)\]},.:;>?\u0964\u0965])/g, '$1');
  out = out.replace(/([#$(\[{<@])\s+/g, '$1');
  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Mirrors IndicProcessor.postprocess_batch for en, ml, and hi targets.
 */
export function postprocessIndicTrans2(rawDecoded, tgtLang) {
  if (tgtLang === 'en') {
    let out = String(rawDecoded || '')
      .replace(/\s+([,.;:!?%)\]])/g, '$1')
      .replace(/([(\[])\s+/g, '$1')
      .replace(/\s+'\s+/g, "'")
      .replace(/\s+'(s|re|ve|ll|d|t|m)\b/gi, "'$1")
      .replace(/\s+n't\b/gi, "n't")
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (out.endsWith('\u0964')) {
      out = `${out.slice(0, -1)}.`;
    }
    return out;
  }

  const transliterated =
    tgtLang === 'hi'
      ? String(rawDecoded || '')
      : transliterateScript(String(rawDecoded || ''), 'hi', tgtLang);
  let detok = detokenizeIndicText(transliterated);
  if (tgtLang === 'ml') {
    detok = detok.replace(/\u0964/g, '.');
  }
  return detok;
}
