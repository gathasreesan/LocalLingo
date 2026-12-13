export { createDictionaryStore, loadStarterDictionariesFromUrl, SUPPORTED_LOCALES, DOMAINS } from './dictionaries.js';
export { protectContent, createSentinelAllocator } from './protector.js';
export { applyDomainAndContext } from './disambiguator.js';
export { restoreAndValidate } from './validator.js';
export { detectDominantScript, validateSourceLanguageMatch } from './languageDetect.js';
export { matchGlossaryInSource, enforceBidirectionalGlossary } from './glossaryMatcher.js';
export { evaluateSemanticRisk } from './semanticRisk.js';

import { protectContent, createSentinelAllocator } from './protector.js';
import { applyDomainAndContext } from './disambiguator.js';
import { restoreAndValidate } from './validator.js';
import { enforceBidirectionalGlossary } from './glossaryMatcher.js';
import { evaluateSemanticRisk } from './semanticRisk.js';

/**
 * Runs full localization preprocessing: protects critical tokens, then applies
 * English-source domain glossary preferences and context-aware disambiguation.
 * For non-English sources (ml/hi), preserves natural lexical stems and enforces
 * bidirectional glossary concepts post-translation.
 */
export function localizePreprocess(
  text,
  {
    srcLang = 'en',
    tgtLang = 'ml',
    context = {},
    dictionaryStore = null,
    tokenPrefix = '',
    tokenSuffix = '',
    glossaryMasking = true,
  } = {}
) {
  const preserveExactTerms = dictionaryStore ? dictionaryStore.getPreserveExactTerms() : [];
  const protectedTerms = Array.isArray(context?.protectedTerms) ? context.protectedTerms : [];
  const allocateSentinel = createSentinelAllocator(text, {
    tokenPrefix,
    tokenSuffix,
    startId: 101,
  });

  const protectedResult = protectContent(text, {
    protectedTerms,
    preserveExactTerms,
    tokenPrefix,
    tokenSuffix,
    allocateSentinel,
  });

  if (!context?.enabled || srcLang !== 'en') {
    return {
      preparedText: protectedResult.maskedText,
      tokens: protectedResult.tokens,
      protectedItems: protectedResult.protectedItems,
      appliedTerms: [],
      disambiguations: [],
      warnings: [],
    };
  }

  const domainResult = applyDomainAndContext(protectedResult.maskedText, {
    srcLang,
    tgtLang,
    domain: context.domain || 'general',
    hint: context.hint || '',
    dictionaryStore,
    existingTokens: protectedResult.tokens,
    tokenPrefix,
    tokenSuffix,
    allocateSentinel,
    glossaryMasking,
  });

  return {
    preparedText: domainResult.text,
    tokens: [...protectedResult.tokens, ...domainResult.tokens],
    protectedItems: protectedResult.protectedItems,
    appliedTerms: domainResult.appliedTerms,
    disambiguations: domainResult.disambiguations,
    warnings: domainResult.warnings,
  };
}

/**
 * Restores protected content, applies bidirectional glossary/action repair,
 * validates structural integrity, and computes conservative semantic-risk flags.
 */
export function localizePostprocess({
  translatedText,
  sourceText,
  tokens = [],
  context = {},
  srcLang = 'en',
  tgtLang = 'ml',
  dictionaryStore = null,
  pivot = null,
  tokenPrefix = '',
  tokenSuffix = '',
} = {}) {
  const structuralResult = restoreAndValidate({
    translatedText,
    sourceText,
    tokens,
    protectedTerms: Array.isArray(context?.protectedTerms) ? context.protectedTerms : [],
    srcLang,
    tgtLang,
    tokenPrefix,
    tokenSuffix,
  });

  const glossaryResult = enforceBidirectionalGlossary(structuralResult.text, {
    sourceText,
    srcLang,
    tgtLang,
    dictionaryStore,
    domain: context?.domain || null,
  });

  const semantic = evaluateSemanticRisk({
    sourceText,
    translatedText: glossaryResult.text,
    srcLang,
    tgtLang,
    structuralIntegrity: structuralResult.integrity,
    unverifiedGlossaryTerms: glossaryResult.unverifiedTerms,
    pivot,
  });

  return {
    text: glossaryResult.text,
    integrity: structuralResult.integrity,
    semantic,
    repairedTerms: glossaryResult.repairedTerms,
    unverifiedTerms: glossaryResult.unverifiedTerms,
    matchedSourceTerms: glossaryResult.matchedSourceTerms,
    sourceFallbackText: structuralResult.sourceFallbackText,
  };
}

// Check the exact output without masking, restoring or repairing reviewer text.
export function validateTranslation({ sourceText, translatedText, srcLang, tgtLang,
  context, dictionaryStore, pivot, preserveExactTerms }) {
  const protectedTerms = context?.protectedTerms || [];
  const options = { protectedTerms, preserveExactTerms: preserveExactTerms || dictionaryStore?.getPreserveExactTerms() || [] };
  const expected = protectContent(sourceText, options).tokens;
  const actual = protectContent(translatedText, options).tokens;
  const required = [...new Set([...protectedTerms, ...expected.map(t => t.original)])];
  const { integrity } = restoreAndValidate({ sourceText, translatedText, srcLang, tgtLang, protectedTerms: required });
  if (!translatedText.trim()) integrity.warnings.push('Translation is empty.');
  const counts = new Map();
  for (const { original } of expected) counts.set(original, (counts.get(original) || 0) + 1);
  for (const { original, category } of actual) {
    if (counts.has(original) || category === 'placeholder') {
      counts.set(original, (counts.get(original) || 0) - 1);
    }
  }
  for (const [item, count] of counts) {
    if (!count || integrity.missingProtectedTerms.includes(item)) continue;
    integrity.missingProtectedTerms.push(item);
    integrity.warnings.push('Protected value missing, altered or repeated: ' + item);
  }
  integrity.valid = integrity.warnings.length === 0;
  integrity.requiresReview = !integrity.valid;
  const { unverifiedTerms } = enforceBidirectionalGlossary(translatedText, {
    sourceText, srcLang, tgtLang, dictionaryStore, domain: context?.domain, repair: false,
  });
  const semantic = evaluateSemanticRisk({ sourceText, translatedText, srcLang, tgtLang,
    structuralIntegrity: integrity, unverifiedGlossaryTerms: unverifiedTerms, pivot });
  return { integrity, semantic };
}
