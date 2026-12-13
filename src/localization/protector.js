function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function overlaps(spans, start, end) {
  return spans.some((s) => start < s.end && end > s.start);
}

function collectRegexMatches(text, regex, category, spans, { caseSensitive = true } = {}) {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, caseSensitive ? flags : flags.includes('i') ? flags : `${flags}i`);
  let match;
  while ((match = re.exec(text)) !== null) {
    const value = match[0];
    if (!value) {
      re.lastIndex += 1;
      continue;
    }
    const start = match.index;
    const end = start + value.length;
    if (!overlaps(spans, start, end)) {
      spans.push({ start, end, original: value, category });
    }
  }
}

function collectTermMatches(text, terms, category, spans, { caseSensitive = true } = {}) {
  const sorted = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const term of sorted) {
    const escaped = escapeRegex(term);
    const leftBoundary = /^[A-Za-z0-9]/.test(term) ? '(?<![A-Za-z0-9_])' : '';
    const rightBoundary = /[A-Za-z0-9]$/.test(term) ? '(?![A-Za-z0-9_])' : '';
    const re = new RegExp(`${leftBoundary}${escaped}${rightBoundary}`, caseSensitive ? 'g' : 'gi');
    collectRegexMatches(text, re, category, spans, { caseSensitive });
  }
}

/**
 * Generates collision-free numeric sentinel tokens (101, 102, ...) that
 * pass through MarianMT SentencePiece vocabularies far more reliably than
 * uppercase letter tags, or custom prefix/suffix tokens when specified.
 */
export function createSentinelAllocator(text = '', { tokenPrefix = '', tokenSuffix = '', startId = 101 } = {}) {
  let cursor = startId;
  const used = new Set();

  return function allocate() {
    while (true) {
      const candidate = tokenPrefix || tokenSuffix
        ? `${tokenPrefix}${cursor}${tokenSuffix}`
        : String(cursor);
      cursor += 1;
      if (used.has(candidate)) continue;
      if (!tokenPrefix && !tokenSuffix) {
        const re = new RegExp(`(?<!\\d)${candidate}(?!\\d)`);
        if (re.test(text)) continue;
      } else if (text.includes(candidate)) {
        continue;
      }
      used.add(candidate);
      return { id: cursor - 1, placeholder: candidate };
    }
  };
}

const MONTH_NAMES =
  'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec';

/**
 * Replaces critical spans (placeholders, URLs, currency, dates, IDs,
 * preserveExact terms, numbers/units) with collision-free sentinel tokens in
 * deterministic priority order so overlapping expressions are preserved intact.
 */
export function protectContent(
  text,
  {
    protectedTerms = [],
    preserveExactTerms = [],
    tokenPrefix = '',
    tokenSuffix = '',
    startIndex = 101,
    allocateSentinel = null,
  } = {}
) {
  if (typeof text !== 'string' || !text.length) {
    return { maskedText: text || '', tokens: [], protectedItems: [] };
  }

  const nextSentinel =
    allocateSentinel ||
    createSentinelAllocator(text, { tokenPrefix, tokenSuffix, startId: startIndex });

  const spans = [];

  // 1. Template placeholders {{variable}}
  collectRegexMatches(text, /\{\{[a-zA-Z0-9_.-]+\}\}/g, 'placeholder', spans);

  // 2. URLs and emails
  collectRegexMatches(text, /\bhttps?:\/\/[^\s<>()]+/gi, 'url', spans);
  collectRegexMatches(text, /\bwww\.[^\s<>()]+/gi, 'url', spans);
  collectRegexMatches(text, /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, 'email', spans);

  // 3. Currency amounts (before standalone numbers)
  collectRegexMatches(
    text,
    /(?<![A-Za-z0-9_])(?:INR|AUD|USD|EUR|GBP|Rs\.?)\s*[+-]?\d[\d,]*(?:\.\d+)?(?![A-Za-z0-9_])/g,
    'currency',
    spans
  );
  collectRegexMatches(
    text,
    /[₹$€£]\s*[+-]?\d[\d,]*(?:\.\d+)?(?![A-Za-z0-9_])/g,
    'currency',
    spans
  );

  // 4. Dates and times
  collectRegexMatches(text, /(?<![A-Za-z0-9_-])\d{4}-\d{2}-\d{2}(?![A-Za-z0-9_-])/g, 'date', spans);
  collectRegexMatches(text, /(?<![A-Za-z0-9_])\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}(?![A-Za-z0-9_])/g, 'date', spans);
  collectRegexMatches(
    text,
    new RegExp(`(?<![A-Za-z0-9_])\\d{1,2}\\s+(?:${MONTH_NAMES})\\s+\\d{4}(?![A-Za-z0-9_])`, 'gi'),
    'date',
    spans
  );
  collectRegexMatches(
    text,
    new RegExp(`(?<![A-Za-z0-9_])(?:${MONTH_NAMES})\\s+\\d{1,2},?\\s+\\d{4}(?![A-Za-z0-9_])`, 'gi'),
    'date',
    spans
  );
  collectRegexMatches(
    text,
    /(?<![A-Za-z0-9_])\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)(?![A-Za-z0-9_])/gi,
    'time',
    spans
  );

  // 5. Explicit caller protectedTerms (e.g. "125.4 kWh", "-2.5 kW", "INV-03", "039")
  collectTermMatches(text, protectedTerms, 'protectedTerm', spans, { caseSensitive: true });

  // 6. Equipment / reference identifiers and zero-padded codes
  collectRegexMatches(
    text,
    /(?<![A-Za-z0-9_])[A-Z]{2,}(?:-[A-Z0-9]+)+(?![A-Za-z0-9_])/g,
    'identifier',
    spans
  );
  collectRegexMatches(text, /(?<![A-Za-z0-9_.-])0\d{2,}(?![A-Za-z0-9_.])/g, 'identifier', spans);

  // 7. Numbers with electrical/billing units or percentages
  collectRegexMatches(
    text,
    /(?<![A-Za-z0-9_])[+-]?\d[\d,]*(?:\.\d+)?(?:\s*(?:kWp|kWh|kW|MWh|MW|kVA|VA|Hz|°C|V|A|%))(?![A-Za-z0-9_])/g,
    'measurement',
    spans
  );

  // 8. preserveExact glossary terms (e.g. kW, kWp, kWh, SOC, MPPT, DC, AC)
  collectTermMatches(text, preserveExactTerms, 'preserveExact', spans, { caseSensitive: true });

  // 9. Remaining signed/decimal/integer numbers
  collectRegexMatches(
    text,
    /(?<![A-Za-z0-9_.-])[+-]?\d(?:,?\d)*(?:\.\d+)?(?![A-Za-z0-9_-]|\.\d)/g,
    'number',
    spans
  );

  spans.sort((a, b) => a.start - b.start);

  let maskedText = '';
  let cursor = 0;
  const tokens = [];

  for (const span of spans) {
    maskedText += text.slice(cursor, span.start);
    const { id, placeholder } = nextSentinel();
    maskedText += placeholder;
    tokens.push({
      id,
      placeholder,
      original: span.original,
      category: span.category,
      targetOverride: null,
      tokenPrefix,
      tokenSuffix,
    });
    cursor = span.end;
  }
  maskedText += text.slice(cursor);

  return {
    maskedText,
    tokens,
    protectedItems: tokens.map((t) => ({
      original: t.original,
      category: t.category,
      placeholder: t.placeholder,
    })),
  };
}
