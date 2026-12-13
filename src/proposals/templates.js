import { proposalLabels } from '../localization/regionalTerms.js';
import { validateTranslation } from '../localization/index.js';

function proposalLabel(text, locale, glossary) {
  const index = ['ml', 'hi'].indexOf(locale);
  if (index < 0) return null;
  function lookup(label) {
    const key = label.trim().toLowerCase();
    if (!Object.hasOwn(proposalLabels, key)) return null;
    return glossary.get(key)?.trim() || proposalLabels[key][index];
  }

  const heading = lookup(text);
  if (heading) return heading;
  // Only handle complete label/value pairs. Leave free prose to the model.
  const pairs = [];
  for (const part of text.split(/(?<=\.)\s+/)) {
    const match = part.match(/^([^:{}]+?):?\s+(\{\{[a-zA-Z0-9_.-]+\}\})(\.?)$/);
    const label = match && lookup(match[1]);
    if (!label) return null;
    pairs.push(label + ': ' + match[2] + match[3]);
  }
  return pairs.join(' ');
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function variantKey(templateId, schemaVersion, locale) {
  return `${templateId}::v${schemaVersion}::${locale}`;
}

export function extractPlaceholders(text) {
  if (typeof text !== 'string') return [];
  return text.match(/\{\{[a-zA-Z0-9_.-]+\}\}/g) || [];
}

function samePlaceholderMultiset(sourceText, translatedText) {
  const expected = extractPlaceholders(sourceText);
  const actual = extractPlaceholders(translatedText);
  const missing = [];
  const remainingActual = [...actual];

  for (const ph of expected) {
    const idx = remainingActual.indexOf(ph);
    if (idx === -1) {
      missing.push(ph);
    } else {
      remainingActual.splice(idx, 1);
    }
  }
  return { missing, extra: remainingActual };
}

export function validateTemplateVariant(variant, sourceTemplate = null) {
  const errors = [];
  const missingPlaceholders = [];
  const extraPlaceholders = [];

  if (!variant?.templateId || !variant?.schemaVersion || !variant?.locale) {
    errors.push('Variant must include templateId, schemaVersion, and locale.');
  }
  if (!variant?.translatedTitle || !String(variant.translatedTitle).trim()) {
    errors.push('Translated title must be non-empty.');
  }

  const findings = [];
  function check(field, sourceText, translatedText) {
    if (!sourceText || !translatedText) return;
    const { integrity, semantic } = validateTranslation({
      sourceText, translatedText, srcLang: variant.sourceLocale || 'en', tgtLang: variant.locale,
      preserveExactTerms: ['kW', 'kWp', 'kWh', ...(variant.preserveExactTerms || [])],
      context: { ...variant.context, protectedTerms: (variant.context?.protectedTerms || [])
        .filter(term => sourceText.includes(term)) },
    });
    errors.push(...integrity.warnings.map(w => field + ': ' + w));
    if (semantic.requiresReview && (variant.sourceLocale !== variant.locale || sourceText !== translatedText)) findings.push({ field, semantic });
  }
  check('title', sourceTemplate?.title ?? variant.sourceTitle, variant.translatedTitle);
  if (sourceTemplate && (sourceTemplate.templateId !== variant.templateId ||
      sourceTemplate.title !== variant.sourceTitle ||
      sourceTemplate.sourceLocale !== variant.sourceLocale ||
      sourceTemplate.schemaVersion !== variant.schemaVersion ||
      JSON.stringify(sourceTemplate.variables || {}) !== JSON.stringify(variant.variables) ||
      sourceTemplate.blocks.length !== variant.blocks.length ||
      new Set(variant.blocks.map(b => b.id)).size !== variant.blocks.length)) errors.push('Source template changed.');
  const sourceBlocksById = new Map(
    (sourceTemplate?.blocks || []).map((b) => [b.id, b])
  );

  for (const block of variant?.blocks || []) {
    const srcBlock = sourceBlocksById.get(block.id);
    if (sourceTemplate && (!srcBlock || srcBlock.type !== block.type || srcBlock.sourceText !== block.sourceText)) {
      errors.push('Source block changed: ' + block.id);
    }
    if (srcBlock && (srcBlock.repeatFrom !== block.repeatFrom ||
        JSON.stringify(srcBlock.labels) !== JSON.stringify(block.labels) ||
        JSON.stringify(srcBlock.visibleWhen) !== JSON.stringify(block.visibleWhen) ||
        JSON.stringify(srcBlock.columns?.map(c => [c.id, c.sourceText, c.type, c.dictionary])) !==
        JSON.stringify(block.columns?.map(c => [c.id, c.sourceText, c.type, c.dictionary])))) {
      errors.push('Source fields changed: ' + block.id);
    }
    check(block.id, srcBlock?.sourceText ?? block.sourceText, block.translatedText);
    if (block.type === 'text' || block.type === 'conditionalText') {
      const sourceText = srcBlock?.sourceText ?? block.sourceText ?? '';
      const targetText = block.translatedText ?? '';
      if (!String(targetText).trim()) {
        errors.push(`Block "${block.id}" has empty translatedText.`);
      }
      const { missing, extra } = samePlaceholderMultiset(sourceText, targetText);
      for (const ph of missing) missingPlaceholders.push({ blockId: block.id, placeholder: ph });
      for (const ph of extra) extraPlaceholders.push({ blockId: block.id, placeholder: ph });
    } else if (block.type === 'serviceTable') {
      if (!String(block.translatedText ?? '').trim()) {
        errors.push(`Service table "${block.id}" heading is empty.`);
      }
      for (const col of block.columns || []) {
        check(col.id, srcBlock?.columns?.find(c => c.id === col.id)?.sourceText ?? col.sourceText, col.translatedText);
        if (!String(col.translatedText ?? '').trim()) {
          errors.push(`Column "${col.id}" in "${block.id}" has empty translatedText.`);
        }
      }
    } else if (block.type === 'totals') {
      const labels = block.translatedLabels || {};
      for (const key of Object.keys(block.labels || {})) {
        check(key, srcBlock?.labels?.[key] ?? block.labels[key], labels[key]);
        if (!String(labels[key] ?? '').trim()) {
          errors.push(`Totals label "${key}" in "${block.id}" is empty.`);
        }
      }
    }
  }

  return {
    valid:
      errors.length === 0 &&
      missingPlaceholders.length === 0 &&
      extraPlaceholders.length === 0,
    findings,
    errors,
    missingPlaceholders,
    extraPlaceholders,
  };
}

/**
 * Translates a proposal template into a target locale using the supplied
 * translation engine while preserving schema, placeholders, and prior manual edits.
 */
export async function translateTemplate(
  template,
  {
    locale,
    engine,
    dictionaryStore = null,
    context = null,
    existingVariant = null,
    overwriteManualEdits = false,
  } = {}
) {
  if (!template?.templateId) {
    throw new Error('Template JSON must define templateId.');
  }
  if (!locale) {
    throw new Error('Target locale is required.');
  }

  const srcLang = template.sourceLocale || 'en';
  const enginesUsed = new Set();
  let segmentedFallback = false;
  const generatedTexts = deepClone(existingVariant?.generatedTexts || {});
  const manualEdits = deepClone(existingVariant?.manualEdits || {});
  const warnings = [];
  const highRiskFields = [];
  const reviewReasons = [];
  let maxSemanticRisk = 'low';
  let requiresReview = locale !== srcLang;
  const glossary = new Map((dictionaryStore?.getGlossaryTerms() || [])
    .map(entry => [entry.term.toLowerCase(), entry.preferredTranslations?.[locale]]));
  const riskRank = { low: 0, medium: 1, high: 2 };
  const existingBlocks = new Map((existingVariant?.blocks || []).map((b) => [b.id, b]));

  async function translateField(fieldKey, sourceText, previousTranslated) {
    if (!overwriteManualEdits && manualEdits[fieldKey] && typeof previousTranslated === 'string') {
      if (existingVariant.riskAssessment?.requiresReview) requiresReview = true;
      generatedTexts[fieldKey] ??= previousTranslated;
      return previousTranslated;
    }
    if (locale === srcLang) {
      return sourceText;
    }
    const label = srcLang === 'en' && proposalLabel(sourceText, locale, glossary);
    if (label) {
      generatedTexts[fieldKey] = label;
      return label;
    }
    if (!engine) {
      throw new Error(`Translation engine required to translate template "${template.templateId}" to "${locale}".`);
    }
    const res = await engine.translate({
      text: sourceText,
      srcLang,
      tgtLang: locale,
      protect: true,
      context: context || { enabled: true, domain: 'service' },
      dictionaryStore,
    });
    if (res.warnings?.length) {
      warnings.push(...res.warnings.map((w) => `[${fieldKey}] ${w}`));
    }
    const sem = res.localization?.semantic;
    const integrity = res.localization?.integrity;
    const fieldRisk = sem?.semanticRisk || (integrity?.valid === false ? 'high' : 'low');
    if (riskRank[fieldRisk] > riskRank[maxSemanticRisk]) {
      maxSemanticRisk = fieldRisk;
    }
    if (sem?.requiresReview || integrity?.requiresReview || fieldRisk !== 'low') {
      requiresReview = true;
    }
    if (fieldRisk === 'high') highRiskFields.push(fieldKey);
    if (sem?.requiresReview) {
      reviewReasons.push(...(sem?.reviewReasons || []).map((r) => `[${fieldKey}] ${r}`));
    }
    if (res.metrics?.engineFamily) enginesUsed.add(res.metrics.engineFamily);
    if (res.localization?.segmentedFallback) segmentedFallback = true;
    const translated = res.text.replace(/(\{\{[a-zA-Z0-9_.-]+\}\})[,،]?\s*(kWp|kWh|kW)\b/g,
      (full, placeholder, unit) => sourceText.includes(placeholder + ' ' + unit) ? placeholder + ' ' + unit : full);
    generatedTexts[fieldKey] = translated;
    return translated;
  }

  const translatedTitle = await translateField(
    'title',
    template.title,
    existingVariant?.translatedTitle
  );

  const blocks = [];
  for (const block of template.blocks || []) {
    const prevBlock = existingBlocks.get(block.id);

    if (block.type === 'text' || block.type === 'conditionalText') {
      const translatedText = await translateField(
        `blocks.${block.id}.translatedText`,
        block.sourceText,
        prevBlock?.translatedText
      );
      blocks.push({
        ...deepClone(block),
        translatedText,
      });
    } else if (block.type === 'serviceTable') {
      const translatedText = await translateField(
        `blocks.${block.id}.translatedText`,
        block.sourceText,
        prevBlock?.translatedText
      );
      const prevCols = new Map((prevBlock?.columns || []).map((c) => [c.id, c]));
      const columns = [];
      for (const col of block.columns || []) {
        const colTranslated = await translateField(
          `blocks.${block.id}.columns.${col.id}`,
          col.sourceText,
          prevCols.get(col.id)?.translatedText
        );
        columns.push({
          ...deepClone(col),
          translatedText: colTranslated,
        });
      }
      blocks.push({
        ...deepClone(block),
        translatedText,
        columns,
      });
    } else if (block.type === 'totals') {
      const prevLabels = prevBlock?.translatedLabels || {};
      const translatedLabels = {};
      for (const [labelKey, labelSource] of Object.entries(block.labels || {})) {
        translatedLabels[labelKey] = await translateField(
          `blocks.${block.id}.labels.${labelKey}`,
          labelSource,
          prevLabels[labelKey]
        );
      }
      blocks.push({
        ...deepClone(block),
        translatedLabels,
      });
    } else {
      blocks.push(deepClone(block));
    }
  }

  const variant = {
    schemaVersion: template.schemaVersion ?? 1,
    templateId: template.templateId,
    sourceLocale: srcLang,
    locale,
    status: 'draft',
    sourceTitle: template.title,
    translatedTitle,
    variables: deepClone(template.variables || {}),
    blocks,
    manualEdits,
    generatedTexts,
    enginesUsed: [...enginesUsed],
    segmentedFallback,
    preserveExactTerms: dictionaryStore?.getPreserveExactTerms() || [],
    context: deepClone(context || { enabled: true, domain: 'service' }),
    warnings: Array.from(new Set(warnings)),
    riskAssessment: {
      semanticRisk: maxSemanticRisk,
      requiresReview,
      highRiskFields: Array.from(new Set(highRiskFields)),
      reviewReasons: Array.from(new Set(reviewReasons)),
      reviewed: false,
      reviewedAt: null,
      reviewedBy: null,
    },
    updatedAt: new Date().toISOString(),
    approvedAt: null,
    approvedBy: null,
  };

  variant.generatedRisk = deepClone(variant.riskAssessment);
  refreshAssessment(variant, template);
  return variant;
}

/**
 * Generates local draft translations for any missing category enum labels
 * without overwriting already-present or manually edited entries.
 */
export async function populateMissingCategoryDrafts(
  dictionaryStore,
  { locale, engine, groups = ['plantCategory', 'mountingType', 'serviceFrequency', 'serviceId'] } = {}
) {
  const state = dictionaryStore.exportState();
  const enGroups = state.categories?.translations?.en || {};
  const updated = [];

  for (const group of groups) {
    const entries = enGroups[group] || {};
    for (const [canonicalId, enLabel] of Object.entries(entries)) {
      const resolved = dictionaryStore.resolveCategory(group, canonicalId, locale);
      if (!resolved.missing) continue;
      if (locale === 'en') {
        dictionaryStore.setCategoryTranslation(locale, group, canonicalId, enLabel);
        updated.push({ group, canonicalId, value: enLabel });
        continue;
      }
      if (!engine) continue;
      const res = await engine.translate({
        text: enLabel,
        srcLang: 'en',
        tgtLang: locale,
        protect: true,
        context: { enabled: true, domain: 'service' },
        dictionaryStore,
      });
      if (!dictionaryStore.resolveCategory(group, canonicalId, locale).missing) continue;
      dictionaryStore.setCategoryTranslation(locale, group, canonicalId, res.text);
      updated.push({ group, canonicalId, value: res.text });
    }
  }
  return updated;
}

/**
 * Applies manual edits to a localized template variant and records touched
 * field keys so re-translation will not overwrite manual work.
 */
export function editTemplateVariant(variant, edits = {}) {
  const next = deepClone(variant);
  next.manualEdits = next.manualEdits || {};

  if (typeof edits.translatedTitle === 'string') {
    next.translatedTitle = edits.translatedTitle;
    next.manualEdits.title = true;
  }

  if (edits.blocks && typeof edits.blocks === 'object') {
    for (const block of next.blocks || []) {
      const patch = edits.blocks[block.id];
      if (!patch) continue;

      if (typeof patch.translatedText === 'string') {
        block.translatedText = patch.translatedText;
        next.manualEdits[`blocks.${block.id}.translatedText`] = true;
      }
      if (block.type === 'serviceTable' && patch.columns) {
        for (const col of block.columns || []) {
          if (typeof patch.columns[col.id] === 'string') {
            col.translatedText = patch.columns[col.id];
            next.manualEdits[`blocks.${block.id}.columns.${col.id}`] = true;
          }
        }
      }
      if (block.type === 'totals' && patch.labels) {
        block.translatedLabels = block.translatedLabels || {};
        for (const [k, v] of Object.entries(patch.labels)) {
          if (typeof v === 'string') {
            block.translatedLabels[k] = v;
            next.manualEdits[`blocks.${block.id}.labels.${k}`] = true;
          }
        }
      }
    }
  }

  next.status = 'draft';
  delete next.approvedContent;
  if (next.generatedRisk) {
    const requiresReview = next.riskAssessment?.requiresReview;
    next.riskAssessment = deepClone(next.generatedRisk);
    if (requiresReview) next.riskAssessment.requiresReview = true;
  }
  next.approvedAt = null;
  next.approvedBy = null;
  if (next.riskAssessment) {
    delete next.riskAssessment.reviewedContent;
    delete next.riskAssessment.reviewedFindings;
    next.riskAssessment.reviewed = false;
    next.riskAssessment.reviewedAt = null;
    next.riskAssessment.reviewedBy = null;
  }
  next.updatedAt = new Date().toISOString();
  refreshAssessment(next);
  return next;
}

function refreshAssessment(variant, sourceTemplate) {
  variant.validation = validateTemplateVariant(variant, sourceTemplate);
  const risk = variant.riskAssessment ??= { semanticRisk: 'low', requiresReview: true };
  risk.highRiskFields ??= [];
  risk.reviewReasons ??= [];
  for (const { field, semantic } of variant.validation.findings) {
    risk.requiresReview = true;
    if (semantic.semanticRisk === 'high') {
      risk.semanticRisk = 'high';
      if (!risk.highRiskFields.includes(field)) risk.highRiskFields.push(field);
    } else if (semantic.semanticRisk === 'medium' && risk.semanticRisk === 'low') {
      risk.semanticRisk = 'medium';
    }
  }
}

function contentSnapshot(v) {
  return JSON.stringify([v.templateId, v.schemaVersion, v.sourceLocale, v.locale, v.sourceTitle,
    v.translatedTitle, v.variables, v.blocks, v.context, v.preserveExactTerms]);
}

// Existing approval covers only the discrepancies that were shown to the reviewer.
function reviewFindings(validation) {
  return (validation?.findings || []).flatMap(({ field, semantic }) =>
    semantic.reviewReasons.map(reason => [field, semantic.semanticRisk, reason]));
}

export function pendingReview(v) {
  const risk = v.riskAssessment;
  const required = v.locale !== v.sourceLocale || !risk || risk.requiresReview || risk.semanticRisk !== 'low' || v.validation?.findings?.length;
  if (!required) return false;
  if (!risk?.reviewed || risk.reviewedContent !== contentSnapshot(v)) return true;
  const findings = reviewFindings(v.validation);
  return findings.length > 0 && risk.reviewedFindings !== JSON.stringify(findings);
}

export function isFinalVariant(v) {
  if (v?.status !== 'approved' || v.approvedContent !== contentSnapshot(v)) return false;
  const validation = validateTemplateVariant(v);
  return validation.valid && !pendingReview({ ...v, validation });
}

export function confirmVariantReview(variant, { reviewer = 'reviewer' } = {}) {
  const next = deepClone(variant);
  next.riskAssessment = next.riskAssessment || {
    semanticRisk: 'low',
    requiresReview: false,
    highRiskFields: [],
    reviewReasons: [],
  };
  refreshAssessment(next);
  if (!next.validation.valid) throw new Error('Correct structural errors before review.');
  next.riskAssessment.reviewedFindings = JSON.stringify(reviewFindings(next.validation));
  next.riskAssessment.reviewedContent = contentSnapshot(next);
  next.riskAssessment.reviewed = true;
  next.riskAssessment.reviewedAt = new Date().toISOString();
  next.riskAssessment.reviewedBy = reviewer;
  next.updatedAt = new Date().toISOString();
  return next;
}

export function approveTemplateVariant(
  variant,
  { sourceTemplate = null, reviewer = 'reviewer' } = {}
) {
  const validation = validateTemplateVariant(variant, sourceTemplate);
  if (!validation.valid) {
    const details = [
      ...validation.errors,
      ...validation.missingPlaceholders.map((m) => `Missing ${m.placeholder} in block "${m.blockId}"`),
      ...validation.extraPlaceholders.map((e) => `Unexpected ${e.placeholder} in block "${e.blockId}"`),
    ];
    throw new Error(`Cannot approve template variant: ${details.join('; ')}`);
  }

  const approved = deepClone(variant);
  refreshAssessment(approved, sourceTemplate);
  if (pendingReview(approved)) {
    const severity = approved.riskAssessment.semanticRisk === 'high' ? 'high-risk ' : '';
    throw new Error('Cannot approve template variant: unreviewed ' + severity + 'translation requires explicit human review.');
  }
  approved.approvedContent = contentSnapshot(approved);
  approved.status = 'approved';
  approved.approvedAt = new Date().toISOString();
  approved.approvedBy = reviewer;
  approved.validation = validation;
  return approved;
}

/**
 * Persists localized template variants keyed by (templateId, schemaVersion, locale),
 * optionally backed by browser localStorage, with standalone JSON export/import.
 */
export function createTemplateVariantStore({ storage = null, storageKey = 'locallingo.templateVariants.v1' } = {}) {
  const variants = new Map();

  function loadFromStorage() {
    if (!storage) return;
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      for (const item of parsed?.variants || []) {
        if (item?.templateId && item?.schemaVersion && item?.locale) {
          if (!item.riskAssessment) refreshAssessment(item);
          if (item.status === 'approved' && !isFinalVariant(item)) item.status = 'draft';
          variants.set(variantKey(item.templateId, item.schemaVersion, item.locale), item);
        }
      }
    } catch {
      // Ignore corrupt storage gracefully
    }
  }

  function flushToStorage() {
    if (!storage) return;
    storage.setItem(storageKey, JSON.stringify(exportVariants()));
  }

  function saveVariant(variant) {
    if (!variant?.templateId || !variant?.schemaVersion || !variant?.locale) {
      throw new Error('Variant requires templateId, schemaVersion, and locale.');
    }
    const cloned = deepClone(variant);
    if (!cloned.riskAssessment) refreshAssessment(cloned);
    if (cloned.status === 'approved' && !isFinalVariant(cloned)) cloned.status = 'draft';
    variants.set(variantKey(cloned.templateId, cloned.schemaVersion, cloned.locale), cloned);
    flushToStorage();
    return cloned;
  }

  function getVariant(templateId, schemaVersion, locale) {
    const item = variants.get(variantKey(templateId, schemaVersion, locale));
    return item ? deepClone(item) : null;
  }

  function listVariants({ locale = null, status = null } = {}) {
    return Array.from(variants.values())
      .filter((v) => (!locale || v.locale === locale) && (!status || v.status === status))
      .map(deepClone);
  }

  function removeVariant(templateId, schemaVersion, locale) {
    const deleted = variants.delete(variantKey(templateId, schemaVersion, locale));
    if (deleted) flushToStorage();
    return deleted;
  }

  function exportVariants() {
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      variants: Array.from(variants.values()).map(deepClone),
    };
  }

  function importVariants(payload) {
    const data = typeof payload === 'string' ? JSON.parse(payload) : payload;
    let importedCount = 0;
    for (const item of data?.variants || []) {
      if (item?.templateId && item?.schemaVersion && item?.locale) {
        saveVariant(item);
        importedCount += 1;
      }
    }
    return importedCount;
  }

  loadFromStorage();

  return {
    saveVariant,
    getVariant,
    listVariants,
    removeVariant,
    exportVariants,
    importVariants,
  };
}
