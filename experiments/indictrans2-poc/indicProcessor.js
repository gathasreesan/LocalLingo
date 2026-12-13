// Minimal JS port of AI4Bharat IndicProcessor for offline browser IndicTrans2 PoC.
// Supports Malayalam (mal_Mlym), Hindi (hin_Deva), and English (eng_Latn)
// normalization, trivial tokenization, script unification to Devanagari,
// placeholder protection, and postprocessing.

const SCRIPT_OFFSETS = {
  hin_Deva: 0x0900,
  mal_Mlym: 0x0d00,
};

const DIGIT_MAP = {
  // Devanagari 0-9
  '\u0966': '0', '\u0967': '1', '\u0968': '2', '\u0969': '3', '\u096a': '4',
  '\u096b': '5', '\u096c': '6', '\u096d': '7', '\u096e': '8', '\u096f': '9',
  // Malayalam 0-9
  '\u0d66': '0', '\u0d67': '1', '\u0d68': '2', '\u0d69': '3', '\u0d6a': '4',
  '\u0d6b': '5', '\u0d6c': '6', '\u0d6d': '7', '\u0d6e': '8', '\u0d6f': '9',
};

function normalizeDigits(text) {
  return text.replace(/[\u0966-\u096f\u0d66-\u0d6f]/g, (ch) => DIGIT_MAP[ch] ?? ch);
}

function normalizePunctuation(text) {
  return text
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

function normalizeMalayalam(text) {
  let out = text
    // Legacy Unicode 5.0 chillu encoding (consonant + virama + ZWJ) -> atomic chillus
    .replace(/\u0d23\u0d4d\u200d/g, '\u0d7a')
    .replace(/\u0d28\u0d4d\u200d/g, '\u0d7b')
    .replace(/\u0d30\u0d4d\u200d/g, '\u0d7c')
    .replace(/\u0d32\u0d4d\u200d/g, '\u0d7d')
    .replace(/\u0d33\u0d4d\u200d/g, '\u0d7e')
    .replace(/\u0d15\u0d4d\u200d/g, '\u0d7f')
    // Strip ZWNJ / ZWJ
    .replace(/[\u200C\u200D]/g, '')
    // Script danda -> generic Devanagari danda
    .replace(/\u0d64/g, '\u0964')
    .replace(/\u0d65/g, '\u0965')
    // Canonicalize split dependent vowels
    .replace(/\u0d46\u0d3e/g, '\u0d4a')
    .replace(/\u0d47\u0d3e/g, '\u0d4b')
    .replace(/\u0d46\u0d57/g, '\u0d4c')
    .replace(/\u0d57/g, '\u0d4c');

  // Script visarga if preceded by Malayalam char
  out = out.replace(/([\u0d00-\u0d7f]):/g, '$1\u0d03');
  return out;
}

function normalizeHindi(text) {
  return text
    .replace(/[\u200C\u200D]/g, '')
    .replace(/([\u0900-\u097f]):/g, '$1\u0903');
}

function trivialIndicTokenize(text) {
  // Separate trailing/leading punctuation (mirroring indicnlp trivial_tokenize_indic)
  const tokPat = /([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~\u0964\u0965])/g;
  return text
    .replace(tokPat, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function transliterateIndicToDevanagari(text, srcLang) {
  if (srcLang === 'hin_Deva' || srcLang === 'eng_Latn') return text;
  const srcStart = SCRIPT_OFFSETS[srcLang];
  const tgtStart = SCRIPT_OFFSETS.hin_Deva;
  if (srcStart === undefined) return text;

  const chars = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = ch.charCodeAt(0);
    const offset = code - srcStart;
    if (offset >= 0 && offset <= 0x6f && ch !== '\u0964' && ch !== '\u0965') {
      chars.push(String.fromCharCode(tgtStart + offset));
    } else {
      chars.push(ch);
    }
  }
  return chars.join('').replace(/ \u094d /g, '\u094d');
}

export function preprocessIndicTrans2(text, srcLang = 'mal_Mlym', tgtLang = 'eng_Latn') {
  let normalized = normalizeDigits(normalizePunctuation(text));

  if (srcLang === 'mal_Mlym') {
    normalized = normalizeMalayalam(normalized);
  } else if (srcLang === 'hin_Deva') {
    normalized = normalizeHindi(normalized);
  }

  let prepared = normalized;
  if (srcLang !== 'eng_Latn') {
    const tokenized = trivialIndicTokenize(normalized);
    prepared = transliterateIndicToDevanagari(tokenized, srcLang);
  }

  return {
    normalized,
    prepared,
    srcLang,
    tgtLang,
  };
}

export function postprocessIndicTrans2(rawDecoded, tgtLang = 'eng_Latn') {
  let out = String(rawDecoded || '')
    .replace(/\s+([,.;:!?%)\]])/g, '$1')
    .replace(/([(\[])\s+/g, '$1')
    .replace(/\s+'\s+/g, "'")
    .replace(/\s+'(s|re|ve|ll|d|t|m)\b/gi, "'$1")
    .replace(/\s+n't\b/gi, "n't")
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (tgtLang === 'eng_Latn' && out.endsWith('\u0964')) {
    out = `${out.slice(0, -1)}.`;
  }
  return out;
}
