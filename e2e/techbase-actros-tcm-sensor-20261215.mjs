import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_TCM_SENSOR_DTC as cards, ACTROS_963_TCM_SENSOR_ROWS as rows} from '../server/src/domain/techbaseActros963TcmSensorDtc.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-tcm-sensor-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{

 assert.equal(cards.length,14);
 assert.equal(new Set(cards.map(c=>c.id)).size,14);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial.placementSketch)).size,5);
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const ids=new Set(cards.map(c=>c.id));
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,14);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});
  assert.equal(c.materialParameters,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
  assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/'+cards[0].id+'/r1?audience=master',undefined,client.token)).status,403);
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const context=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await context.addInitScript(()=>{localStorage.setItem('traksos.token','qa-session');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await context.routeWebSocket('**/ws?*',()=>{});
   const reads=[],errors=[];
   await context.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'test-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV}});
    if(a===dir||a.startsWith(dir+'/materials/')){
     reads.push(a);const res=await t.api('GET',a+u.search,undefined,master.token);
     return r.fulfill({status:res.status,json:res.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await context.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));

   for(const [i,c] of cards.entries()){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    const lookup=form.getByLabel('Название, модель или система');
    if(i===1){
     await lookup.fill('A5/A11 '+c.materialDiagnosticKey.code);
     await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
     assert.equal(await p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true,includeHidden:true}).count(),0);
    }
    await lookup.fill(i%2?'A5/TCM '+c.materialDiagnosticKey.code:c.materialDiagnosticKey.code+' / TCM/A5');
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await group.waitFor();
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    await group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true}).press('Enter');
    const scheme=p.getByRole('button',{name:'Схема',exact:true});if(await scheme.count())await scheme.click();
    const figure=p.getByRole('figure');await figure.waitFor();
    const svg=figure.locator('svg[data-actros-shift-node]');await svg.waitFor();
    const clipped=await svg.evaluate(node=>Array.from(node.querySelectorAll('text')).filter(n=>{const b=n.getBBox();return b.x<5||b.x+b.width>635;}).map(n=>n.textContent));
    assert.deepEqual(clipped,[],c.id);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal(await p.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    const rel=p.getByRole('region',{name:'Связанный датчик PowerShift'}).getByRole('link');
    const node=rows[i][1];
    const nodeId='actros-963-shift-node-'+node;
    assert.equal(await rel.getAttribute('href'),'#/techbase/master/material/'+nodeId+'/r1');
    if(i<2){
     await figure.getByRole('button',{name:'Увеличить схему'}).click();
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-actros-shift-node]').waitFor();
     await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
    }
    if(i===0||rows[i][1]!==rows[i-1][1]){
     await rel.click();
     await p.getByText('Коды A5 по этому датчику',{exact:true}).click();
     const wanted=rows.filter(r=>r[1]===node).map(r=>'TCM '+r[0]);
     const links=p.locator('details').filter({has:p.getByText('Коды A5 по этому датчику',{exact:true})}).getByRole('link');
     assert.deepEqual(await links.allTextContents(),wanted);
    }
   }
   assert.deepEqual(errors,[]);
   console.log('PASS 14 A5 sensor cards, diagrams and exact links at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
