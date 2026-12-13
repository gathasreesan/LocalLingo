export function splitSentences(text, context, dictionaryStore, partial = false) {
  // Never cut inside a protected name or identifier containing punctuation.
  const terms = [...(context?.protectedTerms || []), ...(dictionaryStore?.getPreserveExactTerms() || [])];
  const spans = [];
  for (const term of terms.filter(Boolean)) {
    // A name such as "AC. Grid" may be incomplete when a fragment ends at "AC. ".
    if (partial && /[.!?।]\s/u.test(term)) {
      for (let i = Math.max(0, text.length - term.length + 1); i < text.length; i++) {
        if (term.startsWith(text.slice(i))) {
          spans.push([i, i + term.length]);
          break;
        }
      }
    }
    for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + term.length)) {
      spans.push([i, i + term.length]);
    }
  }
  const sentences = [];
  let start = 0;
  for (const boundary of text.matchAll(/(?<!\b(?:Rs|Mr|Ms|Dr|Mrs|e\.g|i\.e)\.)(?<=[.!?\u0964])\s+/gu)) {
    if (spans.some(([from, to]) => from < boundary.index && boundary.index < to)) continue;
    sentences.push(text.slice(start, boundary.index));
    start = boundary.index + boundary[0].length;
  }
  sentences.push(text.slice(start));
  return sentences;
}

export function sentenceTerms(terms, sentence, input) {
  return terms.filter(term => sentence.includes(term) || !input.includes(term));
}
