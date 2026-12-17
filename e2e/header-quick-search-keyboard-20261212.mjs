// Navigation only: compile the actual header component, no server or private account.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({
  stdin:{resolveDir:process.cwd(),sourcefile:'quick-search-fixture.tsx',loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {SiteQuickSearch} from './web/src/screens/siteQuickSearch.tsx';
    createRoot(document.getElementById('root')).render(<SiteQuickSearch authenticated={!location.search.includes('guest')}/>);
  `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic'
});
const b=await chromium.launch(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{});
const baseline=process.argv.includes('--baseline');
try{
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])for(const guest of [false,true]){
  const p=await b.newPage({viewport:{width:w,height:h},locale:'ru-RU',reducedMotion:'reduce'});
  const external=[], pageErrors=[];
  p.on('pageerror',e=>pageErrors.push(e.message));
  await p.route('**/*',r=>{
    if(new URL(r.request().url()).origin!=='http://search-fixture.test'){
      external.push(r.request().url());return r.abort();
    }
    return r.fulfill({contentType:'text/html',body:'<!doctype html><main id="root"></main>'});
  });
  const load=async()=>{
    await p.goto('http://search-fixture.test/'+(guest?'?guest=1':'')+'#/before');
    await p.addScriptTag({content:bundle.outputFiles[0].text});
  };
  await load();
  const input=p.getByRole('combobox',{name:'Поиск разделов и услуг'});
  const selected=p.locator('[role=option][aria-selected=true]');
  await input.fill('  ЭВАКУАТОР  ');
  await selected.waitFor();
  const first=await selected.locator('b').innerText();
  const expected=guest?'#/explore/tow':'#/new/tow';
  if(baseline){
    assert.equal(first,'Помощь в дороге');
    await input.press('Escape');assert.equal(await input.getAttribute('aria-expanded'),'false');
    await input.press('Enter');
    assert.equal(new URL(p.url()).hash,guest?'#/login':'#/sos');
    console.log('BASELINE wrong rank and hidden option activates',w,h,guest);
    await p.close();continue;
  }
  assert.equal(first,'Эвакуатор');
  assert.equal(await selected.getAttribute('href'),expected);
  assert.ok(await input.getAttribute('aria-activedescendant'));
  await input.press('Escape');
  assert.equal(await input.getAttribute('aria-expanded'),'false');
  assert.equal(await input.getAttribute('aria-activedescendant'),null);
  await input.press('Enter');
  assert.equal(new URL(p.url()).hash,'#/before');
  assert.ok(await input.evaluate(e=>e===document.activeElement));
  // An explicit arrow may reopen keyboard navigation; hidden Enter may not.
  await input.press('ArrowUp');
  assert.equal(await input.getAttribute('aria-expanded'),'true');
  await input.fill('эвакуатор');
  await input.press('Enter');
  assert.equal(new URL(p.url()).hash,expected);
  console.log('PASS exact route and Escape/Enter',w,h,guest);
  // Preserve mouse activation and ordinary text matching.
  await input.fill('страхование');
  const insurance=p.getByRole('option',{name:/Страхование грузовика/});
  await insurance.click();
  assert.equal(new URL(p.url()).hash,guest?'#/register':'#/insurance/request/new');
  await input.fill('несуществующий раздел');
  await input.press('Enter');
  assert.equal(new URL(p.url()).hash,guest?'#/register':'#/insurance/request/new');
  assert.equal(await p.getByRole('option').count(),0);
  assert.deepEqual(external,[]);
  assert.deepEqual(pageErrors,[]);
  console.log('PASS existing click and empty result',w,h,guest);
  await p.close();
 }
}finally{await b.close();}
