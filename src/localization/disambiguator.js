import { createSentinelAllocator } from './protector.js';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ENGLISH_SENSE_REWRITES = {
  string: {
    solar: {
      rewrite: 'PV module string',
      skipIfPrecededBy: /\b(?:solar|pv|module|array)\s+$/i,
      sense: 'series-connected PV modules',
    },
    sewing: {
      rewrite: 'thread cord',
      skipIfPrecededBy: /\b(?:thread|sewing|cotton)\s+$/i,
      sense: 'thread or cord',
    },
  },
  plant: {
    solar: {
      rewrite: 'solar power plant',
      skipIfPrecededBy: /\b(?:solar|power|pv)\s+$/i,
      sense: 'power generation installation',
    },
  },
  charge: {
    battery_management: {
      rewrite: 'battery charge',
      skipIfPrecededBy: /\b(?:battery|state\s+of)\s+$/i,
      sense: 'battery charging or state of charge',
    },
    billing: {
      rewrite: 'service fee',
      skipIfPrecededBy: /\b(?:service|fee)\s+$/i,
      sense: 'fee or financial amount',
    },
  },
  export: {
    solar: {
      rewrite: 'grid electricity export',
      skipIfPrecededBy: /\b(?:grid|power|electricity)\s+$/i,
      sense: 'electricity supplied to grid',
    },
  },
  trip: {
    solar: {
      rewrite: 'electrical circuit trip',
      skipIfPrecededBy: /\b(?:circuit|breaker|electrical)\s+$/i,
      sense: 'protective electrical interruption',
    },
  },
  generation: {
    solar: {
      rewrite: 'electricity generation',
      skipIfPrecededBy: /\b(?:electricity|energy|power|solar)\s+$/i,
      sense: 'electrical energy production',
    },
  },
  cell: {
    battery_management: {
      rewrite: 'battery cell',
      skipIfPrecededBy: /\b(?:battery|solar|pv)\s+$/i,
      sense: 'electrochemical unit',
    },
  },
};

function resolveSenseKey(domain, hint = '') {
  if (domain === 'general' && /sew|thread|needle|fabric|stitch/i.test(hint)) {
    return 'sewing';
  }
  return domain;
}

/**
 * Applies domain-specific preferred glossary translations (via protected slots)
 * and context-aware source disambiguation when context mode is enabled.
 * Never mutates already-protected placeholder tokens.
 */
export function applyDomainAndContext(
  maskedText,
  {
    srcLang = 'en',
    tgtLang = 'ml',
    domain = 'general',
    hint = '',
    dictionaryStore = null,
    existingTokens = [],
    tokenPrefix = '',
    tokenSuffix = '',
    allocateSentinel = null,
    glossaryMasking = true,
  } = {}
) {
  const warnings = [];
  const appliedTerms = [];
  const disambiguations = [];
  const extraTokens = [];

  if (typeof maskedText !== 'string' || !maskedText.length) {
    return { text: maskedText || '', tokens: [], appliedTerms, disambiguations, warnings };
  }

  const nextSentinel =
    allocateSentinel ||
    createSentinelAllocator(maskedText, { tokenPrefix, tokenSuffix, startId: 201 });

  let working = maskedText;
  const protectedPlaceholders = existingTokens.map((t) => escapeRegex(t.placeholder));
  const placeholderGuardRe = protectedPlaceholders.length
    ? new RegExp(`(${protectedPlaceholders.join('|')})`, 'g')
    : null;

  function transformUnmaskedSegments(fn) {
    if (!placeholderGuardRe) {
      working = fn(working);
      return;
    }
    const parts = working.split(placeholderGuardRe);
    for (let i = 0; i < parts.length; i += 1) {
      if (i % 2 === 1) continue; // skip existing protected placeholders
      parts[i] = fn(parts[i]);
    }
    working = parts.join('');
  }

  // 1. Apply domain-specific preferred glossary translations (longest match first)
  if (dictionaryStore && glossaryMasking) {
    const terms = dictionaryStore.getGlossaryTerms({ domain, includeGeneral: false });
    for (const entry of terms) {
      const preferred = entry.preferredTranslations?.[tgtLang];
      if (!preferred || typeof preferred !== 'string' || !preferred.trim()) continue;
      const termRe = new RegExp(`\\b${escapeRegex(entry.term)}\\b`, 'gi');
      transformUnmaskedSegments((segment) =>
        segment.replace(termRe, (matched) => {
          const { id, placeholder } = nextSentinel();
          extraTokens.push({
            id,
            placeholder,
            original: matched,
            targetOverride: preferred.trim(),
            category: 'glossaryTerm',
            tokenPrefix,
            tokenSuffix,
          });
          appliedTerms.push({
            term: entry.term,
            matched,
            translation: preferred.trim(),
            domain,
          });
          return placeholder;
        })
      );
      if (extraTokens.length) {
        protectedPlaceholders.push(
          ...extraTokens.map((t) => escapeRegex(t.placeholder))
        );
      }
    }
  }

  // 2. Context-aware disambiguation for English source text
  if (srcLang === 'en') {
    const senseKey = resolveSenseKey(domain, hint);
    const ambiguousList = dictionaryStore
      ? dictionaryStore.getAmbiguousTerms()
      : Object.keys(ENGLISH_SENSE_REWRITES);

    for (const term of ambiguousList) {
      const rules = ENGLISH_SENSE_REWRITES[term];
      const termRe = new RegExp(`\\b${escapeRegex(term)}\\b`, 'gi');
      let foundInText = false;

      const senseRule = rules?.[senseKey];
      if (senseRule) {
        transformUnmaskedSegments((segment) =>
          segment.replace(termRe, (matched, offset, fullStr) => {
            foundInText = true;
            const before = fullStr.slice(0, offset);
            if (senseRule.skipIfPrecededBy?.test(before)) {
              return matched;
            }
            disambiguations.push({
              term,
              domain,
              hint,
              sense: senseRule.sense,
              rewrittenTo: senseRule.rewrite,
            });
            return senseRule.rewrite;
          })
        );
      } else {
        const currentGuard = protectedPlaceholders.length
          ? new RegExp(`(${protectedPlaceholders.join('|')})`, 'g')
          : null;
        const parts = currentGuard ? working.split(currentGuard) : [working];
        for (let i = 0; i < parts.length; i += 1) {
          if (currentGuard && i % 2 === 1) continue;
          if (termRe.test(parts[i])) {
            foundInText = true;
            break;
          }
        }
        if (foundInText && domain === 'general' && !hint) {
          warnings.push(`Ambiguous term "${term}" encountered under general context without sense hint; kept neutral.`);
        }
      }
    }
  }

  return {
    text: working,
    tokens: extraTokens,
    appliedTerms,
    disambiguations,
    warnings,
  };
}
