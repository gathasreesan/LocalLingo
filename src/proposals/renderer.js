import { pendingReview, isFinalVariant } from './templates.js';
import {
  calculateProposalTotals,
  formatCurrency,
  formatDate,
  formatNumber,
} from './formatting.js';

export function evaluateCondition(visibleWhen, customer) {
  if (!visibleWhen) return true;
  const { field, equals } = visibleWhen;
  return customer?.[field] === equals;
}

export function resolveVariables(templateVariant, customer, dictionaryStore, locale) {
  const resolved = {};
  const warnings = [];
  const variables = templateVariant?.variables || {};

  for (const [varName, def] of Object.entries(variables)) {
    const rawValue = customer?.[def.source];
    if (rawValue == null && !(def.source === 'batteryCapacityKWh' && customer.hasBattery === false)) {
      warnings.push('Missing customer field: ' + def.source);
    }
    if (def.type === 'literal') {
      resolved[varName] = rawValue !== undefined && rawValue !== null ? String(rawValue) : '';
    } else if (def.type === 'number') {
      resolved[varName] = formatNumber(rawValue ?? 0, locale);
    } else if (def.type === 'date') {
      resolved[varName] = formatDate(rawValue ?? '', locale);
    } else if (def.type === 'enum') {
      const dictGroup = def.dictionary || def.source;
      if (dictionaryStore) {
        const lookup = dictionaryStore.resolveCategory(dictGroup, rawValue, locale);
        resolved[varName] = lookup.value;
        if (lookup.missing) {
          warnings.push(`Missing "${locale}" category translation for ${dictGroup}.${rawValue}; used fallback "${lookup.value}".`);
        }
      } else {
        resolved[varName] = String(rawValue ?? '');
      }
    } else {
      resolved[varName] = rawValue !== undefined && rawValue !== null ? String(rawValue) : '';
    }
  }

  return { resolved, warnings };
}

function interpolatePlaceholders(templateText, resolvedVariables) {
  if (typeof templateText !== 'string') return '';
  return templateText.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (full, key) =>
    Object.prototype.hasOwnProperty.call(resolvedVariables, key)
      ? resolvedVariables[key]
      : full
  );
}

/**
 * Renders a customer-specific localized proposal from an approved (or draft)
 * localized template variant without invoking any AI model.
 */
export function renderProposal({
  templateVariant,
  customer,
  dictionaryStore = null,
  requireApproved = true,
} = {}) {
  if (!templateVariant) {
    throw new Error('A localized templateVariant is required.');
  }
  if (!customer) {
    throw new Error('A customer JSON record is required.');
  }
  if (requireApproved && templateVariant.status !== 'approved') {
    throw new Error(
      `Template variant "${templateVariant.templateId}" (${templateVariant.locale}) is "${templateVariant.status}", not approved.`
    );
  }
  if (
    requireApproved &&
    pendingReview(templateVariant)
  ) {
    throw new Error(
      `Template variant "${templateVariant.templateId}" (${templateVariant.locale}) contains unreviewed ${templateVariant.riskAssessment?.semanticRisk === 'high' ? 'high-risk ' : ''}translations.`
    );
  }

  if (requireApproved && !isFinalVariant(templateVariant)) throw new Error('Approval is missing or outdated.');
  const locale = templateVariant.locale || 'en';
  if (requireApproved && locale !== 'en' && !dictionaryStore?.isApproved(locale)) {
    throw new Error('Review and approve the ' + locale + ' dictionary in Glossary & Context.');
  }
  const currency = customer.currency || 'INR';
  const { resolved: resolvedVariables, warnings } = resolveVariables(
    templateVariant,
    customer,
    dictionaryStore,
    locale
  );

  const calc = calculateProposalTotals(customer.services, {
    hasBattery: Boolean(customer.hasBattery),
    discountPercent: customer.discountPercent ?? 0,
    taxPercent: customer.taxPercent ?? 0,
  });

  const formattedTotals = {
    subtotal: formatCurrency(calc.subtotal, currency, locale),
    discount: formatCurrency(calc.discount, currency, locale),
    tax: formatCurrency(calc.tax, currency, locale),
    total: formatCurrency(calc.total, currency, locale),
  };

  const renderedBlocks = [];

  for (const block of templateVariant.blocks || []) {
    if (block.type === 'text') {
      renderedBlocks.push({
        id: block.id,
        type: 'text',
        visible: true,
        text: interpolatePlaceholders(block.translatedText ?? block.sourceText, resolvedVariables),
      });
    } else if (block.type === 'conditionalText') {
      const visible = evaluateCondition(block.visibleWhen, customer);
      if (!visible) continue;
      renderedBlocks.push({
        id: block.id,
        type: 'conditionalText',
        visible: true,
        text: interpolatePlaceholders(block.translatedText ?? block.sourceText, resolvedVariables),
      });
    } else if (block.type === 'serviceTable') {
      const sourceRows = block.repeatFrom === 'services'
        ? calc.includedRows
        : customer[block.repeatFrom] || [];

      const columns = (block.columns || []).map((col) => ({
        id: col.id,
        label: col.translatedText ?? col.sourceText,
        type: col.type,
      }));

      const rows = sourceRows.map((row) => {
        const formattedCells = {};
        for (const col of block.columns || []) {
          const val = row[col.id];
          if (col.type === 'enum') {
            const dictGroup = col.dictionary || col.id;
            if (dictionaryStore) {
              const lookup = dictionaryStore.resolveCategory(dictGroup, val, locale);
              formattedCells[col.id] = lookup.value;
              if (lookup.missing) {
                warnings.push(`Missing "${locale}" category translation for ${dictGroup}.${val}; used fallback "${lookup.value}".`);
              }
            } else {
              formattedCells[col.id] = String(val ?? '');
            }
          } else if (col.type === 'number') {
            formattedCells[col.id] = formatNumber(val ?? 0, locale);
          } else if (col.type === 'currency') {
            formattedCells[col.id] = formatCurrency(val ?? 0, currency, locale);
          } else {
            formattedCells[col.id] = String(val ?? '');
          }
        }
        return {
          raw: { ...row },
          cells: formattedCells,
        };
      });

      renderedBlocks.push({
        id: block.id,
        type: 'serviceTable',
        visible: true,
        heading: block.translatedText ?? block.sourceText,
        columns,
        rows,
        excludedRows: calc.excludedRows,
      });
    } else if (block.type === 'totals') {
      const labels = block.translatedLabels || block.labels || {};
      renderedBlocks.push({
        id: block.id,
        type: 'totals',
        visible: true,
        items: [
          { key: 'subtotal', label: labels.subtotal || 'Subtotal', value: calc.subtotal, formatted: formattedTotals.subtotal },
          { key: 'discount', label: labels.discount || 'Discount', value: calc.discount, formatted: formattedTotals.discount },
          { key: 'tax', label: labels.tax || 'Tax', value: calc.tax, formatted: formattedTotals.tax },
          { key: 'total', label: labels.total || 'Total', value: calc.total, formatted: formattedTotals.total },
        ],
      });
    }
  }

  return {
    templateId: templateVariant.templateId,
    schemaVersion: templateVariant.schemaVersion,
    locale,
    proposalId: customer.proposalId,
    customerId: customer.customerId,
    currency,
    title: interpolatePlaceholders(templateVariant.translatedTitle ?? templateVariant.sourceTitle, resolvedVariables),
    resolvedVariables,
    blocks: renderedBlocks,
    totals: {
      numeric: {
        subtotal: calc.subtotal,
        discount: calc.discount,
        taxableAmount: calc.taxableAmount,
        tax: calc.tax,
        total: calc.total,
      },
      formatted: formattedTotals,
    },
    warnings: Array.from(new Set(warnings)),
    modelRequired: false,
  };
}
