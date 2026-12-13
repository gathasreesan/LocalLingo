import { splitSentences, sentenceTerms } from './sentences.js';
import { env, pipeline } from '@huggingface/transformers';
import {
  MODEL_REGISTRY,
  PIVOT_DIRECTIONS,
  INDICTRANS2_BUNDLES,
  INDICTRANS2_DIRECTIONS,
  resolveEngineSpec,
} from './modelRegistry.js';
import { loadIndicTransBundle, TranslationLimitError, verifyGeneration } from './indictransRunner.js';
import {
  validateTranslation,
  localizePreprocess,
  localizePostprocess,
  validateSourceLanguageMatch,
  protectContent,
  restoreAndValidate,
  enforceBidirectionalGlossary,
  evaluateSemanticRisk,
} from '../localization/index.js';

let envConfigured = false;

export function configureOfflineRuntime({
  localModelPath = '/models/',
  ortBasePath = '/ort/',
  numThreads = 1,
} = {}) {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = localModelPath;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: `${ortBasePath}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${ortBasePath}ort-wasm-simd-threaded.asyncify.wasm`,
  };
  env.backends.onnx.wasm.numThreads = numThreads;
  envConfigured = true;
}

// The translation pipeline normally truncates inputs and hides forced EOS tokens.
async function loadMarian(spec) {
  const pipe = await pipeline('translation', spec.localModelId, {
    dtype: spec.dtype, device: 'wasm', local_files_only: true,
  });
  const { tokenizer, model } = pipe;
  const translate = async text => {
    const inputs = tokenizer([text], { truncation: false, padding: true });
    if (inputs.input_ids.dims[1] > model.config.max_position_embeddings) {
      throw new TranslationLimitError('Source exceeds the MarianMT encoder limit.');
    }
    const maxLength = model.config.max_length || model.config.max_position_embeddings;
    const ids = await model.generate({ ...inputs, ...pipe._default_generation_config, max_length: maxLength });
    verifyGeneration(ids.data, model.config.eos_token_id, maxLength);
    return [{ translation_text: tokenizer.batch_decode(ids, { skip_special_tokens: true })[0] }];
  };
  translate.dispose = () => pipe.dispose();
  return translate;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function translateSegmentsPreservingTokens(preparedText, tokens, translator) {
  if (!tokens.length) {
    const out = await translator(preparedText);
    return Array.isArray(out) ? out[0]?.translation_text ?? '' : '';
  }

  const tokenMap = new Map(tokens.map((t) => [t.placeholder, t]));
  const pattern = new RegExp(
    `(${tokens
      .map((t) =>
        /^\d+$/.test(t.placeholder)
          ? `(?<!\\d)${escapeRegex(t.placeholder)}(?!\\d)`
          : escapeRegex(t.placeholder)
      )
      .join('|')})`,
    'g'
  );

  const pieces = preparedText.split(pattern);
  const renderedPieces = [];

  for (const piece of pieces) {
    if (!piece) continue;
    if (tokenMap.has(piece)) {
      renderedPieces.push(piece);
      continue;
    }
    const leadSpace = /^\s/.test(piece) ? ' ' : '';
    const trailSpace = /\s$/.test(piece) ? ' ' : '';
    const trimmed = piece.trim();
    if (!trimmed) {
      renderedPieces.push(piece);
      continue;
    }
    if (!/\p{L}/u.test(trimmed)) {
      renderedPieces.push(piece);
      continue;
    }
    const out = await translator(trimmed);
    const translated = Array.isArray(out) ? out[0]?.translation_text ?? '' : '';
    renderedPieces.push(`${leadSpace}${translated.trim()}${trailSpace}`);
  }

  return renderedPieces.join('').replace(/\s{2,}/g, ' ').trim();
}

function countMissingTokens(text, tokens) {
  const missing = [];
  for (const tok of tokens) {
    const ph = tok.placeholder;
    const re = /^\d+$/.test(ph) ? new RegExp(`(?<!\\d)${escapeRegex(ph)}(?!\\d)`) : null;
    if (re ? !re.test(text) : !text.includes(ph)) {
      missing.push(tok);
    }
  }
  return missing;
}

/**
 * Creates a modular offline browser translation engine with lazy loading,
 * automatic disposal of inactive pipelines, pivot routing (ml-hi, hi-ml),
 * source-script validation, and semantic risk flagging.
 */
export function createTranslationEngine({
  autoDisposeInactive = true,
  pipelineLoader = null,
  indicBundleLoader = null,
  packManager = null,
  defaultEngine = 'auto',
} = {}) {
  const models = new Map();
  const listeners = new Set();
  let activeDirection = null;
  let activeEngineFamily = null;
  let activeIndicBundleId = null;
  let loadingModel = null;
  let queue = Promise.resolve();

  // A model must stay resident until every segment and pivot stage has finished.
  function serialized(operation) {
    return (...args) => {
      const result = queue.then(() => operation(...args));
      queue = result.catch(() => {});
      return result;
    };
  }

  function notify() {
    for (const listener of listeners) listener(getStatus());
  }

  async function release(key) {
    const model = models.get(key);
    if (!model) return false;
    models.delete(key);
    if ((activeIndicBundleId || activeDirection) === key) {
      activeDirection = activeEngineFamily = activeIndicBundleId = null;
    }
    try {
      await model.dispose?.();
    } finally {
      notify();
    }
    return true;
  }

  async function disposeInactive(keepKey) {
    const removed = [];
    const failures = [];
    for (const key of models.keys()) {
      if (key === keepKey) continue;
      try {
        if (await release(key)) removed.push(key);
      } catch (error) {
        failures.push(key + ': ' + error.message);
      }
    }
    if (failures.length) throw new Error('Model release failed: ' + failures.join('; '));
    return removed;
  }

  async function unloadUnavailable() {
    if (!packManager) return;
    for (const key of models.keys()) {
      const isIndic = Boolean(INDICTRANS2_BUNDLES[key]);
      const directions = isIndic
        ? Object.values(INDICTRANS2_DIRECTIONS).filter(s => s.bundleId === key).map(s => s.direction)
        : [key];
      const family = isIndic ? 'indictrans2' : 'marianmt';
      if (!directions.some(dir => packManager.isDirectionReady(dir, family).ready)) await release(key);
    }
    if (activeDirection && !packManager.isDirectionReady(activeDirection, activeEngineFamily || 'auto').ready) {
      activeDirection = activeEngineFamily = activeIndicBundleId = null;
      notify();
    }
  }

  async function load(spec) {
    const { direction, bundleId } = spec;
    const family = bundleId ? 'indictrans2' : 'marianmt';
    const key = bundleId ?? direction;
    const readiness = packManager?.isDirectionReady(direction, family);
    if (readiness && !readiness.ready) {
      throw new Error(readiness.warning || 'Required language pack unavailable for ' + direction);
    }
    const disposedDirections = autoDisposeInactive ? await disposeInactive(key) : [];
    const coldLoad = !models.has(key);
    const start = performance.now();
    if (coldLoad) {
      loadingModel = key;
      notify();
      try {
        const model = bundleId
          ? await (indicBundleLoader || loadIndicTransBundle)(INDICTRANS2_BUNDLES[bundleId])
          : await (pipelineLoader || loadMarian)(spec);
        models.set(key, model);
      } catch (error) {
        throw new Error('Failed to load local ' + family + ' model ' + key + ' for ' + direction +
          '. Check offline pack assets. No engine fallback. ' + error.message, { cause: error });
      } finally {
        loadingModel = null;
        if (!models.has(key)) notify();
      }
    }
    activeDirection = direction;
    activeEngineFamily = family;
    activeIndicBundleId = bundleId || null;
    notify();
    const model = models.get(key);
    const translator = async text => {
      try {
        const output = bundleId
          ? [{ translation_text: await model.translate(text, spec.srcLang, spec.tgtLang) }]
          : await model(text);
        if (!output?.[0]?.translation_text?.trim()) throw new Error('Model returned empty translation output.');
        return output;
      } catch (error) {
        if (!(error instanceof TranslationLimitError)) await release(key);
        throw new Error(family + ' (' + key + ', ' + direction + ') inference failed. ' +
          error.message + ' No engine fallback.', { cause: error });
      }
    };
    return { translator, ...(bundleId ? { runner: model } : {}),
      coldLoad, loadMs: coldLoad ? performance.now() - start : 0, disposedDirections };
  }

  async function loadDirection(direction) {
    if (!pipelineLoader && !envConfigured) configureOfflineRuntime();
    if (!MODEL_REGISTRY[direction]) throw new Error('Unsupported model direction: ' + direction);
    return load(MODEL_REGISTRY[direction]);
  }

  async function loadIndicBundle(spec) {
    if (!INDICTRANS2_BUNDLES[spec.bundleId]) throw new Error('Unsupported IndicTrans2 bundle: ' + spec.bundleId);
    return load(spec);
  }

  async function runPivotTranslation({
    spec,
    inputText,
    context,
    dictionaryStore,
    protectEnabled,
    contextEnabled,
    fallbackOnIntegrityFailure,
  }) {
    const [stage1Dir, stage2Dir] = spec.stages;
    if (packManager) {
      for (const stageDir of spec.stages) {
        const readiness = packManager.isDirectionReady(stageDir, 'marianmt');
        if (!readiness.ready) {
          throw new Error(readiness.warning || `Required language pack for "${stageDir}" is not ready.`);
        }
      }
    }

    const t0 = performance.now();
    const preserveExactTerms = dictionaryStore ? dictionaryStore.getPreserveExactTerms() : [];
    const protectedTerms = Array.isArray(context?.protectedTerms) ? context.protectedTerms : [];
    const shouldProtect = protectEnabled || contextEnabled;

    const sentences = splitSentences(inputText, context, dictionaryStore);
    const maskedEntries = sentences.map((sentence) => {
      if (!shouldProtect) {
        return { sentence, maskedText: sentence, tokens: [], protectedItems: [] };
      }
      const res = protectContent(sentence, { protectedTerms, preserveExactTerms });
      return { sentence, ...res };
    });

    // Stage 1: src -> en
    const s1Load = await loadDirection(stage1Dir);
    const s1InfStart = performance.now();
    const stage1Outputs = [];
    let segmentedFallback = false;

    for (const entry of maskedEntries) {
      const out = await s1Load.translator(entry.maskedText);
      let s1Text = Array.isArray(out) ? out[0]?.translation_text ?? '' : '';
      if (shouldProtect && entry.tokens.length && countMissingTokens(s1Text, entry.tokens).length > 0) {
        segmentedFallback = true;
        s1Text = await translateSegmentsPreservingTokens(entry.maskedText, entry.tokens, s1Load.translator);
      }
      if (contextEnabled && dictionaryStore) {
        const glossS1 = enforceBidirectionalGlossary(s1Text, {
          sourceText: entry.sentence,
          srcLang: spec.srcLang,
          tgtLang: spec.pivot,
          dictionaryStore,
          domain: context?.domain || null,
        });
        s1Text = glossS1.text;
      }
      stage1Outputs.push(s1Text);
    }
    const s1InfMs = performance.now() - s1InfStart;

    // Stage 2: en -> tgt (auto-disposes Stage 1 model if autoDisposeInactive is true)
    const s2Load = await loadDirection(stage2Dir);
    const s2InfStart = performance.now();
    const rawStage2Outputs = [];
    const restoredSentences = [];
    const combinedMissingTokens = [];
    const combinedMissingTerms = [];
    const combinedAlteredSigns = [];
    const combinedIntegrityWarnings = [];
    const allUnverifiedTerms = [];

    for (let i = 0; i < maskedEntries.length; i += 1) {
      const entry = maskedEntries[i];
      const s1Text = stage1Outputs[i];
      const out = await s2Load.translator(s1Text);
      let s2Text = Array.isArray(out) ? out[0]?.translation_text ?? '' : '';
      if (shouldProtect && entry.tokens.length && countMissingTokens(s2Text, entry.tokens).length > 0) {
        segmentedFallback = true;
        s2Text = await translateSegmentsPreservingTokens(s1Text, entry.tokens, s2Load.translator);
      }
      rawStage2Outputs.push(s2Text);

      if (shouldProtect) {
        const restored = restoreAndValidate({
          translatedText: s2Text,
          sourceText: entry.sentence,
          tokens: entry.tokens,
          protectedTerms: sentenceTerms(protectedTerms, entry.sentence, inputText),
          srcLang: spec.srcLang,
          tgtLang: spec.tgtLang,
        });
        let finalSent = restored.text;
        if (contextEnabled && dictionaryStore) {
          const glossS2 = enforceBidirectionalGlossary(finalSent, {
            sourceText: entry.sentence,
            srcLang: spec.srcLang,
            tgtLang: spec.tgtLang,
            dictionaryStore,
            domain: context?.domain || null,
          });
          finalSent = glossS2.text;
          allUnverifiedTerms.push(...glossS2.unverifiedTerms);
        }
        restoredSentences.push(finalSent);
        combinedMissingTokens.push(...restored.integrity.missingTokens);
        combinedMissingTerms.push(...restored.integrity.missingProtectedTerms);
        combinedAlteredSigns.push(...restored.integrity.alteredSigns);
        combinedIntegrityWarnings.push(...restored.integrity.warnings);
      } else {
        const { integrity } = validateTranslation({ sourceText: entry.sentence, translatedText: s2Text,
          srcLang: spec.srcLang, tgtLang: spec.tgtLang, dictionaryStore, context: {
            protectedTerms: protectedTerms.filter(term => entry.sentence.includes(term)),
          } });
        combinedMissingTerms.push(...integrity.missingProtectedTerms);
        combinedIntegrityWarnings.push(...integrity.warnings);
        restoredSentences.push(s2Text);
      }
    }
    const s2InfMs = performance.now() - s2InfStart;
    const t1 = performance.now();

    let finalText = restoredSentences.join(' ').trim();
    if (!shouldProtect) {
      const { integrity } = restoreAndValidate({ sourceText: inputText, translatedText: finalText,
        protectedTerms, srcLang: spec.srcLang, tgtLang: spec.tgtLang });
      combinedMissingTerms.push(...integrity.missingProtectedTerms);
      combinedIntegrityWarnings.push(...integrity.warnings);
    }
    if (!finalText) combinedIntegrityWarnings.push('Model returned empty translation output.');
    const rawText = rawStage2Outputs.join(' ').trim();
    const pivotIntermediate = stage1Outputs.join(' ').trim();

    const integrityValid =
      combinedMissingTokens.length === 0 &&
      combinedMissingTerms.length === 0 &&
      combinedAlteredSigns.length === 0 &&
      combinedIntegrityWarnings.length === 0;

    const integrity = {
      valid: integrityValid,
      missingTokens: combinedMissingTokens,
      missingProtectedTerms: combinedMissingTerms,
      alteredSigns: combinedAlteredSigns,
      warnings: Array.from(new Set(combinedIntegrityWarnings)),
      requiresReview: !integrityValid,
    };

    const semantic = evaluateSemanticRisk({
      sourceText: inputText,
      translatedText: finalText,
      srcLang: spec.srcLang,
      tgtLang: spec.tgtLang,
      structuralIntegrity: integrity,
      unverifiedGlossaryTerms: allUnverifiedTerms,
      pivot: spec.pivot,
    });

    for (const [i, sentence] of sentences.entries()) {
      const finding = evaluateSemanticRisk({ sourceText: sentence, translatedText: restoredSentences[i],
        srcLang: spec.srcLang, tgtLang: spec.tgtLang });
      if (finding.semanticRisk === 'high' || semantic.semanticRisk === 'low') {
        semantic.semanticRisk = finding.semanticRisk;
      }
      semantic.requiresReview ||= finding.requiresReview;
      semantic.reviewReasons = [...new Set([...semantic.reviewReasons, ...finding.reviewReasons])];
    }
    const warnings = [...integrity.warnings, ...semantic.reviewReasons];
    if (segmentedFallback) warnings.push('MarianMT retried segments separately to preserve protected values.');
    let fallbackApplied = false;
    if (fallbackOnIntegrityFailure && !integrityValid) {
      finalText = inputText;
      fallbackApplied = true;
      warnings.push('Integrity check failed; reverted to source text fallback.');
    }

    const totalLoadMs = s1Load.loadMs + s2Load.loadMs;
    const totalInfMs = s1InfMs + s2InfMs;
    const disposedDirections = Array.from(
      new Set([...s1Load.disposedDirections, ...s2Load.disposedDirections])
    );

    return {
      text: finalText,
      rawText,
      pivotIntermediate,
      warnings: Array.from(new Set(warnings)),
      metrics: {
        direction: spec.direction,
        engineFamily: 'marianmt',
        modelId: `${MODEL_REGISTRY[stage1Dir].localModelId} -> ${MODEL_REGISTRY[stage2Dir].localModelId}`,
        pivot: spec.pivot,
        segmentCount: sentences.length,
        stages: [
          {
            direction: stage1Dir,
            loadMs: Number(s1Load.loadMs.toFixed(1)),
            inferenceMs: Number(s1InfMs.toFixed(1)),
            coldLoad: s1Load.coldLoad,
          },
          {
            direction: stage2Dir,
            loadMs: Number(s2Load.loadMs.toFixed(1)),
            inferenceMs: Number(s2InfMs.toFixed(1)),
            coldLoad: s2Load.coldLoad,
          },
        ],
        totalMs: Number((t1 - t0).toFixed(1)),
        loadMs: Number(totalLoadMs.toFixed(1)),
        inferenceMs: Number(totalInfMs.toFixed(1)),
        coldLoad: s1Load.coldLoad || s2Load.coldLoad,
        activeDirection,
        disposedDirections,
      },
      localization: {
        contextEnabled,
        protectEnabled,
        domain: context?.domain || 'general',
        appliedTerms: [],
        disambiguations: [],
        protectedItems: maskedEntries.flatMap((e) => e.protectedItems),
        segmentedFallback,
        integrity,
        semantic,
        unverifiedTerms: allUnverifiedTerms,
        sourceText: inputText,
        fallbackApplied,
      },
    };
  }

  async function translate({
    text,
    srcLang,
    tgtLang,
    direction,
    engine = null,
    engineFamily = null,
    context = null,
    dictionaryStore = null,
    protect = null,
    fallbackOnIntegrityFailure = false,
  } = {}) {
    const warnings = [];
    const requestedEngine = engine || engineFamily || (pipelineLoader && !indicBundleLoader ? 'marianmt' : defaultEngine);
    const resolvedDir = direction || (srcLang && tgtLang ? `${srcLang}-${tgtLang}` : '');
    const parsedFromDir = resolvedDir.includes('-') ? resolvedDir.split('-') : [srcLang, tgtLang];
    const spec = resolveEngineSpec(srcLang || parsedFromDir[0], tgtLang || parsedFromDir[1], {
      engine: requestedEngine,
    });
    const engineUsed = spec?.engineFamily || 'marianmt';

    if (!spec) {
      throw new Error(
        `Unsupported language pair "${resolvedDir}". Supported directions: ${[
          ...Object.keys(MODEL_REGISTRY),
          ...Object.keys(PIVOT_DIRECTIONS),
          ...Object.keys(INDICTRANS2_DIRECTIONS),
        ].join(', ')}.`
      );
    }

    const inputText = typeof text === 'string' ? text.trim() : '';
    if (!inputText) {
      warnings.push('Empty input text; nothing translated.');
      return {
        text: '',
        rawText: '',
        warnings,
        metrics: {
          direction: spec.direction,
          engineFamily: engineUsed,
          modelId: spec.localModelId || `${spec.stages?.join(' -> ')}`,
          totalMs: 0,
          loadMs: 0,
          inferenceMs: 0,
          coldLoad: false,
          activeDirection,
          disposedDirections: [],
        },
        localization: {
          contextEnabled: Boolean(context?.enabled),
          protectEnabled: Boolean(protect ?? context?.enabled),
          domain: context?.domain || 'general',
          appliedTerms: [],
          disambiguations: [],
          protectedItems: [],
          segmentedFallback: false,
          integrity: {
            valid: true,
            missingTokens: [],
            missingProtectedTerms: [],
            alteredSigns: [],
            warnings: [],
            requiresReview: false,
          },
          semantic: {
            semanticRisk: 'low',
            requiresReview: false,
            isSafetyCritical: false,
            reviewReasons: [],
          },
          sourceText: inputText,
          fallbackApplied: false,
        },
      };
    }

    // Source-language mismatch guard
    const langMatch = validateSourceLanguageMatch(inputText, spec.srcLang);
    if (!langMatch.valid) {
      throw new Error(langMatch.message);
    }

    const contextEnabled = Boolean(context?.enabled);
    const protectEnabled = protect !== null ? Boolean(protect) : contextEnabled;

    if (spec.pivot) {
      return runPivotTranslation({
        spec,
        inputText,
        context,
        dictionaryStore,
        protectEnabled,
        contextEnabled,
        fallbackOnIntegrityFailure,
      });
    }

    const t0 = performance.now();
    const { translator, coldLoad, loadMs, disposedDirections } = engineUsed === 'indictrans2'
      ? await loadIndicBundle(spec) : await loadDirection(spec.direction);
    const tInfStart = performance.now();

    const rawMode = !protectEnabled && !contextEnabled;
    const sentences = splitSentences(inputText, context, dictionaryStore);
    const allAppliedTerms = [];
    const allDisambiguations = [];
    const allProtectedItems = [];
    const combinedMissingTokens = [];
    const combinedMissingTerms = [];
    const combinedAlteredSigns = [];
    const combinedIntegrityWarnings = [];
    const allUnverifiedTerms = [];
    const allReviewReasons = [];
    const advisories = new Set();
    const rawOutputs = [];
    const restoredSentences = [];
    let segmentedFallback = false;
    let highestSemanticRisk = 'low';
    let anySafetyCritical = false;

    const riskRank = { low: 0, medium: 1, high: 2 };

    for (const sentence of sentences) {
      const sentenceContext = { ...context, enabled: contextEnabled,
        protectedTerms: sentenceTerms(context?.protectedTerms || [], sentence, inputText) };
      const prep = rawMode ? {
        preparedText: sentence, tokens: [], appliedTerms: [], disambiguations: [], protectedItems: [], warnings: [],
      } : localizePreprocess(sentence, {
        srcLang: spec.srcLang,
        tgtLang: spec.tgtLang,
        context: sentenceContext,
        dictionaryStore,
        glossaryMasking: engineUsed !== 'indictrans2',
      });
      warnings.push(...prep.warnings);
      allAppliedTerms.push(...prep.appliedTerms);
      allDisambiguations.push(...prep.disambiguations);
      allProtectedItems.push(...prep.protectedItems);

      const output = await translator(prep.preparedText);
      let rawSent = Array.isArray(output) ? output[0]?.translation_text ?? '' : '';
      let post = rawMode ? {
        text: rawSent, unverifiedTerms: [],
        ...validateTranslation({ sourceText: sentence, translatedText: rawSent, srcLang: spec.srcLang,
          tgtLang: spec.tgtLang, context: sentenceContext, dictionaryStore }),
      } : localizePostprocess({
        translatedText: rawSent,
        sourceText: sentence,
        tokens: prep.tokens,
        context: sentenceContext,
        srcLang: spec.srcLang,
        tgtLang: spec.tgtLang,
        dictionaryStore,
      });

      if (post.integrity.missingTokens.length > 0 && prep.tokens.length > 0) {
        segmentedFallback = true;
        rawSent = await translateSegmentsPreservingTokens(prep.preparedText, prep.tokens, translator);
        post = localizePostprocess({
          translatedText: rawSent,
          sourceText: sentence,
          tokens: prep.tokens,
          context: sentenceContext,
          srcLang: spec.srcLang,
          tgtLang: spec.tgtLang,
          dictionaryStore,
        });
      }

      rawOutputs.push(rawSent);
      restoredSentences.push(post.text);
      combinedMissingTokens.push(...post.integrity.missingTokens);
      combinedMissingTerms.push(...post.integrity.missingProtectedTerms);
      combinedAlteredSigns.push(...post.integrity.alteredSigns);
      combinedIntegrityWarnings.push(...post.integrity.warnings);
      allUnverifiedTerms.push(...post.unverifiedTerms);
      allReviewReasons.push(...post.semantic.reviewReasons);
      for (const notice of post.semantic.advisories) advisories.add(notice);
      if (riskRank[post.semantic.semanticRisk] > riskRank[highestSemanticRisk]) {
        highestSemanticRisk = post.semantic.semanticRisk;
      }
      if (post.semantic.isSafetyCritical) anySafetyCritical = true;
    }

    const tInfEnd = performance.now();
    const rawTranslated = rawOutputs.join(' ').trim();
    let finalText = restoredSentences.join(' ').trim();
    if (!finalText) {
      combinedIntegrityWarnings.push('Model returned empty translation output.');
    }

    const integrityValid =
      combinedMissingTokens.length === 0 &&
      combinedMissingTerms.length === 0 &&
      combinedAlteredSigns.length === 0 &&
      combinedIntegrityWarnings.length === 0;

    const semantic = {
      semanticRisk: highestSemanticRisk,
      requiresReview: highestSemanticRisk !== 'low' || !integrityValid || advisories.size > 0,
      advisories: [...advisories],
      isSafetyCritical: anySafetyCritical,
      reviewReasons: Array.from(new Set(allReviewReasons)),
    };

    warnings.push(...combinedIntegrityWarnings, ...semantic.reviewReasons);
    if (segmentedFallback) warnings.push(engineUsed + ' retried segments separately to preserve protected values.');

    let fallbackApplied = false;
    if (fallbackOnIntegrityFailure && !integrityValid) {
      finalText = inputText;
      fallbackApplied = true;
      warnings.push('Integrity check failed; reverted to source text fallback.');
    }

    return {
      text: finalText,
      rawText: rawTranslated,
      warnings: Array.from(new Set(warnings)),
      metrics: {
        direction: spec.direction,
        engineFamily: engineUsed,
        modelId: spec.localModelId,
        segmentCount: sentences.length,
        totalMs: Number((tInfEnd - t0).toFixed(1)),
        loadMs: Number(loadMs.toFixed(1)),
        inferenceMs: Number((tInfEnd - tInfStart).toFixed(1)),
        coldLoad,
        activeDirection,
        disposedDirections,
      },
      localization: {
        contextEnabled,
        protectEnabled,
        domain: context?.domain || 'general',
        appliedTerms: allAppliedTerms,
        disambiguations: allDisambiguations,
        protectedItems: allProtectedItems,
        segmentedFallback,
        integrity: {
          valid: integrityValid,
          missingTokens: combinedMissingTokens,
          missingProtectedTerms: combinedMissingTerms,
          alteredSigns: combinedAlteredSigns,
          warnings: Array.from(new Set(combinedIntegrityWarnings)),
          requiresReview: !integrityValid,
        },
        semantic,
        unverifiedTerms: allUnverifiedTerms,
        sourceText: inputText,
        fallbackApplied,
      },
    };
  }

  function getStatus() {
    const loadedModels = [...models.keys()];
    const modelStatus = loadingModel ? 'Loading: ' + loadingModel :
      'Model loaded: ' + (loadedModels.join(', ') || 'None');
    return {
      modelStatus,
      activeDirection,
      activeEngineFamily,
      activeIndicBundleId,
      loadingModel,
      loadedModels,
      loadedDirections: [...models.keys()].filter(key => MODEL_REGISTRY[key]),
      loadedIndicBundles: [...models.keys()].filter(key => INDICTRANS2_BUNDLES[key]),
      supportedDirections: [
        ...Object.keys(MODEL_REGISTRY),
        ...Object.keys(PIVOT_DIRECTIONS),
      ],
    };
  }

  return {
    translate: serialized(translate),
    loadDirection: serialized(loadDirection),
    loadIndicBundle: serialized(loadIndicBundle),
    disposeDirection: serialized(dir => release(dir === activeDirection && activeIndicBundleId ? activeIndicBundleId : dir)),
    disposeIndicBundle: serialized(release),
    disposeInactive: serialized(disposeInactive),
    unloadAll: serialized(() => disposeInactive(null)),
    unloadUnavailable: serialized(unloadUnavailable),
    subscribe(listener) {
      listeners.add(listener);
      listener(getStatus());
      return () => listeners.delete(listener);
    },
    getStatus,
  };
}
