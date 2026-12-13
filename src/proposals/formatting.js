const LOCALE_INTL_TAGS = new Map([
  ['en', 'en-IN'],
  ['ml', 'ml-IN'],
  ['hi', 'hi-IN'],
  ['ta', 'ta-IN'],
  ['sw', 'sw-KE'],
]);

export function registerLocaleFormat(locale, intlTag) {
  LOCALE_INTL_TAGS.set(locale, intlTag);
}

export function getIntlLocaleTag(locale) {
  return LOCALE_INTL_TAGS.get(locale) || locale || 'en-IN';
}

/**
 * Deterministic half-up rounding to 2 decimal places.
 */
export function roundHalfUp2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid numeric value for rounding: ${value}`);
  }
  const sign = num < 0 ? -1 : 1;
  const absScaled = Number((Math.abs(num) * 100).toFixed(8));
  return sign * (Math.round(absScaled) / 100);
}

export function formatNumber(value, locale = 'en', options = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value ?? '');
  return new Intl.NumberFormat(getIntlLocaleTag(locale), {
    maximumFractionDigits: 4,
    ...options,
  }).format(num);
}

/**
 * Formats ISO YYYY-MM-DD dates deterministically in UTC so timezone offsets
 * never shift calendar dates.
 */
export function formatDate(isoDate, locale = 'en') {
  if (typeof isoDate !== 'string' || !isoDate.trim()) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const [, y, m, d] = match;
  const utcDate = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return new Intl.DateTimeFormat(getIntlLocaleTag(locale), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

/**
 * Formats an amount in the customer's currency without FX conversion.
 */
export function formatCurrency(amount, currency = 'INR', locale = 'en') {
  const rounded = roundHalfUp2(amount);
  return new Intl.NumberFormat(getIntlLocaleTag(locale), {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rounded);
}

/**
 * Computes line totals, subtotal, discount, tax, and final total according to
 * starter-kit calculation rules, excluding battery_inspection when hasBattery is false.
 */
export function calculateProposalTotals(
  services = [],
  { hasBattery = false, discountPercent = 0, taxPercent = 0 } = {}
) {
  const includedRows = [];
  const excludedRows = [];

  for (const row of Array.isArray(services) ? services : []) {
    if (!hasBattery && row.serviceId === 'battery_inspection') {
      excludedRows.push({ ...row, excludedReason: 'hasBattery is false' });
      continue;
    }
    const quantity = Number(row.quantity ?? 0);
    const unitPrice = Number(row.unitPrice ?? 0);
    const lineTotal = roundHalfUp2(quantity * unitPrice);
    includedRows.push({
      serviceId: row.serviceId,
      quantity,
      unitPrice: roundHalfUp2(unitPrice),
      lineTotal,
    });
  }

  const subtotal = roundHalfUp2(includedRows.reduce((sum, r) => sum + r.lineTotal, 0));
  const discount = roundHalfUp2((subtotal * Number(discountPercent || 0)) / 100);
  const taxableAmount = roundHalfUp2(subtotal - discount);
  const tax = roundHalfUp2((taxableAmount * Number(taxPercent || 0)) / 100);
  const total = roundHalfUp2(taxableAmount + tax);

  return {
    includedRows,
    excludedRows,
    subtotal,
    discount,
    taxableAmount,
    tax,
    total,
  };
}
