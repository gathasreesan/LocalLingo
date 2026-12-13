import { splitSentences, sentenceTerms } from '../translator/sentences.js';
import { CHRF_PLUS_PLUS_SPEC, evaluateSampleMetrics } from './metrics.js';
import { MODEL_REGISTRY, resolveEngineSpec } from '../translator/modelRegistry.js';

export const ALL_EVALUATION_DIRECTIONS = ['en-ml', 'ml-en', 'en-hi', 'hi-en', 'ml-hi', 'hi-ml'];

function average(nums) {
  const valid = nums.filter((n) => typeof n === 'number' && Number.isFinite(n));
  if (!valid.length) return null;
  return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2));
}

function median(nums) {
  const valid = nums.filter((n) => typeof n === 'number' && Number.isFinite(n)).sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  const val = valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  return Number(val.toFixed(2));
}

function percentile(nums, p) {
  const valid = nums.filter((n) => typeof n === 'number' && Number.isFinite(n)).sort((a, b) => a - b);
  if (!valid.length) return null;
  const idx = Math.min(valid.length - 1, Math.max(0, Math.ceil((p / 100) * valid.length) - 1));
  return Number(valid[idx].toFixed(2));
}

function sumAssetBytes(asset) {
  return (asset?.files || []).reduce((s, f) => s + Number(f.size || 0), 0);
}

function getModelInfoByDirection(catalogJson, directions, engineFamily = 'auto') {
  const info = {};
  const assetsById = new Map((catalogJson?.assets || []).map((a) => [a.id, a]));
  const ortRuntimeBytes = sumAssetBytes(assetsById.get('ort-wasm-runtime'));

  for (const dir of directions) {
    const [src, tgt] = dir.split('-');
    const spec = resolveEngineSpec(src, tgt, { engine: engineFamily || 'auto' });
    if (!spec) continue;
    let modelSizeBytes = 0;
    let modelId = spec.localModelId || null;

    if (spec.engineFamily === 'indictrans2' && spec.bundleId) {
      modelSizeBytes = sumAssetBytes(assetsById.get(spec.bundleId));
      modelId = spec.bundleId;
    } else if (spec.pivot && Array.isArray(spec.stages)) {
      const stageIds = spec.stages.map((st) => MODEL_REGISTRY[st]?.localModelId).filter(Boolean);
      modelSizeBytes = stageIds.reduce((sum, id) => sum + sumAssetBytes(assetsById.get(id)), 0);
      modelId = stageIds.join(' -> ');
    } else if (spec.localModelId) {
      modelSizeBytes = sumAssetBytes(assetsById.get(spec.localModelId));
    }

    info[dir] = {
      modelSizeBytes,
      modelId,
      engineFamily: spec.engineFamily,
      ortRuntimeBytes,
    };
  }
  return { byDirection: info, ortRuntimeBytes };
}

/**
 * Optional chunk-mode helper: buffers incoming fragments until complete
 * sentences or endOfInput so protected numbers/IDs/units are never split.
 */
export async function evaluateChunkStream({
  engine,
  chunks = [],
  engineFamily,
  srcLang,
  tgtLang,
  context,
  dictionaryStore,
} = {}) {
  let buffer = '';
  const emitted = [];
  const t0 = performance.now();
  let firstSegmentMs = null;

  const sourceText = chunks.join('');
  for (const [i, chunk] of chunks.entries()) {
    buffer += chunk;
    const partial = i < chunks.length - 1;
    // A trailing period needs lookahead. Keep the unfinished tail until whitespace or EOF.
    const sentences = splitSentences(buffer, context, dictionaryStore, partial);
    buffer = partial ? sentences.pop() : '';
    for (const sentence of sentences) {
      const text = sentence.trim();
      if (!text) continue;
      const protectedTerms = sentenceTerms(context?.protectedTerms || [], text, sourceText);
      emitted.push(await engine.translate({
        text, srcLang, tgtLang, engine: engineFamily, context: { ...context, protectedTerms }, dictionaryStore,
      }));
      if (firstSegmentMs === null) {
        firstSegmentMs = Number((performance.now() - t0).toFixed(1));
      }
    }
  }

  const combinedText = emitted.map((r) => r.text).join(' ').trim();
  const totalMs = Number((performance.now() - t0).toFixed(1));
  return {
    sourceText,
    outputText: combinedText,
    segmentCount: emitted.length,
    firstSegmentMs,
    enginesUsed: [...new Set(emitted.map(r => r.metrics?.engineFamily).filter(Boolean))],
    coldLoad: emitted[0]?.metrics?.coldLoad,
    loadMs: emitted.length && emitted.every(r => Number.isFinite(r.metrics?.loadMs))
      ? Number(emitted.reduce((sum,r) => sum + r.metrics.loadMs, 0).toFixed(1)) : null,
    totalMs,
    warnings: emitted.flatMap((r) => r.warnings || []),
  };
}

/**
 * Evaluates all four directions (en-ml, ml-en, en-hi, hi-en) comparing
 * baseline (context OFF) vs enhanced (context ON), including T04 under
 * solar, sewing, and neutral contexts.
 * Reference texts are used strictly post-inference for scoring.
 */
export async function runEvaluationSuite({
  engine,
  samples = [],
  textsByPath = {},
  dictionaryStore = null,
  catalogJson = null,
  directions = ['en-ml', 'ml-en', 'en-hi', 'hi-en'],
  engineFamily = 'auto',
  isolateColdStart = true,
  onAfterSample = null,
  chunkConfig = null,
  externalRequestsCount = 0,
} = {}) {
  if (!engine) {
    throw new Error('Evaluation runner requires a translation engine.');
  }

  const { byDirection: modelInfo, ortRuntimeBytes } = getModelInfoByDirection(
    catalogJson,
    directions,
    engineFamily
  );
  const sampleResults = [];
  let observedEngineFamily = null;
  const translateEngineOpt = engineFamily && engineFamily !== 'auto' ? engineFamily : undefined;

  for (const dir of directions) {
    const [srcLang, tgtLang] = dir.split('-');

    // Pass 1: Baseline (context OFF) with matched cold start
    if (isolateColdStart && typeof engine.unloadAll === 'function') {
      await engine.unloadAll();
    }
    for (const sample of samples) {
      const srcPath = sample.files?.[srcLang];
      const refPath = sample.files?.[tgtLang];
      const sourceText = (srcPath && textsByPath[srcPath] ? textsByPath[srcPath] : '').trim();
      const referenceText = refPath && textsByPath[refPath] ? textsByPath[refPath].trim() : null;
      if (!sourceText) continue;

      const protectedTerms = Array.isArray(sample.context?.protectedTerms)
        ? sample.context.protectedTerms
        : [];
      const domain = sample.context?.domain || 'general';

      const baselineOut = await engine.translate({
        text: sourceText,
        srcLang,
        tgtLang,
        ...(translateEngineOpt ? { engine: translateEngineOpt } : {}),
        context: { enabled: false },
      });
      if (!observedEngineFamily && baselineOut.metrics?.engineFamily) {
        observedEngineFamily = baselineOut.metrics.engineFamily;
      }

      const baselineEval = evaluateSampleMetrics({
        sourceText,
        referenceText,
        outputText: baselineOut.text,
        srcLang,
        tgtLang,
        protectedTerms,
        dictionaryStore,
        domain,
      });

      const row = {
        direction: dir,
        sampleId: sample.id,
        mode: 'baseline',
        contextLabel: 'context-off',
        domain: 'none',
        engineFamily: baselineOut.metrics?.engineFamily || null,
        modelId: baselineOut.metrics?.modelId || null,
        sourceText,
        referenceText,
        outputText: baselineOut.text,
        coldLoad: baselineOut.metrics.coldLoad,
        loadMs: baselineOut.metrics.loadMs,
        inferenceMs: baselineOut.metrics.inferenceMs,
        totalMs: baselineOut.metrics.totalMs,
        warnings: baselineOut.warnings,
        ...baselineEval,
      };
      sampleResults.push(row);
      if (onAfterSample) await onAfterSample(row);
    }

    // Pass 2: Enhanced (context ON) with matched cold start
    if (isolateColdStart && typeof engine.unloadAll === 'function') {
      await engine.unloadAll();
    }
    for (const sample of samples) {
      const srcPath = sample.files?.[srcLang];
      const refPath = sample.files?.[tgtLang];
      const sourceText = (srcPath && textsByPath[srcPath] ? textsByPath[srcPath] : '').trim();
      const referenceText = refPath && textsByPath[refPath] ? textsByPath[refPath].trim() : null;
      if (!sourceText) continue;

      const protectedTerms = Array.isArray(sample.context?.protectedTerms)
        ? sample.context.protectedTerms
        : [];
      const domain = sample.context?.domain || 'general';

      const enhancedContext =
        sample.id === 'T04' && srcLang === 'en'
          ? { enabled: true, domain: 'solar', hint: 'photovoltaic equipment', protectedTerms }
          : { enabled: true, domain, protectedTerms };

      const enhancedOut = await engine.translate({
        text: sourceText,
        srcLang,
        tgtLang,
        ...(translateEngineOpt ? { engine: translateEngineOpt } : {}),
        context: enhancedContext,
        dictionaryStore,
      });
      if (!observedEngineFamily && enhancedOut.metrics?.engineFamily) {
        observedEngineFamily = enhancedOut.metrics.engineFamily;
      }

      const enhancedEval = evaluateSampleMetrics({
        sourceText,
        referenceText,
        outputText: enhancedOut.text,
        srcLang,
        tgtLang,
        protectedTerms,
        dictionaryStore,
        domain: enhancedContext.domain,
      });

      const enhRow = {
        direction: dir,
        sampleId: sample.id,
        mode: 'enhanced',
        contextLabel: sample.id === 'T04' && srcLang === 'en' ? 'solar' : 'context-on',
        domain: enhancedContext.domain,
        engineFamily: enhancedOut.metrics?.engineFamily || null,
        modelId: enhancedOut.metrics?.modelId || null,
        sourceText,
        referenceText,
        outputText: enhancedOut.text,
        coldLoad: enhancedOut.metrics.coldLoad,
        loadMs: enhancedOut.metrics.loadMs,
        inferenceMs: enhancedOut.metrics.inferenceMs,
        totalMs: enhancedOut.metrics.totalMs,
        warnings: enhancedOut.warnings,
        disambiguations: enhancedOut.localization?.disambiguations || [],
        appliedTerms: enhancedOut.localization?.appliedTerms || [],
        segmentedFallback: Boolean(enhancedOut.localization?.segmentedFallback),
        ...enhancedEval,
      };
      sampleResults.push(enhRow);
      if (onAfterSample) await onAfterSample(enhRow);

      // T04 alternate contexts (sewing & neutral) on identical English text
      if (sample.id === 'T04' && srcLang === 'en') {
        const altSpecs = [
          { label: 'sewing', domain: 'general', hint: 'sewing instructions' },
          { label: 'neutral', domain: 'general', hint: '' },
        ];
        for (const alt of altSpecs) {
          const altOut = await engine.translate({
            text: sourceText,
            srcLang,
            tgtLang,
            ...(translateEngineOpt ? { engine: translateEngineOpt } : {}),
            context: { enabled: true, domain: alt.domain, hint: alt.hint, protectedTerms },
            dictionaryStore,
          });
          // Regional reference for T04 is solar-context only, so omit referenceText for sewing/neutral
          const altEval = evaluateSampleMetrics({
            sourceText,
            referenceText: null,
            outputText: altOut.text,
            srcLang,
            tgtLang,
            protectedTerms,
            dictionaryStore,
            domain: alt.domain,
          });
          const altRow = {
            direction: dir,
            sampleId: sample.id,
            mode: 'enhanced',
            contextLabel: alt.label,
            domain: alt.domain,
            hint: alt.hint,
            engineFamily: altOut.metrics?.engineFamily || null,
            modelId: altOut.metrics?.modelId || null,
            sourceText,
            referenceText: null,
            outputText: altOut.text,
            coldLoad: altOut.metrics.coldLoad,
            loadMs: altOut.metrics.loadMs,
            inferenceMs: altOut.metrics.inferenceMs,
            totalMs: altOut.metrics.totalMs,
            warnings: altOut.warnings,
            disambiguations: altOut.localization?.disambiguations || [],
            ...altEval,
          };
          sampleResults.push(altRow);
          if (onAfterSample) await onAfterSample(altRow);
        }
      }
    }
  }

  let chunkResults = null;
  if (chunkConfig && Array.isArray(chunkConfig.chunks)) {
    chunkResults = {};
    for (const tgtLang of ['ml', 'hi']) {
      const chunkRun = await evaluateChunkStream({
        engine,
        chunks: chunkConfig.chunks,
        engineFamily: translateEngineOpt,
        srcLang: chunkConfig.sourceLanguage || 'en',
        tgtLang,
        context: { ...(chunkConfig.context || {}), enabled: true },
        dictionaryStore,
      });
      const metrics = evaluateSampleMetrics({
        sourceText: chunkRun.sourceText,
        outputText: chunkRun.outputText,
        srcLang: chunkConfig.sourceLanguage || 'en',
        tgtLang,
        protectedTerms: chunkConfig.context?.protectedTerms || [],
        dictionaryStore,
        domain: chunkConfig.context?.domain || 'battery_management',
      });
      chunkResults[`en-${tgtLang}`] = {
        ...chunkRun, ...metrics, domain: chunkConfig.context?.domain || 'battery_management',
        generatedAt: new Date().toISOString(),
      };
    }
  }

  const effectiveInfo =
    observedEngineFamily && observedEngineFamily !== engineFamily
      ? getModelInfoByDirection(catalogJson, directions, observedEngineFamily)
      : { byDirection: modelInfo, ortRuntimeBytes };

  // Aggregate per direction and mode (excluding T04 sewing/neutral from solar-reference averages)
  const aggregates = {};
  for (const dir of directions) {
    const dirInfo = effectiveInfo.byDirection[dir] || {};
    aggregates[dir] = {
      engineFamily: observedEngineFamily || dirInfo.engineFamily || null,
      modelId: dirInfo.modelId || null,
      modelSizeBytes: dirInfo.modelSizeBytes || null,
      ortRuntimeBytes: effectiveInfo.ortRuntimeBytes || null,
      baseline: aggregateSlice(
        sampleResults.filter((r) => r.direction === dir && r.mode === 'baseline')
      ),
      enhanced: aggregateSlice(
        sampleResults.filter(
          (r) => r.direction === dir && r.mode === 'enhanced' && r.contextLabel !== 'sewing' && r.contextLabel !== 'neutral'
        )
      ),
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    engineFamily: observedEngineFamily || engineFamily,
    ortRuntimeBytes: effectiveInfo.ortRuntimeBytes || null,
    directions,
    isolateColdStart: Boolean(isolateColdStart),
    metricSpec: CHRF_PLUS_PLUS_SPEC,
    externalRequestsCount,
    aggregates,
    sampleResults,
    chunkResults,
  };
}

function aggregateSlice(rows) {
  if (!rows.length) return null;
  const coldRow = rows.find((r) => r.coldLoad);
  const warmRows = rows.filter((r) => !r.coldLoad);
  const integrityFailuresCount = rows.filter((r) => !r.structural.passed).length;
  const warmTotals = warmRows.map((r) => r.totalMs);

  return {
    sampleCount: rows.length,
    warmSampleCount: warmRows.length,
    coldLoadMs: coldRow ? coldRow.loadMs : 0,
    coldTotalMs: coldRow ? coldRow.totalMs : 0,
    warmMeanInferenceMs: average(warmRows.map((r) => r.inferenceMs)),
    warmMedianTotalMs: median(warmTotals),
    warmP95TotalMs: percentile(warmTotals, 95),
    meanTotalMs: average(rows.map((r) => r.totalMs)),
    semantic: {
      meanChrF: average(rows.map((r) => r.semantic.chrf)),
      meanChrFPlusPlus: average(rows.map((r) => r.semantic.chrfPlusPlus)),
      meanGlossaryAccuracy: average(rows.map((r) => r.semantic.glossaryAccuracy)),
    },
    structural: {
      passRate: Number((((rows.length - integrityFailuresCount) / rows.length) * 100).toFixed(2)),
      integrityFailuresCount,
      meanPlaceholderPreservation: average(rows.map((r) => r.structural.placeholderPreservation)),
      meanNumericIntegrity: average(rows.map((r) => r.structural.numericIntegrity)),
      meanSignedUnitPreservation: average(rows.map((r) => r.structural.signedUnitPreservation)),
      negationPassRate: Number(
        ((rows.filter((r) => r.structural.negationConsistent).length / rows.length) * 100).toFixed(2)
      ),
      energyFlowPassRate: Number(
        ((rows.filter((r) => r.structural.energyFlowConsistent).length / rows.length) * 100).toFixed(2)
      ),
    },
  };
}

function csvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportEvaluationJson(report) {
  return JSON.stringify(report, null, 2);
}

export function exportEvaluationCsv(report) {
  const headers = [
    'direction',
    'sampleId',
    'mode',
    'contextLabel',
    'domain',
    'coldLoad',
    'loadMs',
    'inferenceMs',
    'totalMs',
    'chrf',
    'chrfPlusPlus',
    'glossaryAccuracy',
    'structuralPassed',
    'placeholderPreservation',
    'numericIntegrity',
    'signedUnitPreservation',
    'negationConsistent',
    'energyFlowConsistent',
    'integrityFailures',
    'outputText',
  ];

  const lines = [headers.join(',')];
  const chunks = Object.entries(report.chunkResults || {}).map(([direction, result]) => ({
    ...result, direction, sampleId: 'optional_chunks', mode: 'enhanced', contextLabel: 'stream',
  }));
  for (const r of [...(report.sampleResults || []), ...chunks]) {
    lines.push(
      [
        r.direction,
        r.sampleId,
        r.mode,
        r.contextLabel,
        r.domain,
        r.coldLoad,
        r.loadMs,
        r.inferenceMs,
        r.totalMs,
        r.semantic.chrf ?? '',
        r.semantic.chrfPlusPlus ?? '',
        r.semantic.glossaryAccuracy ?? '',
        r.structural.passed,
        r.structural.placeholderPreservation,
        r.structural.numericIntegrity,
        r.structural.signedUnitPreservation,
        r.structural.negationConsistent,
        r.structural.energyFlowConsistent,
        (r.structural.integrityFailures || []).join('; '),
        r.outputText,
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
