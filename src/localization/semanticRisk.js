import { checkQuantityRisk } from './quantityRisk.js';

const ACTION_PATTERNS = {
  disconnect: {
    en: /\b(?:disconnect(?:ed|ing|s)?|unplug(?:ged|ging|s)?|isolate(?:d|s)?|cut\s+off)\b/i,
    ml: /(?:വിച്ഛേദിക്ക|വിഛേദിക്ക|വേർപെടുത്ത)/,
    hi: /(?:डिस्कनेक्ट|अलग\s+कर|हटाएं)/,
  },
  connect: {
    en: /\b(?<!dis)connect(?:ed|ing|s)?\b|\breconnect(?:ed|ing|s)?\b/i,
    ml: /(?:ബന്ധിപ്പിക്ക|ഘടിപ്പിക്ക)/,
    hi: /(?<!डिस)कनेक्ट|जोड़ें|जोड़ना/,
  },
  deploy_drift: {
    ml: /(?:വിന്യസിക്ക)/,
  },
};

const THRESHOLD_PATTERNS = {
  below: {
    en: /\b(?:below|under|less\s+than|lower\s+than|drop(?:s|ped)?\s+below|fall(?:s)?\s+below|decreas(?:e|es|ed)|reduc(?:e|es|ed))\b/i,
    ml: /(?:താഴെ|കുറവ|കുറയ|വീഴ)/,
    hi: /(?:(?<!कम\s)से\s+कम|नीचे|कम\s+हो|कम\s+कर|गिर)/,
  },
  above: {
    en: /\b(?:above|over|greater\s+than|more\s+than|higher\s+than|exceed(?:s|ed)?|ris(?:e|es)\s+above|increas(?:e|es|ed))\b/i,
    ml: /(?:മുകളിൽ|മുകളില|കൂടുതല|കൂട|ഉയര)/,
    hi: /(?:से\s+अधिक|से\s+ज्यादा|ऊपर|बढ़)/,
  },
};

const CONDITIONS = {
  en: /\b(?:if|unless|provided that|when|as long as)\b/i,
  hi: /(?:यदि|अगर|जब|बशर्ते|होने पर|स्थिति में|तो ही)/,
  ml: /(?:എങ്കിൽ|ങ്കിൽ|ആയാൽ|യാൽ|ന്നാൽ|മ്പോൾ|പക്ഷം|മാത്രമേ|മാത്രം|ല്ലെങ്കിൽ)/,
};

const SAFETY_CRITICAL_RE =
  /\b(?:disconnect|connect|fault|alarm|trip|overvoltage|insulation|grid\s+export|grid\s+import|do\s+not|must\s+not|never|below|above)\b|വിച്ഛേദ|ബന്ധിപ്പിക്ക|അരുത്|പാടില്ല|താഴെ|മുകളിൽ|മുകളില|കയറ്റുമതി|ഇറക്കുമതി|डिस्कनेक्ट|कनेक्ट|अलार्म|निर्यात|आयात|(?<![\u0900-\u097F])(?:नहीं|मत|न)(?![\u0900-\u097F])/i;

/**
 * Evaluates semantic safety risks independently from structural token integrity.
 * Structural validity (all tokens/numbers preserved) NEVER implies semantic correctness.
 */
export function evaluateSemanticRisk({
  sourceText,
  translatedText,
  srcLang,
  tgtLang,
  structuralIntegrity,
  unverifiedGlossaryTerms = [],
  pivot = null,
} = {}) {
  const src = String(sourceText || '');
  const out = String(translatedText || '');
  const riskWarnings = [];
  let level = 'low';

  function escalate(targetLevel, reason) {
    if (reason) riskWarnings.push(reason);
    const rank = { low: 0, medium: 1, high: 2 };
    if (rank[targetLevel] > rank[level]) {
      level = targetLevel;
    }
  }

  // 1. Structural failures automatically imply high review risk
  if (structuralIntegrity && !structuralIntegrity.valid) {
    escalate('high', 'Structural integrity check failed.');
  }

  // 2. Action polarity check (disconnect vs connect vs MarianMT "deploy" drift)
  const srcDisconnect = ACTION_PATTERNS.disconnect[srcLang]?.test(src);
  const srcConnect = ACTION_PATTERNS.connect[srcLang]?.test(src);
  const outDisconnect = ACTION_PATTERNS.disconnect[tgtLang]?.test(out);
  const outConnect = ACTION_PATTERNS.connect[tgtLang]?.test(out);
  const outDeployDrift = tgtLang === 'ml' && ACTION_PATTERNS.deploy_drift.ml.test(out);

  if (srcDisconnect && !srcConnect) {
    if (outDeployDrift) {
      escalate('high', 'Action mistranslation: "disconnect" rendered as deploy ("വിന്യസിക്ക...").');
    } else if (outConnect && !outDisconnect) {
      escalate('high', 'Action reversal: source specifies disconnect, output says connect.');
    } else if (!outDisconnect) {
      escalate('high', 'Disconnect action could not be verified in translated output.');
    }
  } else if (srcConnect && !srcDisconnect) {
    if (outDisconnect && !outConnect) {
      escalate('high', 'Action reversal: source specifies connect, output says disconnect.');
    } else if (!outConnect) {
      escalate('high', 'Connect action could not be verified in translated output.');
    }
  }

  if (CONDITIONS[srcLang]?.test(src) && !CONDITIONS[tgtLang]?.test(out)) {
    escalate('medium', 'Conditional wording could not be verified. Check which circumstances apply.');
  }

  const directions = checkQuantityRisk(src, out, srcLang, tgtLang, escalate);

  // 3. Threshold comparison direction check (below vs above)
  const srcBelow = THRESHOLD_PATTERNS.below[srcLang]?.test(src);
  const srcAbove = THRESHOLD_PATTERNS.above[srcLang]?.test(src);
  const outBelow = THRESHOLD_PATTERNS.below[tgtLang]?.test(out);
  const outAbove = THRESHOLD_PATTERNS.above[tgtLang]?.test(out);

  if (srcBelow && !srcAbove) {
    if (outAbove && !outBelow) {
      escalate('high', 'Threshold reversal: source specifies below/less than, output says above/greater than.');
    } else if (!outBelow && !directions.has('decrease')) {
      escalate('medium', 'Threshold comparison ("below/less than") unverified in translated output.');
    }
  } else if (srcAbove && !srcBelow) {
    if (outBelow && !outAbove) {
      escalate('high', 'Threshold reversal: source specifies above/greater than, output says below/less than.');
    } else if (!outAbove && !directions.has('increase')) {
      escalate('medium', 'Threshold comparison ("above/greater than") unverified in translated output.');
    }
  }

  // 4. Unverified technical glossary terms
  if (unverifiedGlossaryTerms.length > 0) {
    const names = unverifiedGlossaryTerms.map((u) => u.canonicalTerm).join(', ');
    escalate('high', `Technical glossary term(s) unverified in output: ${names}.`);
  }

  // 5. Conservative human-review policy for safety-critical or two-hop pivot translations
  const isSafetyCritical = SAFETY_CRITICAL_RE.test(src);
  const advisories = [];
  if (isSafetyCritical) advisories.push('Safety-sensitive content. Verify wording before field use.');
  if (pivot) advisories.push('Two-hop translation via ' + pivot + '. Verify meaning and terminology.');
  const requiresReview = level !== 'low' || advisories.length > 0;

  return {
    semanticRisk: level,
    requiresReview,
    isSafetyCritical,
    advisories,
    reviewReasons: Array.from(new Set(riskWarnings)),
  };
}
