import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDictionaryStore } from '../src/localization/index.js';
import { createTranslationEngine } from '../src/translator/engine.js';
import {
  CHRF_PLUS_PLUS_SPEC,
  computeChrF,
  computeChrFPlusPlus,
  measureGlossaryAccuracy,
  evaluateStructuralIntegrity,
  evaluateChunkStream,
  runEvaluationSuite,
  exportEvaluationJson,
  exportEvaluationCsv,
} from '../src/evaluation/index.js';

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.resolve(relPath), 'utf8'));
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function traceStream(chunks, protectedTerms = []) {
  const calls = [];
  const result = await evaluateChunkStream({
    chunks, srcLang: 'en', tgtLang: 'ml', context: { enabled: true, protectedTerms },
    engine: { async translate({ text, context }) {
      calls.push([text, context.protectedTerms]);
      return { text, warnings: ['checked ' + text] };
    } },
  });
  assert.equal(result.sourceText, chunks.join(''));
  assert.equal(result.segmentCount, calls.length);
  assert.deepEqual(result.warnings, calls.map(([text]) => 'checked ' + text));
  return { calls, text: result.outputText };
}

await test('chunked decimals, signed units and IDs match whole sentences', async () => {
  const { chunks, context } = readJson('starter-kit/evaluation/optional_chunks.json');
  const source = chunks.join('');
  const actual = await traceStream(chunks, context.protectedTerms);
  assert.equal(actual.text, source);
  assert.deepEqual(actual.calls, [
    ['INV-03 exported 125.4 kWh today.', ['125.4 kWh', 'INV-03']],
    ['The meter showed -2.5 kW.', ['-2.5 kW']],
    ['Do not restart until the fault is resolved.', []],
  ]);
  assert.deepEqual(await traceStream([source], context.protectedTerms), actual);
});

await test('every split preserves placeholders, abbreviations, technical names and punctuation', async () => {
  const terms = ['AC. Grid', 'INV-03'];
  const first = 'Dr. Rao checked {{site.id}} at AC. Grid: -0.25 kWp!';
  const source = first + ' INV-03? Yes। Final 3.5%';
  const expected = { text: source, calls: [[first, ['AC. Grid']], ['INV-03?', ['INV-03']], ['Yes।', []], ['Final 3.5%', []]] };
  for (let i = 0; i <= source.length; i++) {
    assert.deepEqual(await traceStream([source.slice(0,i), source.slice(i)], terms), expected);
  }
  assert.deepEqual(await traceStream([...source], terms), expected);
});

await test('drains several sentences and flushes trailing fragments exactly once', async () => {
  assert.deepEqual((await traceStream(['One. Two!\nThree? ', '', 'Four.',''])).calls,
    [['One.', []], ['Two!', []], ['Three?', []], ['Four.', []]]);
  assert.deepEqual((await traceStream([' ', '', '\n'])).calls, []);
  assert.deepEqual((await traceStream([])).calls, []);
});

await test('optional streams include actual engine, loading and CSV evidence without references', async () => {
  const chunkConfig = readJson('starter-kit/evaluation/optional_chunks.json');
  const report = await runEvaluationSuite({
    directions: [], chunkConfig, engineFamily: 'indictrans2',
    engine: { async translate({ text, engine }) {
      assert.equal(engine, 'indictrans2');
      return { text, metrics: { engineFamily: engine, coldLoad: false, loadMs: 0 } };
    } },
  });
  for (const direction of ['en-ml', 'en-hi']) {
    const stream = report.chunkResults[direction];
    assert.equal(stream.structural.numericIntegrity, 100);
    assert.equal(stream.structural.signedUnitPreservation, 100);
    assert.equal(stream.semantic.chrfPlusPlus, null);
    assert.deepEqual(stream.enginesUsed, ['indictrans2']);
    assert.ok(exportEvaluationCsv(report).includes(direction + ',optional_chunks,enhanced,stream,battery_management,false,0,'));
  }
});

await test('computes chrF and chrF++ deterministically on English, Malayalam, and Hindi Unicode text', () => {
  assert.equal(CHRF_PLUS_PLUS_SPEC.metric, 'chrF++');
  assert.equal(computeChrF('Clean the solar panels.', 'Clean the solar panels.'), 100);
  assert.equal(computeChrFPlusPlus('സൗര പാനലുകൾ വൃത്തിയാക്കുക.', 'സൗര പാനലുകൾ വൃത്തിയാക്കുക.'), 100);
  assert.equal(computeChrFPlusPlus('इन्वर्टर की जांच करें।', 'इन्वर्टर की जांच करें।'), 100);
  assert.equal(computeChrFPlusPlus('', 'non-empty'), 0);

  const partial = computeChrFPlusPlus('Check the solar inverter today.', 'Check the solar inverter tomorrow.');
  assert.ok(partial > 50 && partial < 95, `Expected partial chrF++ score in (50,95), got ${partial}`);
});

await test('separates semantic glossary accuracy from structural integrity checks', () => {
  const store = createDictionaryStore({
    categories: readJson('starter-kit/dictionaries/categories.json'),
    glossary: readJson('starter-kit/dictionaries/glossary.json'),
    contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
  });
  store.upsertGlossaryTerm({
    term: 'inverter',
    preferredTranslations: { ml: 'ഇൻവെർട്ടർ' },
    domains: ['solar'],
  });

  const glossOk = measureGlossaryAccuracy('Check inverter INV-03.', 'ഇൻവെർട്ടർ INV-03 പരിശോധിക്കുക.', {
    dictionaryStore: store,
    domain: 'solar',
    tgtLang: 'ml',
  });
  assert.equal(glossOk.accuracy, 100);

  const brokenStruct = evaluateStructuralIntegrity(
    'Do not restart {{proposalId}} INV-03 while grid export is -2.5 kW.',
    'Restart INV-03 while grid import is 2.5 kW.',
    { srcLang: 'en', tgtLang: 'en', preserveExactTerms: ['kW'] }
  );
  assert.equal(brokenStruct.passed, false);
  assert.equal(brokenStruct.placeholderPreservation, 0);
  assert.equal(brokenStruct.negationConsistent, false);
  assert.equal(brokenStruct.energyFlowConsistent, false);
  assert.ok(brokenStruct.integrityFailures.length >= 3);
});

await test('runs evaluation suite across all 4 directions without passing reference outputs to inference', async () => {
  const samples = [
    {
      id: 'T01',
      context: { domain: 'solar', protectedTerms: ['INV-03', '20%'] },
      files: { en: 't01_en', ml: 't01_ml', hi: 't01_hi' },
    },
    {
      id: 'T04',
      context: { domain: 'solar', protectedTerms: [] },
      files: { en: 't04_en', ml: 't04_ml', hi: 't04_hi' },
    },
  ];
  const textsByPath = {
    t01_en: 'Inverter INV-03 output fell by 20%.',
    t01_ml: 'മലയാളം_സെന്റിനൽ INV-03 20%',
    t01_hi: 'हिन्दी_सेंटिनेल INV-03 20%',
    t04_en: 'Check the string before testing.',
    t04_ml: 'മലയാളം_ടി04_സോളാർ',
    t04_hi: 'हिन्दी_टी04_सोलर',
  };

  const seenInferenceCalls = [];
  const engine = createTranslationEngine({
    pipelineLoader: async (spec) => {
      const fn = async (input) => {
        seenInferenceCalls.push({ direction: spec.direction, input });
        return [{ translation_text: `[${spec.direction}] ${input}` }];
      };
      fn.dispose = async () => {};
      return fn;
    },
  });

  const store = createDictionaryStore({
    categories: readJson('starter-kit/dictionaries/categories.json'),
    glossary: readJson('starter-kit/dictionaries/glossary.json'),
    contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
  });

  const report = await runEvaluationSuite({
    engine,
    samples,
    textsByPath,
    dictionaryStore: store,
    catalogJson: readJson('public/packs/catalog.json'),
    externalRequestsCount: 0,
  });

  // Verify reference outputs for a direction are NEVER leaked into inference inputs for that direction
  for (const { direction, input } of seenInferenceCalls) {
    if (direction === 'en-ml' || direction === 'en-hi') {
      assert.equal(input.includes('മലയാളം_സെന്റിനൽ'), false);
      assert.equal(input.includes('हिन्दी_सेंटिनेल'), false);
      assert.equal(input.includes('മലയാളം_ടി04_സോളാർ'), false);
      assert.equal(input.includes('हिन्दी_टी04_सोलर'), false);
    } else {
      assert.equal(input.includes('Inverter INV-03 output'), false);
      assert.equal(input.includes('Check the string'), false);
    }
  }

  for (const dir of ['en-ml', 'ml-en', 'en-hi', 'hi-en']) {
    assert.ok(report.aggregates[dir].baseline);
    assert.ok(report.aggregates[dir].enhanced);
    assert.ok(report.aggregates[dir].modelSizeBytes > 0);
  }

  // T04 solar, sewing, and neutral contexts all evaluated for en-ml and en-hi
  const t04MlContexts = report.sampleResults
    .filter((r) => r.direction === 'en-ml' && r.sampleId === 'T04')
    .map((r) => r.contextLabel);
  assert.deepEqual(t04MlContexts, ['context-off', 'solar', 'sewing', 'neutral']);

  const jsonStr = exportEvaluationJson(report);
  const csvStr = exportEvaluationCsv(report);
  assert.ok(JSON.parse(jsonStr).aggregates['en-ml']);
  assert.ok(csvStr.startsWith('direction,sampleId,mode,contextLabel,domain,'));
  assert.ok(csvStr.includes('en-ml,T04,enhanced,sewing,general'));
});

await test('regression: evaluates unseen ml-en negation and conditional അല്ലെങ്കിൽ accurately', () => {
  const droppedNeg = evaluateStructuralIntegrity(
    'അംഗീകൃത സർവീസ് ഷെഡ്യൂൾ മാറ്റാൻ പാടില്ല.',
    'Change the approved service schedule.',
    { srcLang: 'ml', tgtLang: 'en' }
  );
  assert.equal(droppedNeg.negationConsistent, false);
  assert.equal(droppedNeg.passed, false);

  const keptNeg = evaluateStructuralIntegrity(
    'അംഗീകൃത സർവീസ് ഷെഡ്യൂൾ മാറ്റാൻ പാടില്ല.',
    'Do not change the approved service schedule.',
    { srcLang: 'ml', tgtLang: 'en' }
  );
  assert.equal(keptNeg.negationConsistent, true);
  assert.equal(keptNeg.passed, true);

  const conditionalOr = evaluateStructuralIntegrity(
    'ഇൻവെർട്ടർ പരിശോധിക്കുക അല്ലെങ്കിൽ കേബിൾ പരിശോധിക്കുക.',
    'Check the inverter or inspect the cable.',
    { srcLang: 'ml', tgtLang: 'en' }
  );
  assert.equal(conditionalOr.negationConsistent, true);
  assert.equal(conditionalOr.passed, true);
});

console.log(`ALL_EVALUATION_TESTS_PASSED (${passed})`);
