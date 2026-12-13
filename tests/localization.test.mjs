import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  createDictionaryStore,
  protectContent,
  applyDomainAndContext,
  restoreAndValidate,
  localizePreprocess,
  localizePostprocess,
  validateSourceLanguageMatch,
  matchGlossaryInSource,
  enforceBidirectionalGlossary,
  evaluateSemanticRisk,
  validateTranslation,
} from '../src/localization/index.js';
import { verifyGeneration, TranslationLimitError } from '../src/translator/indictransRunner.js';
import { createTranslationEngine } from '../src/translator/engine.js';
import {
  preprocessIndicTrans2,
  postprocessIndicTrans2,
  transliterateScript,
} from '../src/translator/indicProcessor.js';

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.resolve(relPath), 'utf8'));
}

function loadStarterStore() {
  return createDictionaryStore({
    categories: readJson('starter-kit/dictionaries/categories.json'),
    glossary: readJson('starter-kit/dictionaries/glossary.json'),
    contextExamples: readJson('starter-kit/dictionaries/context_examples.json'),
    packCategories: {
      ml: readJson('starter-kit/packs/ml/categories.json'),
      hi: readJson('starter-kit/packs/hi/categories.json'),
    },
    packGlossaries: {
      ml: readJson('starter-kit/packs/ml/glossary.json'),
      hi: readJson('starter-kit/packs/hi/glossary.json'),
    },
  });
}

let passed = 0;
await test('rejects conflicting or malformed glossary imports before changing saved data', () => {
  const store = loadStarterStore();
  const original = store.exportState();
  for (const bad of [{term: original.glossary.terms[0].term.toUpperCase()}, {term:'QA', domains:'solar'},
    {term:'QA', preferredTranslations:{hi:42}}]) {
    const copy = structuredClone(original);
    copy.glossary.terms.push(bad);
    assert.throws(() => store.importState(copy), /glossary/);
    assert.deepEqual(store.exportState(), original);
  }
});
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('loads starter-kit dictionaries and resolves/edits categories without mutating source', () => {
  const store = loadStarterStore();
  assert.deepEqual(store.resolveCategory('plantCategory', 'residential', 'ml'), {
    value: 'ഗാർഹിക',
    missing: false,
    canonicalId: 'residential',
    locale: 'ml',
  });
  assert.deepEqual(store.resolveCategory('plantCategory', 'industrial', 'hi'), {
    value: 'औद्योगिक',
    missing: false,
    canonicalId: 'industrial',
    locale: 'hi',
  });

  const missingFreq = store.resolveCategory('serviceFrequency', 'annual', 'ml');
  assert.equal(missingFreq.missing, true);
  assert.equal(missingFreq.value, 'Annual');

  store.setCategoryTranslation('ml', 'serviceFrequency', 'annual', 'വാർഷിക');
  assert.deepEqual(store.resolveCategory('serviceFrequency', 'annual', 'ml'), {
    value: 'വാർഷിക',
    missing: false,
    canonicalId: 'annual',
    locale: 'ml',
  });

  const preserveExact = store.getPreserveExactTerms();
  for (const term of ['kW', 'kWp', 'kWh', 'SOC', 'MPPT', 'DC', 'AC']) {
    assert.ok(preserveExact.includes(term), `Missing preserveExact term ${term}`);
  }
});

await test('protects and restores placeholders, URLs, IDs, dates, currency, signed units, and preserveExact terms', () => {
  const store = loadStarterStore();
  const source =
    'Prepared for {{customerName}} ({{proposalId}}): INV-03 at https://solyield.example.com/site/039 exported 125.4 kWh, meter -2.5 kW, SOC 85%, MPPT DC/AC, fee INR 12500 valid until 31 January 2027 at 4:30 PM.';

  const prep = localizePreprocess(source, {
    srcLang: 'en',
    tgtLang: 'ml',
    context: { enabled: false },
    dictionaryStore: store,
  });

  const originals = prep.tokens.map((t) => t.original);
  for (const expected of [
    '{{customerName}}',
    '{{proposalId}}',
    'INV-03',
    'https://solyield.example.com/site/039',
    '125.4 kWh',
    '-2.5 kW',
    'SOC',
    '85%',
    'MPPT',
    'DC',
    'AC',
    'INR 12500',
    '31 January 2027',
    '4:30 PM',
  ]) {
    assert.ok(originals.includes(expected), `Expected protected token for "${expected}", got ${JSON.stringify(originals)}`);
    assert.equal(prep.preparedText.includes(expected), false, `Token "${expected}" leaked unmasked into preparedText`);
  }

  // Simulate target text reordering placeholders with minor whitespace spacing in one token
  const simulatedTranslated = `${prep.tokens[0].placeholder} / ${prep.tokens[1].placeholder}: ${prep.tokens.slice(2).map((t) => t.placeholder).join(' ')}`.replace(
    prep.tokens[5].placeholder,
    ` ${prep.tokens[5].placeholder.slice(0, 3)} ${prep.tokens[5].placeholder.slice(3)} `
  );

  const post = localizePostprocess({
    translatedText: simulatedTranslated,
    sourceText: source,
    tokens: prep.tokens,
    srcLang: 'en',
    tgtLang: 'ml',
  });

  assert.equal(post.integrity.valid, true, `Unexpected integrity warnings: ${post.integrity.warnings.join('; ')}`);
  for (const expected of ['{{customerName}}', 'INV-03', '-2.5 kW', 'INR 12500', 'SOC', '31 January 2027']) {
    assert.ok(post.text.includes(expected), `Restored text missing "${expected}"`);
  }
});

await test('protects agglutinative Malayalam and Hindi numeric/ID spans cleanly', () => {
  const mlText = 'INV-03-ന്റെ SOC 85%-ൽ നിന്നും 20%-ലേക്ക് കുറഞ്ഞു; കോഡ് 039 സജീവമാണ്.';
  const protectedMl = protectContent(mlText, {
    protectedTerms: ['INV-03', 'SOC', '039'],
    preserveExactTerms: ['SOC'],
  });
  const originals = protectedMl.tokens.map((t) => t.original);
  assert.ok(originals.includes('INV-03'));
  assert.ok(originals.includes('SOC'));
  assert.ok(originals.includes('85%'));
  assert.ok(originals.includes('20%'));
  assert.ok(originals.includes('039'));
});

await test('applies domain glossary terms and context-aware disambiguation without bleeding across contexts', () => {
  const store = loadStarterStore();
  store.upsertGlossaryTerm({
    term: 'solar string',
    preferredTranslations: { ml: 'സോളാർ സ്ട്രിംഗ്', hi: 'सोलर स्ट्रिंग' },
    preserveExact: false,
    domains: ['solar'],
  });

  const ambiguousInput = 'Check the string tension before inspection.';

  // 1. Solar context -> disambiguates "string" as PV module string
  const solarPrep = localizePreprocess(ambiguousInput, {
    srcLang: 'en',
    tgtLang: 'ml',
    context: { enabled: true, domain: 'solar', hint: 'photovoltaic equipment' },
    dictionaryStore: store,
  });
  assert.ok(solarPrep.preparedText.includes('PV module string'));
  assert.equal(solarPrep.disambiguations[0]?.sense, 'series-connected PV modules');

  // 2. General + sewing context -> disambiguates "string" as thread cord
  const sewingPrep = localizePreprocess(ambiguousInput, {
    srcLang: 'en',
    tgtLang: 'ml',
    context: { enabled: true, domain: 'general', hint: 'sewing instructions' },
    dictionaryStore: store,
  });
  assert.ok(sewingPrep.preparedText.includes('thread cord'));
  assert.equal(sewingPrep.disambiguations[0]?.sense, 'thread or cord');

  // 3. Neutral general context -> keeps "string" neutral and warns
  const neutralPrep = localizePreprocess(ambiguousInput, {
    srcLang: 'en',
    tgtLang: 'ml',
    context: { enabled: true, domain: 'general' },
    dictionaryStore: store,
  });
  assert.equal(neutralPrep.preparedText, ambiguousInput);
  assert.ok(neutralPrep.warnings.some((w) => w.includes('Ambiguous term "string"')));

  // 4. Multi-word glossary match ("solar string") takes priority over ambiguous "string"
  const glossaryPrep = localizePreprocess('Inspect the solar string and inverter.', {
    srcLang: 'en',
    tgtLang: 'hi',
    context: { enabled: true, domain: 'solar' },
    dictionaryStore: store,
  });
  assert.equal(glossaryPrep.appliedTerms.length, 1);
  assert.equal(glossaryPrep.appliedTerms[0].translation, 'सोलर स्ट्रिंग');
  assert.equal(glossaryPrep.disambiguations.length, 0);

  const restored = localizePostprocess({
    translatedText: `${glossaryPrep.preparedText} (verified)`,
    sourceText: 'Inspect the solar string and inverter.',
    tokens: glossaryPrep.tokens,
    srcLang: 'en',
    tgtLang: 'hi',
  });
  assert.ok(restored.text.includes('सोलर स्ट्रिंग'));
});

await test('flags dropped tokens, altered negative signs, dropped negation, and flipped energy flow', () => {
  const source = 'Do not restart INV-03 while grid export is -2.5 kW.';
  const prep = protectContent(source, { preserveExactTerms: ['kW'] });

  const corrupted = restoreAndValidate({
    translatedText: 'Restart device while grid import is 2.5 kW.',
    sourceText: source,
    tokens: prep.tokens,
    srcLang: 'en',
    tgtLang: 'en',
  });

  assert.equal(corrupted.integrity.valid, false);
  assert.equal(corrupted.integrity.requiresReview, true);
  assert.ok(corrupted.integrity.missingTokens.some((m) => m.original === 'INV-03'));
  assert.ok(corrupted.integrity.alteredSigns.some((s) => s.expected === '-2.5 kW'));
  assert.ok(corrupted.integrity.warnings.some((w) => w.includes('Negation')));
  assert.ok(corrupted.integrity.warnings.some((w) => w.includes('Energy-flow')));
});

await test('integrates with createTranslationEngine for context-off vs context-on and source fallback', async () => {
  const store = loadStarterStore();
  store.upsertGlossaryTerm({
    term: 'inverter',
    preferredTranslations: { ml: 'ഇൻവെർട്ടർ' },
    domains: ['solar'],
  });

  const calls = [];
  const engine = createTranslationEngine({
    autoDisposeInactive: true,
    pipelineLoader: async (spec) => {
      const fn = async (input) => {
        calls.push({ direction: spec.direction, input });
        if (input.includes('Do not restart')) {
          return [{ translation_text: 'Restart immediately' }];
        }
        return [{ translation_text: `[${spec.tgtLang}] ${input}` }];
      };
      fn.dispose = async () => {};
      return fn;
    },
  });

  const baseline = await engine.translate({
    text: 'Check inverter INV-03 at 20%.',
    srcLang: 'en',
    tgtLang: 'ml',
    context: { enabled: false },
    dictionaryStore: store,
  });
  assert.equal(baseline.localization.contextEnabled, false);
  assert.equal(baseline.rawText, '[ml] Check inverter INV-03 at 20%.');

  const localized = await engine.translate({
    text: 'Check inverter INV-03 at 20%.',
    srcLang: 'en',
    tgtLang: 'ml',
    context: { enabled: true, domain: 'solar' },
    dictionaryStore: store,
  });
  assert.equal(localized.localization.contextEnabled, true);
  assert.equal(localized.localization.integrity.valid, true);
  assert.ok(localized.text.includes('ഇൻവെർട്ടർ'));
  assert.ok(localized.text.includes('INV-03'));
  assert.ok(localized.text.includes('20%'));

  const fallbackRes = await engine.translate({
    text: 'Do not restart {{proposalId}}',
    srcLang: 'en',
    tgtLang: 'ml',
    protect: true,
    fallbackOnIntegrityFailure: true,
  });
  assert.equal(fallbackRes.localization.fallbackApplied, true);
  assert.equal(fallbackRes.text, 'Do not restart {{proposalId}}');
  assert.ok(fallbackRes.warnings.some((w) => w.includes('reverted to source text fallback')));
});

await test('regression: detects dropped negation and distinguishes conditional അല്ലെങ്കിൽ in unseen ml-en inputs', () => {
  const dropped = restoreAndValidate({
    translatedText: 'Restart the device immediately after clearing alarm.',
    sourceText: 'അലാം പരിഹരിക്കുന്നതുവരെ ഉപകരണം വീണ്ടും ആരംഭിക്കരുത്.',
    tokens: [],
    srcLang: 'ml',
    tgtLang: 'en',
  });
  assert.equal(dropped.integrity.valid, false);
  assert.equal(dropped.integrity.requiresReview, true);
  assert.ok(dropped.integrity.warnings.some((w) => w.includes('Negation')));

  const preserved = restoreAndValidate({
    translatedText: 'Do not restart the device until the fault is cleared.',
    sourceText: 'തകരാർ പരിഹരിക്കുന്നതുവരെ ഉപകരണം വീണ്ടും ആരംഭിക്കരുത്.',
    tokens: [],
    srcLang: 'ml',
    tgtLang: 'en',
  });
  assert.equal(preserved.integrity.valid, true);
  assert.equal(preserved.integrity.requiresReview, false);

  const conditional = restoreAndValidate({
    translatedText: 'Check the cable or inspect the inverter.',
    sourceText: 'ഇൻവെർട്ടർ പരിശോധിക്കുക അല്ലെങ്കിൽ കേബിൾ പരിശോധിക്കുക.',
    tokens: [],
    srcLang: 'ml',
    tgtLang: 'en',
  });
  assert.equal(conditional.integrity.valid, true);
});

await test('regression: matches Malayalam inflected glossary terms bidirectionally and repairs MT drift', () => {
  const store = loadStarterStore();
  store.upsertGlossaryTerm({
    term: 'inverter',
    preferredTranslations: { ml: 'ഇൻവെർട്ടർ', hi: 'इन्वर्टर' },
    domains: ['solar'],
  });
  store.upsertGlossaryTerm({
    term: 'grid export',
    preferredTranslations: { ml: 'ഗ്രിഡ് കയറ്റുമതി', hi: 'ग्रिड निर्यात' },
    domains: ['solar'],
  });

  const mlSource = 'ഗ്രിഡ് കയറ്റുമതി സജീവമായിരിക്കുമ്പോൾ ഇൻവെർട്ടറിന്റെ താപനില പരിശോധിക്കുക.';
  const matched = matchGlossaryInSource(mlSource, {
    srcLang: 'ml',
    tgtLang: 'en',
    dictionaryStore: store,
    domain: 'solar',
  });
  assert.ok(matched.some((m) => m.canonicalTerm === 'grid export'));
  assert.ok(matched.some((m) => m.canonicalTerm === 'inverter' && m.sourceForm === 'ഇൻവെർട്ടറിന്റെ'));

  const repaired = enforceBidirectionalGlossary(
    'When the bell is active, check indator temperature.',
    { sourceText: mlSource, srcLang: 'ml', tgtLang: 'en', dictionaryStore: store, domain: 'solar' }
  );
  assert.ok(repaired.text.includes('grid export'));
  assert.ok(repaired.text.includes('inverter'));
  assert.equal(repaired.unverifiedTerms.length, 0);
});

await test('regression: flags action reversal and threshold reversal as high semantic risk even when structurally valid', () => {
  const actionFlip = evaluateSemanticRisk({
    sourceText: 'Disconnect the battery if voltage drops below 20%.',
    translatedText: '20% മുകളിൽ വോൾട്ടേജ് ആയാൽ ബാറ്ററി ബന്ധിപ്പിക്കൂ.',
    srcLang: 'en',
    tgtLang: 'ml',
    structuralIntegrity: { valid: true, warnings: [] },
  });
  assert.equal(actionFlip.semanticRisk, 'high');
  assert.equal(actionFlip.requiresReview, true);
  assert.ok(actionFlip.reviewReasons.some((r) => r.includes('Action reversal')));
  assert.ok(actionFlip.reviewReasons.some((r) => r.includes('Threshold reversal')));

  const deployDrift = evaluateSemanticRisk({
    sourceText: 'Disconnect the battery immediately.',
    translatedText: 'ബാറ്ററി ഉടൻ വിന്യസിക്കൂ.',
    srcLang: 'en',
    tgtLang: 'ml',
    structuralIntegrity: { valid: true, warnings: [] },
  });
  assert.equal(deployDrift.semanticRisk, 'high');
  assert.ok(deployDrift.reviewReasons.some((r) => r.includes('deploy')));
});

await test('regression: validates source script mismatch and English pivot routing ml-hi / hi-ml', async () => {
  assert.equal(validateSourceLanguageMatch('Check inverter INV-03.', 'ml').valid, false);
  assert.equal(validateSourceLanguageMatch('സോളാർ പാനൽ പരിശോധിക്കുക.', 'hi').valid, false);
  assert.equal(validateSourceLanguageMatch('INV-03 20%', 'ml').valid, true);

  const disposed = [];
  const engine = createTranslationEngine({
    autoDisposeInactive: true,
    pipelineLoader: async (spec) => {
      const fn = async (txt) => [{ translation_text: `[${spec.direction}] ${txt}` }];
      fn.dispose = async () => {
        disposed.push(spec.direction);
      };
      return fn;
    },
  });

  await assert.rejects(
    () => engine.translate({ text: 'Check solar panels.', srcLang: 'ml', tgtLang: 'en' }),
    /Source language mismatch/
  );

  const pivotRes = await engine.translate({
    text: 'ഇൻവെർട്ടർ INV-03 20% പരിശോധിക്കുക.',
    srcLang: 'ml',
    tgtLang: 'hi',
    context: { enabled: true, domain: 'solar' },
  });
  assert.equal(pivotRes.metrics.pivot, 'en');
  assert.equal(pivotRes.metrics.stages.length, 2);
  assert.ok(pivotRes.text.includes('INV-03') && pivotRes.text.includes('20%'));
  assert.ok(disposed.includes('ml-en'));
  assert.equal(pivotRes.localization.semantic.requiresReview, true);
});

await test('validates IndicProcessor script conversion, Hindi negation boundaries, and single-model family switching', async () => {
  const preMl = preprocessIndicTrans2('സോളാർ പാനൽ 101 പരിശോധിക്കുക.', 'ml', 'en');
  assert.equal(preMl.srcTag, 'mal_Mlym');
  assert.equal(preMl.tgtTag, 'eng_Latn');
  assert.ok(preMl.prepared.includes('101') && /[\u0900-\u097F]/.test(preMl.prepared));

  const devanagariOut = transliterateScript('ഇൻവെർട്ടർ പരിശോധിക്കുക .', 'ml', 'hi');
  const postMl = postprocessIndicTrans2(devanagariOut, 'ml');
  assert.ok(postMl.includes('ഇൻവെർട്ടർ') && !/[\u0900-\u097F]/.test(postMl));

  // Hindi negation boundary: "न करें" is valid negation; "मरम्मत" ("maintenance") must NOT false-trigger negation
  const hiNeg = restoreAndValidate({
    translatedText: 'इन्वर्टर INV-03 को डिस्कनेक्ट न करें।',
    sourceText: 'Do not disconnect inverter INV-03.',
    srcLang: 'en',
    tgtLang: 'hi',
  });
  assert.equal(hiNeg.integrity.valid, true);

  const hiRepair = restoreAndValidate({
    translatedText: 'Office will open for repairs.',
    sourceText: 'मरम्मत कार्य के लिए कार्यालय खुलेगा।',
    srcLang: 'hi',
    tgtLang: 'en',
  });
  assert.equal(hiRepair.integrity.valid, true);

  // Single-model family switching: loading IndicTrans2 unloads MarianMT and vice versa
  const events = [];
  const familyEngine = createTranslationEngine({
    autoDisposeInactive: true,
    pipelineLoader: async (spec) => {
      const fn = async (txt) => [{ translation_text: `[marian:${spec.direction}] ${txt}` }];
      fn.dispose = async () => events.push(`dispose-marian:${spec.direction}`);
      return fn;
    },
    indicBundleLoader: async (spec) => ({
      translate: async (txt, s, t) => `[indic:${s}-${t}] ${txt}`,
      dispose: async () => events.push(`dispose-indic:${spec.bundleId}`),
    }),
  });

  await familyEngine.translate({ text: 'Check inverter INV-03.', srcLang: 'en', tgtLang: 'ml', engine: 'indictrans2' });
  assert.deepEqual(familyEngine.getStatus().loadedIndicBundles, ['indictrans2-en-indic-int8']);
  assert.deepEqual(familyEngine.getStatus().loadedDirections, []);

  await familyEngine.translate({ text: 'Check inverter INV-03.', srcLang: 'en', tgtLang: 'ml', engine: 'marianmt' });
  assert.ok(events.includes('dispose-indic:indictrans2-en-indic-int8'));
  assert.deepEqual(familyEngine.getStatus().loadedIndicBundles, []);
  assert.deepEqual(familyEngine.getStatus().loadedDirections, ['en-ml']);

  await familyEngine.translate({ text: 'ഇൻവെർട്ടർ INV-03.', srcLang: 'ml', tgtLang: 'hi', engine: 'indictrans2' });
  assert.ok(events.includes('dispose-marian:en-ml'));
  assert.deepEqual(familyEngine.getStatus().loadedIndicBundles, ['indictrans2-indic-indic-int8']);
});

function checkMeaning(srcLang, tgtLang, sourceText, translatedText) {
  return evaluateSemanticRisk({ srcLang, tgtLang, sourceText, translatedText, structuralIntegrity: { valid: true } });
}

await test('flags change amounts translated as end values and vice versa', () => {
  for (const args of [
    ['hi','en','सौर उत्पादन 17% क्यों घटा?', 'Why did solar output drop to 17%?'],
    ['en','ml','Generation increased by 12.5%.','ഉൽപ്പാദനം 12.5% ആയി വർധിച്ചു.'],
    ['ml','hi','ഉൽപ്പാദനം 15% കുറഞ്ഞു.', 'उत्पादन घटकर 15% हो गया।'],
    ['hi','ml','चार्ज 65% तक बढ़ा।', 'ചാർജ് 65% വർദ്ധിച്ചു.'],
    ['ml','en','ശേഷി 70% ആയി കുറഞ്ഞു.', 'Capacity decreased by 70%.'],
    ['en','hi','Reduce inverter power to 5 kW.', 'इन्वर्टर की शक्ति 5 kW कम करें।'],
    ['en','hi','Increase output by 25%.', 'उत्पादन 25% है।'],
    ['en','en','Reduce output by 20%.','Reduce output to 20 kW.'],
    ['en','en','Output fell from 85% to 20%.','Output fell from 85% by 20%.'],
  ]) {
    const result = checkMeaning(...args);
    assert.ok(result.requiresReview && result.reviewReasons.length, args.join(' / '));
  }
});

await test('checks per-value bounds, direction, negation and technical actions', () => {
  for (const args of [
    ['en','hi','Keep a minimum of 5.', 'अधिकतम 5 रखें।'],
    ['en','hi','Increase efficiency by 8%.', 'दक्षता 8 प्रतिशत अंक बढ़ाएं।'],
    ['en','en','Do not increase SOC to 80%. Increase output by 5%.', 'Increase SOC to 80%. Do not increase output by 5%.'],
    ['en','ml','Do not exceed 4 kW.', '4 kW കവിയുക.'],
    ['en','hi','Keep a minimum SOC of 25%.','अधिकतम SOC 25% रखें।'],
    ['ml','en','പരമാവധി 10 kW', 'At least 10 kW'],
    ['hi','ml','कम से कम 40%', '40% ൽ താഴെ'],
    ['en','hi','Above 50%', '50% या अधिक'],
    ['en','en','Minimum 20%, maximum 90%.','Maximum 20%, minimum 90%.'],
    ['en','ml','Output increased by 10%.','ഉൽപ്പാദനം 10% കുറഞ്ഞു.'],
    ['hi','en','उत्पादन 5% घटा।','Output rose by 5%.'],
    ['en','hi','Increase SOC to 80%.','SOC को 80% तक न बढ़ाएं।'],
    ['hi','en','बैटरी डिस्चार्ज करें।','Charge the battery.'],
    ['en','hi','Charge the battery.', 'बैटरी डिस्चार्ज करें।'],
    ['hi','ml','बैटरी डिस्चार्ज न करें।','ബാറ്ററി ഡിസ്ചാർജ് ചെയ്യുക.'],
    ['en','ml','Charge the battery.', 'ബാറ്ററി ഡിസ്ചാർജ് ചെയ്യുക.'],
    ['ml','hi','ഗ്രിഡിലേക്ക് വൈദ്യുതി നൽകുക.', 'ग्रिड से बिजली लें।'],
    ['hi','en','ग्रिड में बिजली निर्यात करें।','Draw power from the grid.'],
  ]) {
    const result = checkMeaning(...args);
    assert.ok(result.requiresReview && result.semanticRisk !== 'low', args.join(' / '));
  }
});

await test('equivalent percentages, thresholds, technical actions and ordinary rates stay discrepancy-free', () => {
  for (const args of [
    ['hi','en','उत्पादन 17% क्यों घटा?', 'Why did output drop by 17%?'],
    ['en','ml','Output rose by 7.5%.','ഉൽപ്പാദനം 7.5% വർധിച്ചു.'],
    ['ml','hi','ഉൽപ്പാദനം 15% കുറഞ്ഞു.', 'उत्पादन 15% घटा।'],
    ['hi','ml','चार्ज 65% तक बढ़ा।','ചാർജ് 65% ആയി ഉയർന്നു.'],
    ['ml','en','ശേഷി 70% ആയി കുറഞ്ഞു.','Capacity decreased to 70%.'],
    ['en','hi','Reduce power to 5 kW.', 'शक्ति 5 kW तक कम करें।'],
    ['en','hi','SOC decreased from 85% to 20%.','SOC 85% से घटकर 20% हो गया।'],
    ['en','ml','Minimum SOC 20%, maximum 90%.','കുറഞ്ഞത് SOC 20%, പരമാവധി 90%.'],
    ['hi','en','कम से कम 30%', 'At least 30%'],
    ['en','ml','Below 20%', '20% ൽ താഴെ'],
    ['hi','en','बैटरी डिस्चार्ज करें।','Discharge the battery.'],
    ['en','hi','The battery state of charge is 70%.','बैटरी का SOC 70% है।'],
    ['en','hi','Do not discharge the battery.', 'बैटरी डिस्चार्ज न करें।'],
    ['ml','hi','ഗ്രിഡിലേക്ക് വൈദ്യുതി നൽകുക.', 'ग्रिड में बिजली निर्यात करें।'],
    ['en','hi','Do not exceed 70%.','70% से अधिक न हो।'],
    ['en','hi','Do not drop below 15%.','15% से कम न हो।'],
    ['en','ml','Grid export was -2.5 kW.', 'ഗ്രിഡ് കയറ്റുമതി -2.5 kW ആയിരുന്നു.'],
    ['en','ml','Grid export is -2.5 kW.', 'ഗ്രിഡ് കയറ്റുമതി -2.5 kW ആയിരിക്കുമ്പോൾ'],
    ['en','hi','Check inverter INV-03 at 20%.','इन्वर्टर INV-03 को 20% पर देखें।'],
    ['en','hi','The rose is red.','गुलाब लाल है।'],
    ['en','hi','Drop the package at reception.','पैकेट रिसेप्शन पर छोड़ दें।'],
    ['hi','en','बैटरी 20% कम हुई।','The battery fell 20%.'],
    ['hi','en','प्रस्ताव 10 मार्च 2028 तक मान्य है।','The proposal is valid until 10 March 2028.'],
    ['en','hi','Tax is 18%.','कर 18% है।'],
    ['en','ml','The service charge is 5%.','സേവന നിരക്ക് 5% ആണ്.'],
  ]) assert.deepEqual(checkMeaning(...args).reviewReasons, [], args.join(' / '));
});

await test('advisory review is distinct from suspected or critical discrepancies', () => {
  const args = { sourceText: 'Do not connect INV-03.', srcLang: 'en', tgtLang: 'hi' };
  const ok = validateTranslation({ ...args, translatedText: '\u0915\u0928\u0947\u0915\u094d\u091f \u092e\u0924 INV-03' });
  assert.equal(ok.integrity.valid, true);
  assert.equal(ok.semantic.requiresReview, true);
  assert.equal(ok.semantic.semanticRisk, 'low');
  assert.deepEqual(ok.semantic.reviewReasons, []);
  assert.ok(ok.semantic.advisories.length);
  const unsure = evaluateSemanticRisk({ ...args, sourceText: 'Below 20%', translatedText: '20%' });
  assert.equal(unsure.semanticRisk, 'medium');
  assert.equal(validateTranslation({ ...args, translatedText: 'INV-03' }).integrity.valid, false);
});

await test('context-off preserves raw output and checks repeated protected values and signs', async () => {
  const engine = createTranslationEngine({ pipelineLoader: async () => async () =>
    [{ translation_text: 'INV-03 2.5 kW' }] });
  const request = { text: 'INV-03 INV-03 -2.5 kW', srcLang: 'en', tgtLang: 'hi',
    context: { enabled: false } };
  const result = await engine.translate(request);
  assert.equal(result.text, 'INV-03 2.5 kW');
  assert.equal(result.localization.integrity.valid, false);
  assert.ok(result.localization.integrity.missingProtectedTerms.includes('INV-03'));
  assert.equal(result.localization.semantic.semanticRisk, 'high');
  assert.equal((await engine.translate({ ...request, fallbackOnIntegrityFailure: true })).text, request.text);
});

await test('decoder limits block incomplete text including forced Marian EOS without poisoning the cache', async () => {
  assert.throws(() => verifyGeneration([2, 7, 8], 2), TranslationLimitError);
  assert.throws(() => verifyGeneration([9n, 3n, 0n], 0, 3), TranslationLimitError);
  verifyGeneration([2, 7, 2], 2);
  verifyGeneration([9n, 3n, 0n], 0, 4);
  const engine = createTranslationEngine({ indicBundleLoader: async () => ({
    translate: async text => {
      if (text.includes('Long')) verifyGeneration([2, 7], 2);
      return 'ठीक';
    },
  }) });
  await assert.rejects(engine.translate({ direction: 'en-hi', text: 'Short. Long.' }), /Incomplete translation blocked/);
  const retry = await engine.translate({ direction: 'en-hi', text: 'Short.' });
  assert.equal(retry.metrics.coldLoad, false);
});

await test('long input keeps protected clauses together and verifies conditions and negation per sentence', async () => {
  const seen = [];
  const engine = createTranslationEngine({ indicBundleLoader: async () => ({
    translate: async text => {
      seen.push(text);
      return text.replace('If', 'यदि').replace('do not', 'मत');
    },
  }) });
  const clause = 'If Alpha Inc. Site reports INV-03 at -2.5 kW, do not restart.';
  const text = Array(20).fill(clause).join(' ') + ' Check INV-04 at 85%.';
  const result = await engine.translate({ text, direction: 'en-hi',
    context: { enabled: true, protectedTerms: ['Alpha Inc. Site', 'INV-04'] } });
  assert.equal(seen.length, 21);
  assert.ok(seen[0].includes('do not'));
  assert.equal(result.text.split('INV-03').length - 1, 20);
  assert.equal(result.text.split('-2.5 kW').length - 1, 20);
  assert.ok(result.text.includes('INV-04'));
  assert.deepEqual(result.localization.integrity.warnings, []);
  const raw = await engine.translate({ direction: 'en-hi', text: 'If ready, do not restart. Check INV-04.' });
  assert.equal(raw.metrics.segmentCount, 2);
  const missing = evaluateSemanticRisk({ sourceText: clause, translatedText: 'मत', srcLang: 'en', tgtLang: 'hi' });
  assert.equal(missing.requiresReview, true);
  assert.ok(missing.reviewReasons.some(reason => reason.includes('Conditional')));
});

await test('queued shared loads reuse one runner and unload only after inference completes', async () => {
  const events = [];
  const engine = createTranslationEngine({ indicBundleLoader: async () => {
    events.push('load');
    return { translate: async (text, src, tgt) => { events.push(tgt); return text; },
      dispose: async () => events.push('dispose') };
  } });
  const [first, second] = await Promise.all([
    engine.translate({ text: 'Hello', direction: 'en-ml' }),
    engine.translate({ text: 'Hello', direction: 'en-hi' }),
    engine.unloadAll(),
  ]);
  assert.deepEqual(events, ['load', 'ml', 'hi', 'dispose']);
  assert.equal(first.metrics.coldLoad, true);
  assert.equal(second.metrics.coldLoad, false);
  assert.deepEqual(engine.getStatus().loadedModels, []);
  assert.equal(engine.getStatus().activeDirection, null);
});

await test('failed loads and inference clear stale state and allow a clean offline retry', async () => {
  let attempts = 0;
  const engine = createTranslationEngine({ indicBundleLoader: async () => {
    attempts++;
    if (attempts === 1) throw new Error('missing file');
    return { translate: async () => {
      if (attempts === 2) throw new Error('runtime failure');
      return 'ठीक';
    } };
  } });
  const request = { direction: 'en-hi', text: 'Hello' };
  await assert.rejects(engine.translate(request), /indictrans2.*missing file/);
  assert.equal(engine.getStatus().loadingModel, null);
  await assert.rejects(engine.translate(request), /runtime failure.*No engine fallback/);
  assert.equal(engine.getStatus().activeEngineFamily, null);
  assert.deepEqual(engine.getStatus().loadedModels, []);
  assert.equal((await engine.translate(request)).metrics.engineFamily, 'indictrans2');
  assert.equal(attempts, 3);
});

await test('pack deactivation keeps a usable shared bundle but clears its stale direction', async () => {
  const enabled = new Set(['en-ml', 'en-hi']);
  const engine = createTranslationEngine({
    packManager: { isDirectionReady: direction => ({ ready: enabled.has(direction) }) },
    indicBundleLoader: async () => ({ translate: async text => text }),
  });
  await engine.translate({ text: 'Hello', direction: 'en-ml' });
  enabled.delete('en-ml');
  await engine.unloadUnavailable();
  assert.equal(engine.getStatus().activeDirection, null);
  assert.equal(engine.getStatus().loadedModels.length, 1);
  assert.equal((await engine.translate({ text: 'Hello', direction: 'en-hi' })).metrics.coldLoad, false);
  enabled.clear();
  await engine.unloadUnavailable();
  assert.deepEqual(engine.getStatus().loadedModels, []);
});

console.log(`ALL_LOCALIZATION_TESTS_PASSED (${passed})`);
