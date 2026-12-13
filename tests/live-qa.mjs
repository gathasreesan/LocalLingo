import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function liveQA(cdp, origin) {
  const failures = [];
  await cdp.send('Network.enable');
  cdp.on('Network.loadingFailed', e => failures.push(e.errorText));
  await cdp.send('Browser.grantPermissions',{origin,permissions:['clipboardReadWrite','clipboardSanitizedWrite']});
  const run = fn => cdp.evalJS('('+fn+')()');
  await cdp.send('Page.bringToFront');
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await run(()=>{
    window.id = s=>document.getElementById(s);
    window.tap = s=>id(s).click();
    window.nav = s=>document.querySelector('[data-tab="'+s+'"]').click();
    window.setField = (s,v)=>{
      const el=id(s);
      el.value=v;
      el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
    };
    window.until = async fn=>{
      for(let i=0;i<1200;i++){
        if(fn())return;
        await new Promise(r=>setTimeout(r,100));
      }
      throw Error('Timeout '+fn+' '+id('status').textContent);
    };
    window.upload = async (s,data)=>{
      const dt=new DataTransfer();
      dt.items.add(new File([JSON.stringify(data)],'qa.json',{type:'application/json'}));
      id(s).files=dt.files;
      id(s).dispatchEvent(new Event('change'));
      await new Promise(r=>setTimeout(r,250));
    };
    window.confirm=()=>true;
    const create=URL.createObjectURL.bind(URL);
    URL.createObjectURL=b=>{if(b instanceof Blob)window.saved=b.text();return create(b)};
    HTMLAnchorElement.prototype.click=function(){};
  });
  const screens=fs.mkdtempSync(path.join(os.tmpdir(),'locallingo-screens-'));
  console.log('Chrome screenshots',screens);
  for(const width of [375,1366]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:width<500,deviceScaleFactor:1});
    const layout=await run(()=>Array.from(document.querySelectorAll('.nav-tab'),b=>{
      b.click();
      return [id('workspace').innerText,document.documentElement.scrollWidth,id('view-'+b.dataset.tab).offsetHeight];
    }));
    console.log(width,layout);
    for (const tab of ['translator','proposals','glossary','packs','evaluation']) {
      await cdp.evalJS('nav(' + JSON.stringify(tab) + ')');
      await cdp.evalJS('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
      const {data}=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:85,
        clip:{x:0,y:0,width,height:850,scale:width<500?0.65:0.42}});
      fs.writeFileSync(path.join(screens,width+'-'+tab+'.jpg'),Buffer.from(data,'base64'));
    }
    assert.equal(layout.length,5);
    assert.ok(layout.every(([,scroll,height])=>scroll<=width && height>0));
  }
  const dashboard=await run(async()=>{
    nav('evaluation');
    const data=await (await fetch('/benchmarks/evaluation-results.json')).json();
    const csv=await (await fetch('/benchmarks/evaluation-results.csv')).text();
    tap('export-eval-csv');
    const csvEqual=(await saved).trim()===csv.trim();
    const errors=[];
    const check=(b,label)=>{if(!b)errors.push(label)};
    const agg=[...document.querySelectorAll('#eval-agg-wrap tbody tr')];
    const scores=[...document.querySelectorAll('#quality-chart .score i')];
    let i=0;
    for(const [dir,a] of Object.entries(data.aggregates)){
      for(const mode of ['baseline','enhanced']){
        const m=a[mode], cells=[...agg[i].cells].map(c=>c.textContent);
        check(cells[0]===dir+' ('+mode+')' && cells[2]===m.coldLoadMs+' ms ('+m.coldTotalMs+' ms total)' &&
          cells[3]===m.warmMedianTotalMs+' ms / '+m.warmP95TotalMs+' ms' &&
          +cells[5]===m.semantic.meanChrFPlusPlus && cells[7]===m.structural.meanNumericIntegrity+'%' &&
          parseFloat(scores[i].style.width)===+cells[5],dir+mode);
        i++;
      }
    }
    const rows=[...document.querySelectorAll('#eval-samples-wrap tbody tr')];
    data.sampleResults.forEach((r,k)=>{
      const c=rows[k].cells;
      check(c[0].textContent===r.direction && c[1].textContent===r.sampleId &&
        c[6].textContent===r.structural.placeholderPreservation+'%' &&
        +c[7].querySelector('summary').textContent===r.warnings.length &&
        c[9].textContent===r.outputText,'sample '+k);
    });
    const memory=id('eval-env-wrap').textContent;
    for(const key of ['peakJsHeapUsedBytes','peakWasmLinearBytes']){
      check(memory.includes((data.environment.memory[key]/1048576).toFixed(1)+' MiB'),key);
    }
    check(memory.includes(data.environment.memory.processMemoryNote),'process memory');
    check(id('view-evaluation').textContent.includes('Historical pre-Phase F2'),'history');
    return {csvEqual,errors,aggregates:i,samples:rows.length};
  });
  console.log(dashboard);
  const glossary=await run(async()=>{
    nav('glossary');
    tap('toggle-term');
    setField('new-term','   ');
    tap('add-term-btn');
    const blank=id('new-term').validationMessage;
    setField('new-term','SunVault');
    setField('new-ml','സൂര്യൻ');
    setField('new-hi','सूरज');
    tap('new-exact');
    tap('add-term-btn');
    setField('gl-search','sunvault');
    const count=id('term-count').innerText;
    const [ml,hi]=document.querySelectorAll('#gl-table-wrap input[data-gl-lang]');
    ml.focus();
    ml.value+=' QA';
    ml.dispatchEvent(new Event('change',{bubbles:true}));
    hi.focus();
    if(document.activeElement!==hi || !ml.isConnected || !hi.value) throw Error('Glossary edit lost focus or Hindi value');
    tap('export-dict-btn');
    const data=JSON.parse(await saved);
    await upload('import-dict-input',data);
    const valid=id('gl-status').textContent;
    const bad=structuredClone(data);
    bad.glossary.terms.push({...bad.glossary.terms.at(-1),term:'SUNVAULT'});
    await upload('import-dict-input',bad);
    const duplicate=id('gl-status').textContent;
    await upload('import-dict-input',data);
    return {blank,count,valid,duplicate};
  });
  console.log(glossary);
  assert.match(glossary.duplicate,/Duplicate/);
  assert.ok(glossary.blank && glossary.count==='1');
  const race=await run(async()=>{
    nav('translator');
    tap('clear-btn');
    const empty=id('translate-btn').disabled;
    setField('input-text','  \n ');
    const spaces=id('translate-btn').disabled;
    setField('input-text','Check the solar panels today.');
    tap('translate-btn');tap('translate-btn');
    setField('tgt-lang','hi');
    setField('engine-select','marianmt');
    nav('packs');
    await until(()=>!id('translate-btn').disabled);
    nav('translator');
    return {empty,spaces,stale:id('output-text').innerText,engine:id('engine-select').value};
  });
  console.log(race);
  assert.ok(race.empty && race.spaces && !race.stale && race.engine==='marianmt');
  const results=await run(async()=>{
    const out=[];
    id('engine-select').selectedIndex=0;
    id('engine-select').dispatchEvent(new Event('change'));
    for(const [from,to,input] of [
      ['en','hi','SunVault reports -2.5 kW at INV-57. Do not export to the grid if the battery is below 18%.\n\nInvoice for {{customerName}}: ₹1,250.50 & tax. Check the solar panels before the next service. Record the battery temperature and send the report to the site manager.'],
      ['en','ml','Check SunVault at INV-57.'],
      ['ml','en','ബാറ്ററി ചാർജ് 35% ആണ്.'],
      ['hi','en','बैटरी को 12% तक चार्ज करें।'],
      ['hi','ml','Solar panel की जाँच करें।'],
      ['ml','hi','ഇന്ന് മഴ പെയ്യും.']
    ]){
      setField('src-lang',from);setField('tgt-lang',to);setField('input-text',input);
      tap('translate-btn');
      await until(()=>!id('translate-btn').disabled);
      const text=id('output-text').textContent;
      const row={from,to,text,status:id('status').textContent,blocked:id('export-reviewed-btn').disabled};
      if(to==='hi'&&from==='en'){
        tap('copy-btn');
        await new Promise(r=>setTimeout(r,300));
        row.copy=id('result-note').textContent;
        tap('source-fallback-btn');tap('export-reviewed-btn');
        row.fallback=JSON.parse(await saved).finalText===input;
        tap('unload-btn');await until(()=>!id('unload-btn').disabled);
      }
      out.push(row);
    }
    return out;
  });
  console.log(results,failures);
  assert.equal(results[0].copy,'Copied to clipboard');
  assert.ok(results[0].fallback && results[0].blocked);
  for(const token of ['SunVault','INV-57','18%','-2.5 kW','{{customerName}}','₹1,250.50']) assert.ok(results[0].text.includes(token));
  assert.ok(results.every(r=>r.text && r.status.includes('Done')));

  const proposal=await run(async()=>{
    nav('proposals');
    const errors=[];
    for(const value of [{},{variants:[{templateId:'unknown',locale:'hi'}]}]){
      await upload('import-variants-input',value);
      errors.push(id('prop-alert').textContent);
    }
    setField('prop-locale','hi');
    setField('prop-template',id('prop-template').options[2].value);
    setField('prop-customer',id('prop-customer').options[7].value);
    return {errors,gated:['validate-tpl-btn','approve-tpl-btn','render-prop-btn','export-rendered-btn'].every(s=>id(s).disabled),reason:id('variant-review').textContent};
  });
  console.log(proposal);
  assert.ok(proposal.gated && proposal.reason && proposal.errors.every(m=>/failed/i.test(m)));
  const packResults = await run(async()=>{
    nav('packs');
    const manager=__localLingo.state.packManager;
    const manifest=(await (await fetch('/packs/catalog.json')).json()).packs[0];
    tap('unload-models');
    await until(()=>!document.querySelector('#view-packs fieldset').disabled);
    const reports=[];
    const prior=id('output-text').textContent;
    if (!prior) throw Error('Missing prior translation');
    for(const item of [{locale:'ml'}, {...manifest,dictionaries:manifest.dictionaries.map(f=>({...f,sha256:'0'.repeat(64)})),dictionaryData:{glossary:[{term:'FailedImportTerm'}]}}, {...manifest,dictionaries:[{...manifest.dictionaries[0],path:'/missing-qa.json'}]},manifest]){
      await upload('pack-import-file',item);
      tap('pack-import-btn');
      await until(()=>!document.querySelector('#view-packs fieldset').disabled);
      const state=manager.getPackStatus('ml');
      if (item !== manifest && id('output-text').textContent !== prior) throw Error('Failed import cleared translation');
      if(id('pack-import-btn').matches(':disabled')) throw Error('Import control not restored');
      reports.push([id('pack-import-feedback').textContent.slice(0,155),state.active,state.checksumVerified,__localLingo.state.dictionaryStore.getGlossaryTerms().some(t=>t.term==='FailedImportTerm')]);
    }
    document.querySelector('[data-pack-act="validate"][data-locale="hi"]').click();
    await until(()=>!document.querySelector('#view-packs fieldset').disabled);
    return {reports,final:manager.listPacks().map(p=>[p.locale,p.active,p.checksumVerified])};
  });
  console.log(packResults);
  assert.ok(packResults.reports.slice(0,3).every(([message,active,,leak])=>/error|failed/i.test(message)&&active&&!leak));
  assert.ok(packResults.final.every(([,active,verified])=>active&&verified));
  assert.deepEqual(dashboard.errors,[]);
  assert.ok(dashboard.csvEqual);
  console.log('Network failures',failures);
  assert.deepEqual(failures,[]);
}

