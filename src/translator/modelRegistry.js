export const LANGUAGES = {
  en: { code: 'en', name: 'English' },
  ml: { code: 'ml', name: 'Malayalam' },
  hi: { code: 'hi', name: 'Hindi' },
};

export const MODEL_REGISTRY = {
  'en-ml': {
    direction: 'en-ml',
    srcLang: 'en',
    tgtLang: 'ml',
    localModelId: 'opus-mt-en-ml',
    sourceRepo: 'akm9191/opus-mt-en-ml-int8-onnx',
    revision: 'f46c4b34a8b83c8e825de869de16e30fd1029a32',
    upstreamRepo: 'Helsinki-NLP/opus-mt-en-ml',
    upstreamRevision: 'c31fa33320302c9cacd561792bb0d6b27d116cf4',
    license: 'Apache-2.0',
    dtype: 'q8',
  },
  'ml-en': {
    direction: 'ml-en',
    srcLang: 'ml',
    tgtLang: 'en',
    localModelId: 'opus-mt-ml-en',
    sourceRepo: 'akm9191/opus-mt-ml-en-int8-onnx',
    revision: 'a4972fdae7bb7b5b9cbb5fae0d33a8fdb5bb46d9',
    upstreamRepo: 'Helsinki-NLP/opus-mt-ml-en',
    upstreamRevision: 'ab043b0bded4c755ef79e30a8189085a17fe82ca',
    license: 'Apache-2.0',
    dtype: 'q8',
  },
  'en-hi': {
    direction: 'en-hi',
    srcLang: 'en',
    tgtLang: 'hi',
    localModelId: 'opus-mt-en-hi',
    sourceRepo: 'Xenova/opus-mt-en-hi',
    revision: '7aad72006a1588a9c3485ed6203aed99eebbc872',
    upstreamRepo: 'Helsinki-NLP/opus-mt-en-hi',
    upstreamRevision: '75d7f7c9232b2891c7d65fe4ef635616c72be867',
    license: 'Apache-2.0',
    dtype: 'q8',
  },
  'hi-en': {
    direction: 'hi-en',
    srcLang: 'hi',
    tgtLang: 'en',
    localModelId: 'opus-mt-hi-en',
    sourceRepo: 'Xenova/opus-mt-hi-en',
    revision: '99853100ed9d932987a6816e8cf7b1b6742a6116',
    upstreamRepo: 'Helsinki-NLP/opus-mt-hi-en',
    upstreamRevision: 'a7d96a16729f812578bd55e7366147beda625d86',
    license: 'Apache-2.0',
    dtype: 'q8',
  },
};

export const PIVOT_DIRECTIONS = {
  'ml-hi': {
    direction: 'ml-hi',
    srcLang: 'ml',
    tgtLang: 'hi',
    pivot: 'en',
    stages: ['ml-en', 'en-hi'],
  },
  'hi-ml': {
    direction: 'hi-ml',
    srcLang: 'hi',
    tgtLang: 'ml',
    pivot: 'en',
    stages: ['hi-en', 'en-ml'],
  },
};

export const INDICTRANS2_BUNDLES = {
  'indictrans2-en-indic-int8': {
    bundleId: 'indictrans2-en-indic-int8',
    localModelId: 'indictrans2-en-indic-int8',
    sourceRepo: 'hari31416/indictrans2-en-indic-dist-200M-ONNX-int8',
    revision: '1eaa43a3fb76f382f1b22c76e56f6ab4926ad68b',
    upstreamRepo: 'ai4bharat/indictrans2-en-indic-dist-200M',
    license: 'MIT',
    precision: 'int8',
    directions: ['en-ml', 'en-hi'],
  },
  'indictrans2-indic-en-int8': {
    bundleId: 'indictrans2-indic-en-int8',
    localModelId: 'indictrans2-indic-en-int8',
    sourceRepo: 'hari31416/indictrans2-indic-en-dist-200M-ONNX-int8',
    revision: 'a7ecdc0ba73148c6e1d051ca372332471d8aff4f',
    upstreamRepo: 'ai4bharat/indictrans2-indic-en-dist-200M',
    license: 'MIT',
    precision: 'int8',
    directions: ['ml-en', 'hi-en'],
  },
  'indictrans2-indic-indic-int8': {
    bundleId: 'indictrans2-indic-indic-int8',
    localModelId: 'indictrans2-indic-indic-int8',
    sourceRepo: 'hari31416/indictrans2-indic-indic-dist-320M-ONNX-int8',
    revision: 'b04956dee2f2a3e06e44bf09f8d654a6b81af99a',
    upstreamRepo: 'ai4bharat/indictrans2-indic-indic-dist-320M',
    license: 'MIT',
    precision: 'int8',
    directions: ['ml-hi', 'hi-ml'],
  },
};

export const INDICTRANS2_DIRECTIONS = {
  'en-ml': { direction: 'en-ml', srcLang: 'en', tgtLang: 'ml', bundleId: 'indictrans2-en-indic-int8', localModelId: 'indictrans2-en-indic-int8', engineFamily: 'indictrans2', license: 'MIT' },
  'en-hi': { direction: 'en-hi', srcLang: 'en', tgtLang: 'hi', bundleId: 'indictrans2-en-indic-int8', localModelId: 'indictrans2-en-indic-int8', engineFamily: 'indictrans2', license: 'MIT' },
  'ml-en': { direction: 'ml-en', srcLang: 'ml', tgtLang: 'en', bundleId: 'indictrans2-indic-en-int8', localModelId: 'indictrans2-indic-en-int8', engineFamily: 'indictrans2', license: 'MIT' },
  'hi-en': { direction: 'hi-en', srcLang: 'hi', tgtLang: 'en', bundleId: 'indictrans2-indic-en-int8', localModelId: 'indictrans2-indic-en-int8', engineFamily: 'indictrans2', license: 'MIT' },
  'ml-hi': { direction: 'ml-hi', srcLang: 'ml', tgtLang: 'hi', bundleId: 'indictrans2-indic-indic-int8', localModelId: 'indictrans2-indic-indic-int8', engineFamily: 'indictrans2', license: 'MIT' },
  'hi-ml': { direction: 'hi-ml', srcLang: 'hi', tgtLang: 'ml', bundleId: 'indictrans2-indic-indic-int8', localModelId: 'indictrans2-indic-indic-int8', engineFamily: 'indictrans2', license: 'MIT' },
};

// Only promote directions that pass offline compatibility and semantic benchmark verification.
export const PROMOTED_INDICTRANS2_DIRECTIONS = new Set([
  'en-ml',
  'ml-en',
  'en-hi',
  'hi-en',
  'ml-hi',
  'hi-ml',
]);

export function resolveDirection(srcLang, tgtLang) {
  const key = `${srcLang}-${tgtLang}`;
  return MODEL_REGISTRY[key] ?? PIVOT_DIRECTIONS[key] ?? null;
}

export function resolveEngineSpec(srcLang, tgtLang, { engine = 'auto' } = {}) {
  const key = `${srcLang}-${tgtLang}`;
  const marianSpec = MODEL_REGISTRY[key] ?? PIVOT_DIRECTIONS[key] ?? null;
  const indicSpec = INDICTRANS2_DIRECTIONS[key] ?? null;

  if (engine === 'marianmt') {
    return marianSpec ? { ...marianSpec, engineFamily: 'marianmt' } : null;
  }
  if (engine === 'indictrans2') {
    return indicSpec;
  }
  if (indicSpec && PROMOTED_INDICTRANS2_DIRECTIONS.has(key)) {
    return indicSpec;
  }
  return marianSpec ? { ...marianSpec, engineFamily: 'marianmt' } : indicSpec;
}

export function isSupportedDirection(direction) {
  return Boolean(MODEL_REGISTRY[direction] || PIVOT_DIRECTIONS[direction] || INDICTRANS2_DIRECTIONS[direction]);
}
