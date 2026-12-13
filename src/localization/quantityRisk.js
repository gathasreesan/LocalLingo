import { NEGATION_PATTERNS } from './validator.js';

// Only compare observable cues near the same quantity. Unknown phrasing is
// a reason to check the translation, never evidence that the numbers agree.
const VALUE = /[+-]?\d+(?:[.,]\d+)?\s*(?:%|percentage points?|percent(?:age)?\b|प्रतिशत अंक|प्रतिशत|ശതമാന പോയിന്റ്|ശതമാനം|kWh|kWp|kW|MW|Wh|Ah|V|W|A|°C)(?![a-z])|(?<![\p{L}\d:.-])\d+(?:[.,]\d+)?(?![\p{L}\d:.-])/giu;
const UP = /\b(?:increas\w*|ris(?:e|es|ing)|rose|risen|rais\w*|grew|grow\w*|gain\w*|up(?=\s+by))\b|बढ़|बढ|वृद्धि|इजाफ|വർധ|വർദ്ധ|ഉയർ|ഉയര|കൂട്ട|കൂടി|കൂടു/i;
const DOWN = /\b(?:decreas\w*|drop\w*|fell|fall\w*|reduc\w*|declin\w*|lower(?:ed|ing|s)?|down|less|fewer)\b|घट|गिर|कमी|(?<![\p{L}\p{M}])कम(?![\p{L}\p{M}])|कटा|കുറ[യഞവക]|കുറച്ച|കുറയ്ക്ക|താഴ്ന്ന/iu;

function bound(left, right) {
  if (/\b(?:at least|minimum|min|no less than|not (?:(?:be |go |fall |drop )?below|(?:be )?less than))\b|कम से कम|न्यूनतम|കുറഞ്ഞത്|കുറഞ്ഞപക്ഷം|ചുരുങ്ങിയത്|>=|≥/i.test(left) ||
      /^(?:या अधिक|से कम (?:नहीं|न\s)|അല്ലെങ്കിൽ കൂടുതൽ|മുതൽ മുകളിലേക്ക്|or (?:more|higher))/i.test(right)) return '>=';
  if (/\b(?:at most|maximum|max|no more than|not (?:(?:be )?more than|(?:go |rise |be )?above|exceed)|up to)\b|अधिकतम|ज्यादा से ज्यादा|अधिक से अधिक|ज़्यादा से ज़्यादा|പരമാവധി|<=|≤/i.test(left) ||
      /^(?:या कम|से (?:अधिक|ज्यादा|ज़्यादा) (?:नहीं|न\s)|കവിയരുത്|അല്ലെങ്കിൽ കുറവ്|or (?:less|lower))/i.test(right)) return '<=';
  if (/\b(?:below|under|less than|lower than)\b|</i.test(left) ||
      /^(?:से (?:कम|नीचे)|के नीचे|(?:ൽ|ത്തിൽ|ത്തിനും|ത്തിൽ നിന്നും)?\s*താഴെ|(?:ൽ|ത്തിൽ|യിൽ)\s*കുറവ)/.test(right)) return '<';
  if (/\b(?:above|over|greater than|higher than|more than|exceed\w*)\b|>/i.test(left) ||
      /^(?:से (?:अधिक|ऊपर|ज्यादा|ज़्यादा)|के ऊपर|(?:ൽ|ത്തിൽ)?\s*(?:മുകളി|കൂടുതല))/.test(right)) return '>';
  return '';
}

function quantityRole(left, right, direction, lang) {
  if (/\bfrom$/i.test(left) || /^(?:से\s+(?:घट|बढ़|गिर)|മുതൽ|ൽ\s*നിന്ന്)/.test(right)) return 'starting value';
  if (/\b(?:to|target(?: of)?)$|(?:घट|बढ़|गिर)\s*कर$|लक्ष्य$/i.test(left) ||
      /^(?:तक|हो ग|ആയി(?:\s|$)|ലേക്ക്|ത്തിലേക്ക്|ത്തേക്ക്|വരെ|ത്തിൽ എത്തി)/.test(right)) return 'target';
  if (!direction) return '';
  if (/\bat$/i.test(left) || /^पर(?:\s|$)/.test(right)) return 'target';
  if (lang === 'en' && /\b(?:is|was|remains?)$/i.test(left)) return '';
  return 'change';
}

function quantities(text, lang) {
  const facts = [];
  for (const clause of text.split(/[.!?।;,\n](?!\d)|\s+(?:and|but|और|लेकिन|എന്നാൽ)\s+/iu)) {
    const values = Array.from(clause.matchAll(VALUE));
    const isRange = values.length === 2 && /\bfrom\b|से\s+(?:घट|बढ़|गिर|\d)|നിന്ന്/i.test(clause);
    for (const [i, match] of values.entries()) {
      const prev = values[i - 1];
      const left = clause.slice(prev ? prev.index + prev[0].length : 0, match.index).trim().replace(/\s+/g, ' ');
      const right = clause.slice(match.index + match[0].length, values[i+1]?.index).trim().replace(/^[-–]\s*/, '').replace(/\s+/g, ' ');
      const limit = bound(left, right);
      const words = isRange ? clause : left + ' ' + right;
      const up = UP.test(words);
      const down = DOWN.test(words);
      const direction = up === down || limit ? '' : up ? 'increase' : 'decrease';
      const role = limit || (isRange && i === 0 ? 'starting value' : quantityRole(left, right, direction, lang));
      if (!limit && !direction && /^\d+(?:[.,]\d+)?$/.test(match[0])) continue;
      const key = match[0].replace(/percentage points?|प्रतिशत अंक|ശതമാന പോയിന്റ്/i, 'pp')
        .replace(/percent(?:age)?|प्रतिशत|ശതമാനം/i, '%').replace(/\s+/g, '');
      const negated = NEGATION_PATTERNS[lang]?.test(clause);
      facts.push({ key, role, limit, direction, negated });
    }
  }
  return facts;
}

const BATTERY = /battery|batteries|\bSOC\b|बैटरी|ബാറ്ററി/i;
const CHARGE = /(?<!state of )\bcharg(?:e|ed|ing)\b|(?<!डिस्?)चार्ज|(?<!ഡിസ്)ചാർജ്/i;
const DISCHARGE = /\bdischarg\w*|डिस्?चार्ज|ഡിസ്ചാർജ്/i;
const EXPORT = /\bexport\w*|(?:feed|send|supply)\w* (?:power |energy )?(?:to|into) (?:the )?grid|निर्यात|ग्रिड (?:को|में) बिजली (?:दें|भेज)|കയറ്റുമതി|ഗ്രിഡിലേക്ക്/i;
const IMPORT = /\bimport\w*|(?:draw|take|receive)\w* (?:power |energy )?from (?:the )?grid|आयात|ग्रिड से बिजली|ഇറക്കുമതി|ഗ്രിഡിൽ നിന്ന്/i;

export function checkQuantityRisk(src, out, srcLang, tgtLang, escalate) {
  const source = quantities(src, srcLang);
  const target = quantities(out, tgtLang);
  const matchedDirections = new Set();
  for (const a of source) {
    const index = target.findIndex(b => b.key === a.key);
    if (index < 0) {
      if (a.role) escalate('medium', 'Check the value and unit for ' + a.key + '.');
      continue;
    }
    const [b] = target.splice(index, 1);
    if (a.direction && a.direction === b.direction) matchedDirections.add(a.direction);
    if (a.role && a.negated !== b.negated) {
      escalate('high', 'Check negation or prohibition for ' + a.key + '.');
    }
    if (a.limit || b.limit) {
      if (a.limit !== b.limit) {
        const reversed = a.limit && b.limit && a.limit[0] !== b.limit[0];
        escalate(reversed ? 'high' : 'medium', (reversed ? 'Threshold reversal' : 'Verify threshold') +
          ' for ' + a.key + ' (' + (a.limit || 'unspecified') + ' → ' + (b.limit || 'unspecified') + ').');
      }
    } else {
      if (a.role !== b.role) {
        escalate('medium', 'Check change amount (by) versus target (to) for ' + a.key + ' (' +
          (a.role || 'unclear') + ' → ' + (b.role || 'unclear') + ').');
      }
      if (a.direction && a.direction !== b.direction && a.role !== 'starting value') {
        escalate(b.direction ? 'high' : 'medium', 'Check ' + a.direction + ' versus ' + (b.direction || 'unclear direction') + ' for ' + a.key + '.');
      }
    }
  }

  const battery = BATTERY.test(src);
  const flow = /\bgrid\b|ग्रिड|ഗ്രിഡ്|ഗ്രിഡി/i.test(src);
  for (const [active, forward, reverse, label] of [
    [battery, CHARGE, DISCHARGE, 'battery charging versus discharging'],
    [flow, EXPORT, IMPORT, 'grid export versus import'],
  ]) {
    if (!active || forward.test(src) === reverse.test(src)) continue;
    const expected = forward.test(src) ? forward : reverse;
    const opposite = expected === forward ? reverse : forward;
    if (!expected.test(out)) escalate(opposite.test(out) ? 'high' : 'medium', 'Check ' + label + '.');
  }
  if (!source.some(a => a.role) && (battery || flow || /solar|inverter|सौर|इन्वर्टर|സൗര|ഇൻവെർട്ടർ/i.test(src)) &&
      NEGATION_PATTERNS[srcLang]?.test(src) !== NEGATION_PATTERNS[tgtLang]?.test(out)) {
    escalate('high', 'Check negation or prohibition around the value or technical action.');
  }
  return matchedDirections;
}
