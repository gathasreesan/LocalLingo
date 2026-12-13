import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fillRegionalDrafts } from '../src/localization/regionalTerms.js';
import { createDictionaryStore } from '../src/localization/index.js';
import { createTranslationEngine } from '../src/translator/engine.js';
import {
  roundHalfUp2,
  formatCurrency,
  formatDate,
  calculateProposalTotals,
  translateTemplate,
  populateMissingCategoryDrafts,
  editTemplateVariant,
  confirmVariantReview,
  approveTemplateVariant,
  createTemplateVariantStore,
  renderProposal,
  isFinalVariant,
  variantKey,
  registerLocaleFormat,
} from '../src/proposals/index.js';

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

function loadAllTemplates() {
  const dir = path.resolve('starter-kit/templates');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => readJson(path.join('starter-kit/templates', f)));
}

function loadAllCustomers() {
  const dir = path.resolve('starter-kit/customers');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => readJson(path.join('starter-kit/customers', f)));
}

function mockTranslation(lang, text) {
  // The mock must retain negation in the target script for structural validation.
  return '[' + lang + '] ' + text.replace(/do not/i, lang === 'ml' ? '\u0d05\u0d30\u0d41\u0d24\u0d4d' : '\u092e\u0924');
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

await test('rounds half-up to 2 decimals and formats currency/dates deterministically without FX conversion', () => {
  assert.equal(roundHalfUp2(1.005), 1.01);
  assert.equal(roundHalfUp2(2.675), 2.68);
  assert.equal(roundHalfUp2(2.674), 2.67);
  assert.equal(roundHalfUp2(-1.005), -1.01);

  const inrMl = formatCurrency(12500, 'INR', 'ml');
  const audHi = formatCurrency(12500, 'AUD', 'hi');
  assert.ok(inrMl.includes('12,500.00') && (inrMl.includes('₹') || inrMl.includes('INR')));
  assert.ok(audHi.includes('12,500.00') && (audHi.includes('A$') || audHi.includes('AUD') || audHi.includes('$')));

  const dateEn = formatDate('2027-01-11', 'en');
  assert.ok(dateEn.includes('2027') && dateEn.includes('11'));

  // Extensibility check for Tamil/Swahili locale tags
  registerLocaleFormat('ta', 'ta-IN');
  registerLocaleFormat('sw', 'sw-KE');
  assert.ok(formatCurrency(500, 'INR', 'ta').includes('500.00'));
});

await test('translates all 5 starter-kit templates, preserves placeholders, supports edits, approval, and persistence', async () => {
  const templates = loadAllTemplates();
  assert.equal(templates.length, 5);

  const store = loadStarterStore();
  let modelCallCount = 0;
  const mockEngine = createTranslationEngine({
    autoDisposeInactive: true,
    pipelineLoader: async (spec) => {
      const fn = async (text) => {
        modelCallCount += 1;
        return [{ translation_text: mockTranslation(spec.tgtLang, text) }];
      };
      fn.dispose = async () => {};
      return fn;
    },
  });

  // Populate missing category translations as editable drafts for ml and hi
  await populateMissingCategoryDrafts(store, { locale: 'ml', engine: mockEngine });
  await populateMissingCategoryDrafts(store, { locale: 'hi', engine: mockEngine });
  store.approve('ml');
  store.approve('hi');

  const variantStore = createTemplateVariantStore();

  for (const tpl of templates) {
    for (const locale of ['ml', 'hi']) {
      const draft = await translateTemplate(tpl, {
        locale,
        engine: mockEngine,
        dictionaryStore: store,
      });
      assert.equal(draft.status, 'draft');
      assert.equal(draft.validation.valid, true, `${tpl.templateId} (${locale}) invalid: ${JSON.stringify(draft.validation)}`);

      // Manual edit on title and one block
      const edited = editTemplateVariant(draft, {
        translatedTitle: `[${locale}-MANUAL] ${tpl.title}`,
      });
      assert.equal(edited.manualEdits.title, true);

      // Re-translate without overwriteManualEdits -> preserves manual title edit!
      const retranslated = await translateTemplate(tpl, {
        locale,
        engine: mockEngine,
        dictionaryStore: store,
        existingVariant: edited,
      });
      assert.equal(retranslated.translatedTitle, `[${locale}-MANUAL] ${tpl.title}`);

      let candidate = retranslated;
      if (candidate.riskAssessment?.semanticRisk === 'high' && !candidate.riskAssessment?.reviewed) {
        assert.throws(
          () => approveTemplateVariant(candidate, { sourceTemplate: tpl, reviewer: 'qa-engineer' }),
          /unreviewed high-risk/
        );
        assert.throws(
          () =>
            renderProposal({
              templateVariant: { ...candidate, status: 'approved' },
              customer: loadAllCustomers()[0],
              dictionaryStore: store,
              requireApproved: true,
            }),
          /unreviewed high-risk/
        );
        candidate = confirmVariantReview(candidate, { reviewer: 'qa-engineer' });
      }

      if (candidate.riskAssessment.requiresReview && !candidate.riskAssessment.reviewed) {
        assert.throws(() => approveTemplateVariant(candidate), /unreviewed/);
        candidate = confirmVariantReview(candidate);
      }
      const approved = approveTemplateVariant(candidate, {
        sourceTemplate: tpl,
        reviewer: 'qa-engineer',
      });
      assert.equal(approved.status, 'approved');
      variantStore.saveVariant(approved);
    }
  }

  assert.equal(variantStore.listVariants().length, 10);

  // Reject approval if a placeholder is deleted manually
  const sample = variantStore.getVariant('annual_maintenance', 1, 'ml');
  const broken = editTemplateVariant(sample, {
    blocks: { recipient: { translatedText: 'Prepared without placeholders.' } },
  });
  assert.throws(() => approveTemplateVariant(broken, { sourceTemplate: templates[0] }), /Missing \{\{customerName\}\}/);

  // Separate export & reopen into a fresh store
  const exportedVariantsJson = JSON.stringify(variantStore.exportVariants());
  const exportedDictJson = JSON.stringify(store.exportState());

  const reopenedStore = createDictionaryStore(JSON.parse(exportedDictJson));
  const reopenedVariants = createTemplateVariantStore();
  assert.equal(reopenedVariants.importVariants(exportedVariantsJson), 10);
  assert.ok(reopenedVariants.getVariant('service_renewal', 1, 'hi'));
  assert.ok(modelCallCount > 0);
  assert.equal(reopenedStore.isApproved('ml'), true);
  const restored = loadStarterStore();
  restored.importState(JSON.parse(exportedDictJson));
  assert.deepEqual(restored.exportState(), store.exportState());
  const ml = reopenedVariants.getVariant('annual_maintenance', 1, 'ml');
  const render = () => renderProposal({ templateVariant: ml, customer: loadAllCustomers()[0], dictionaryStore: restored });
  const callsBeforeReuse = modelCallCount;
  const original = render();
  const category = loadAllCustomers()[0].plantCategory;
  restored.setCategoryTranslation('ml', 'plantCategory', category, 'Edited label');
  assert.equal(restored.isApproved('hi'), true);
  assert.throws(render, /approve.*dictionary/);
  restored.approve('ml');
  assert.equal(render().resolvedVariables.category, 'Edited label');
  assert.notDeepEqual(render(), original);
  assert.equal(modelCallCount, callsBeforeReuse);
  restored.setCategoryTranslation('ml', 'plantCategory', category, '');
  assert.throws(() => restored.approve('ml'), /Complete/);
  assert.throws(() => restored.importState({}), /Invalid/);
  assert.equal(restored.isApproved('hi'), true);
  assert.equal(reopenedStore.resolveCategory('serviceFrequency', 'annual', 'ml').missing, false);

  // Unload AI model completely before Phase 2 rendering
  await mockEngine.unloadAll();
  assert.deepEqual(mockEngine.getStatus().loadedDirections, []);
});

await test('renders all 10 customers across approved templates with model unloaded and enforces calculation/battery rules', async () => {
  const templates = loadAllTemplates();
  const customers = loadAllCustomers();
  assert.equal(customers.length, 10);

  const store = loadStarterStore();
  const mockEngine = createTranslationEngine({
    pipelineLoader: async (spec) => {
      const fn = async (text) => [{ translation_text: mockTranslation(spec.tgtLang, text) }];
      fn.dispose = async () => {};
      return fn;
    },
  });

  await populateMissingCategoryDrafts(store, { locale: 'ml', engine: mockEngine });
  await populateMissingCategoryDrafts(store, { locale: 'hi', engine: mockEngine });
  store.approve('ml');
  store.approve('hi');

  const variantStore = createTemplateVariantStore();
  for (const tpl of templates) {
    for (const locale of ['ml', 'hi']) {
      const draft = await translateTemplate(tpl, { locale, engine: mockEngine, dictionaryStore: store });
      const reviewed =
        draft.riskAssessment?.semanticRisk === 'high' || draft.riskAssessment?.requiresReview
          ? confirmVariantReview(draft, { reviewer: 'qa-engineer' })
          : draft;
      variantStore.saveVariant(approveTemplateVariant(reviewed, { sourceTemplate: tpl }));
    }
  }

  // Unload model and verify zero inference calls occur during customer proposal rendering
  await mockEngine.unloadAll();
  assert.deepEqual(mockEngine.getStatus().loadedDirections, []);

  for (const tpl of templates) {
    for (const customer of customers) {
      for (const locale of ['ml', 'hi']) {
        const approvedVariant = variantStore.getVariant(tpl.templateId, tpl.schemaVersion, locale);

        // Note: no engine argument is passed at all
        const rendered = renderProposal({
          templateVariant: approvedVariant,
          customer,
          dictionaryStore: store,
        });

        assert.deepEqual(renderProposal({ templateVariant: approvedVariant, customer, dictionaryStore: store }), rendered);
        assert.equal(rendered.modelRequired, false);
        assert.equal(rendered.currency, customer.currency);
        assert.equal(rendered.proposalId, customer.proposalId);

        const batteryBlock = rendered.blocks.find((b) => b.id === 'battery');
        if (customer.hasBattery) {
          assert.ok(batteryBlock, `${tpl.templateId}/${customer.customerId} hasBattery=true must include battery block`);
          const srcBatteryBlock = approvedVariant.blocks.find((b) => b.id === 'battery');
          if (srcBatteryBlock?.sourceText?.includes('{{batteryCapacity}}')) {
            assert.ok(batteryBlock.text.includes(String(customer.batteryCapacityKWh)));
          } else {
            assert.ok(batteryBlock.text.trim().length > 0);
          }
        } else {
          assert.equal(batteryBlock, undefined, `${tpl.templateId}/${customer.customerId} hasBattery=false must exclude battery block`);
        }

        const tableBlock = rendered.blocks.find((b) => b.type === 'serviceTable');
        assert.ok(tableBlock);
        const expectedRows = customer.hasBattery
          ? customer.services.length
          : customer.services.filter((s) => s.serviceId !== 'battery_inspection').length;
        assert.equal(tableBlock.rows.length, expectedRows);
      }
    }
  }

  // Exact financial verification on customer_06 (hasBattery: true, discount: 7.5%, tax: 18%, INR)
  const c06 = customers.find((c) => c.customerId === 'DEMO-C-006');
  const calc06 = calculateProposalTotals(c06.services, {
    hasBattery: c06.hasBattery,
    discountPercent: c06.discountPercent,
    taxPercent: c06.taxPercent,
  });
  // 12*8500=102000 + 6*3400=20400 + 4*2500=10000 + 2*2000=4000 + 1*1800=1800 + 12*500=6000 => 144200
  assert.equal(calc06.subtotal, 144200);
  assert.equal(calc06.discount, 10815);
  assert.equal(calc06.taxableAmount, 133385);
  assert.equal(calc06.tax, 24009.3);
  assert.equal(calc06.total, 157394.3);

  // Explicit check: battery_inspection present in services while hasBattery === false MUST be excluded
  const c01WithSneakyBatteryRow = {
    ...customers[0],
    hasBattery: false,
    services: [
      ...customers[0].services,
      { serviceId: 'battery_inspection', quantity: 1, unitPrice: 9999 },
    ],
  };
  const renderedSneaky = renderProposal({
    templateVariant: variantStore.getVariant('annual_maintenance', 1, 'ml'),
    customer: c01WithSneakyBatteryRow,
    dictionaryStore: store,
  });
  const sneakyTable = renderedSneaky.blocks.find((b) => b.type === 'serviceTable');
  assert.equal(sneakyTable.rows.some((r) => r.raw.serviceId === 'battery_inspection'), false);
  assert.equal(sneakyTable.excludedRows.length, 1);
  // c01 services: 2*1200 + 1*900 + 1*650 = 3950 (9999 excluded)
  assert.equal(renderedSneaky.totals.numeric.total, 3950);

  // Reject unapproved variants when requireApproved is true
  const unapproved = editTemplateVariant(variantStore.getVariant('annual_maintenance', 1, 'ml'), {
    translatedTitle: 'Draft edit',
  });
  assert.throws(() => renderProposal({ templateVariant: unapproved, customer: customers[0], dictionaryStore: store }), /not approved/);

  assert.equal(variantKey('annual_maintenance', 1, 'ml'), 'annual_maintenance::v1::ml');
});

await test('precautionary approval is bound to the exact reviewed proposal and context', async () => {
  const source = { templateId: 'review', schemaVersion: 1, sourceLocale: 'en',
    title: 'Do not connect INV-03', blocks: [] };
  const generated = '\u0915\u0928\u0947\u0915\u094d\u091f \u092e\u0924 INV-03';
  const draft = await translateTemplate(source, { locale: 'hi',
    engine: { translate: async () => ({ text: generated, warnings: [] }) } });
  assert.throws(() => approveTemplateVariant(draft, { confirmHighRiskReview: true }), /unreviewed/);
  const approved = approveTemplateVariant(confirmVariantReview(draft));
  assert.ok(isFinalVariant(approved));
  const edited = editTemplateVariant(approved, { translatedTitle: 'INV-03' });
  assert.equal(edited.generatedTexts.title, generated);
  assert.equal(edited.sourceTitle, source.title);
  assert.equal(edited.riskAssessment.reviewed, false);
  assert.throws(() => approveTemplateVariant(edited), /Negation/);
  assert.throws(() => confirmVariantReview(edited), /structural/);
  approved.context.domain = 'general';
  assert.equal(isFinalVariant(approved), false);
  assert.throws(() => approveTemplateVariant(approved), /unreviewed/);
  const store = createTemplateVariantStore();
  store.importVariants({ variants: [approved] });
  assert.equal(store.listVariants()[0].status, 'draft');
});

await test('customer changes reuse approval and keep identifiers, amounts and source data separate', async () => {
  const tpl = loadAllTemplates()[0];
  const [first, second] = loadAllCustomers();
  const original = JSON.stringify([tpl, first, second]);
  const variant = approveTemplateVariant(await translateTemplate(tpl, { locale: 'en' }), { sourceTemplate: tpl });
  const dictionaryStore = loadStarterStore();
  const render = customer => renderProposal({ templateVariant: variant, customer, dictionaryStore });
  const capacity = variant.blocks.find(b => b.sourceText?.includes('kWp'));
  const changedUnit = editTemplateVariant(variant, {
    blocks: { [capacity.id]: { translatedText: capacity.translatedText.replace('kWp', 'kWh') } },
  });
  assert.throws(() => approveTemplateVariant(changedUnit), /kWp/);
  const before = render(first);
  const after = render(second);
  assert.equal(after.resolvedVariables.customerName, second.customerName);
  assert.equal(after.resolvedVariables.siteId, second.siteId);
  assert.notEqual(after.proposalId, before.proposalId);
  assert.deepEqual(render(first), before);
  assert.ok(render({ ...first, siteId: null }).warnings.some(w => w.includes('siteId')));
  assert.equal(JSON.stringify([tpl, first, second]), original);
});

await test('regional draft labels preserve existing terminology, placeholders and explicit review', async () => {
  const store = loadStarterStore();
  store.setCategoryTranslation('ml', 'serviceId', 'monitoring', 'Manual service');
  store.upsertGlossaryTerm({ term: 'unit price', preferredTranslations: { hi: 'इकाई मूल्य' } });
  fillRegionalDrafts(store);
  const tpl = loadAllTemplates()[0];
  assert.equal(store.resolveCategory('serviceId', 'monitoring', 'ml').value, 'Manual service');
  for (const locale of ['ml', 'hi']) {
    assert.equal(store.isApproved(locale), false);
    for (const entry of store.getGlossaryTerms()) {
      assert.ok(entry.preferredTranslations[locale]?.trim(), entry.term);
      if (entry.preserveExact) assert.equal(entry.preferredTranslations[locale], entry.term);
    }
    const engine = { translate: async ({ text }) => ({ text, warnings: [] }) };
    const draft = await translateTemplate(tpl, { locale, engine, dictionaryStore: store });
    const labels = draft.generatedTexts;
    assert.equal(labels['blocks.services.columns.quantity'], locale === 'ml' ? 'എണ്ണം' : 'संख्या');
    assert.equal(labels['blocks.services.columns.unitPrice'], locale === 'ml' ? 'യൂണിറ്റ് നിരക്ക്' : 'इकाई मूल्य');
    assert.notEqual(labels['blocks.totals.labels.subtotal'], labels['blocks.totals.labels.total']);
    assert.match(labels['blocks.recipient.translatedText'], /\{\{customerName\}\}.*\{\{proposalId\}\}/);
    assert.ok(labels['blocks.recipient.translatedText'].includes(locale === 'ml' ? 'റഫറൻസ്' : 'संदर्भ'));
    assert.throws(() => approveTemplateVariant(draft), /unreviewed/);
    store.approve(locale);
    fillRegionalDrafts(store);
    assert.equal(store.isApproved(locale), true);
    assert.equal(isFinalVariant(approveTemplateVariant(confirmVariantReview(draft))), true);
  }
});

await test('approval records the actual quantity findings and reopens old reviews', async () => {
  const source = { templateId: 'limits', schemaVersion: 1, sourceLocale: 'en',
    title: 'Increase generation by 14%', blocks: [] };
  const draft = await translateTemplate(source, { locale: 'hi',
    engine: { translate: async () => ({ text: 'उत्पादन 14% तक बढ़ाएं', warnings: [] }) } });
  assert.equal(draft.validation.valid, true);
  assert.match(draft.validation.findings[0].semantic.reviewReasons.join(' '), /change amount/);
  assert.throws(() => approveTemplateVariant(draft), /unreviewed/);
  const approved = approveTemplateVariant(confirmVariantReview(draft));
  assert.ok(isFinalVariant(approved));
  delete approved.riskAssessment.reviewedFindings;
  assert.equal(isFinalVariant(approved), false);
  assert.throws(() => approveTemplateVariant(approved), /unreviewed/);
  const store = createTemplateVariantStore();
  store.importVariants({ variants: [approved] });
  assert.equal(store.listVariants()[0].status, 'draft');
  const corrected = editTemplateVariant(approved, { translatedTitle: 'उत्पादन 14% बढ़ाएं' });
  assert.deepEqual(corrected.validation.findings, []);
  assert.throws(() => approveTemplateVariant(corrected), /unreviewed/);
  assert.ok(isFinalVariant(approveTemplateVariant(confirmVariantReview(corrected))));
});

console.log(`ALL_PROPOSAL_TESTS_PASSED (${passed})`);
