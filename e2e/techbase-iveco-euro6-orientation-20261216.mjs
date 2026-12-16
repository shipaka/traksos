import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {basename,extname,resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';
import {techBaseAudience,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../server/src/domain/techbase.ts';
import {IVECO_EUROCARGO_BODY} from '../server/src/domain/techbaseIvecoEurocargoBody.ts';
import {IVECO_STRALIS_BODY} from '../server/src/domain/techbaseIvecoStralisBody.ts';
import {catalogModelMatches,materialSearchMatches} from '../web/src/screens/techBaseSearchPresentation20261209.ts';

const cards=[...IVECO_EUROCARGO_BODY,...IVECO_STRALIS_BODY];
const ids=new Set(cards.map(row=>row.id)),detail=techBaseIllustratedVersionForRoles;
const master=techBaseDirectoryForRoles(['master'],'master').filter(row=>ids.has(row.id));
assert.equal(ids.size,16);
assert.equal(master.length,16);
assert.equal(techBaseDirectoryForRoles(['client','driver'],'driver').filter(row=>ids.has(row.id)).length,0);
for(const row of master){
 const card=detail(['master'],'master',row.id,'r1');
 assert.ok(card);
 assert.deepEqual(row.illustratedRef,{id:row.id,version:'r1'});
 assert.equal(row.url,undefined);
 assert.equal(row.illustratedMaterial,undefined);
 assert.equal(row.catalogDiagnosticKey,undefined);
 assert.equal(card.illustratedMaterial.placementSketch,row.id);
 assert.equal(card.illustratedMaterial.status,'approved');
 assert.equal(card.materialStructure.coverage.location,'confirmed');
 assert.equal(card.materialStructure.coverage.diagram,'physical');
 assert.equal(card.materialStructure.coverage.parameters,'unconfirmed');
 assert.equal(card.materialParameters,undefined);
 assert.match(card.warning,/год не подтверждает/);
 const other=row.id.startsWith('iveco-eurocargo-')?'Stralis Euro VI':'Eurocargo Euro VI';
 assert.ok(!row.models.some(m=>catalogModelMatches('Iveco',m,other)));
 assert.ok(materialSearchMatches(row.catalogSearchAliases[0],row));
 assert.equal(detail(['driver'],'master',row.id,'r1'),null);
 assert.equal(detail([],'master',row.id,'r1'),null);
 assert.equal(detail(['master'],'master',row.id,'r2'),null);
}

// Built web UI with in-memory rehearsal of the exact server catalogue functions.
// No live network, database, users, protected pilot texts or production writes.
const base='http://iveco-euro6-orientation-stand.invalid',rev=process.env.QA_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const output=await build({absWorkingDir:resolve('web'),entryPoints:['src/main.tsx'],bundle:true,outfile:'dist/app.js',format:'esm',
 target:['chrome69','es2018'],write:false,jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"',__API_URL__:'""',__TRAKSOS_BUILD_REV__:JSON.stringify(rev)},
 loader:{'.css':'css','.svg':'file','.webp':'file'},external:['/*.webp','/*.svg','/*.png','/*.jpg','/*.jpeg']});
const rendered=new Map(output.outputFiles.map(f=>['/'+basename(f.path),Buffer.from(f.contents)]));
rendered.set('/',Buffer.from((await readFile('web/index.html','utf8')).replaceAll('%BUILD%','iveco-orientation-test')));
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
try{
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const reads=[],errors=[],writes=[],drawings=new Set();
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(a==='/api/me')return r.fulfill({json:{id:'fixture-master',name:'Учебный мастер',roles:['master'],
     performer:{id:'fixture-master',kind:'master',line_status:'online',online:true,approved:true,status:'active',verification:'approved',specialties:['electric']}}});
    const roles=['master'];
    if(a==='/api/techbase')return r.fulfill({json:{audiences:techBaseAudience(roles),documents:master}});
    const exact=a.match(/^\/api\/techbase\/materials\/([^/]+)\/([^/]+)$/);
    if(exact){const card=detail(roles,u.searchParams.get('audience'),exact[1],exact[2]);reads.push(a);return r.fulfill(card?{json:card}:{status:404,json:{}});}
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    if(rendered.has(a))return r.fulfill({body:rendered.get(a),contentType:a==='/'?'text/html':mime[extname(a)]});
    const asset=resolve('web/public','.'+a);
    if(asset.startsWith(resolve('web/public')+'/'))try{return await r.fulfill({path:asset,contentType:mime[extname(a)]});}catch{}
    return r.fulfill({status:404,body:''});
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7500);
   for(const [i,row] of master.entries()){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Iveco');
    const model=form.getByLabel('Модель',{exact:true}),year=form.getByLabel('Год выпуска',{exact:true});
    const link=p.getByRole('link',{name:'Открыть иллюстрацию: '+row.title,exact:true});
    const opposite=row.id.startsWith('iveco-eurocargo-')?'Stralis Euro VI':'Eurocargo Euro VI';
    if(i===0||row.id.endsWith('-st14a')){
     await model.fill(opposite);
     assert.equal(await link.count(),0);
     await model.fill(row.models[0]);
     await year.fill('2008');
     assert.equal(await link.count(),0);
     await year.clear();
    }
    await model.fill(row.models[0]);
    await form.getByLabel('Название, модель или система').fill(row.catalogSearchAliases[0]);
    const section=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:row.system})});
    await section.waitFor();
    if(await section.getAttribute('open')===null)await section.locator(':scope > summary').press('Enter');
    assert.equal(await link.getAttribute('href'),'#/techbase/master/material/'+row.id+'/r1');
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const fig=p.getByRole('figure'),svg=fig.locator('svg[data-iveco-orientation]');
    await svg.waitFor();
    await fig.getByText('Карта расположения',{exact:true}).waitFor();
    assert.ok(reads.includes('/api/techbase/materials/'+row.id+'/r1'));
    const layout=await svg.getAttribute('data-iveco-orientation');
    assert.match(layout,row.id.startsWith('iveco-eurocargo-')?/^e-/:/^s-/);
    drawings.add(layout);
    assert.ok(await svg.evaluate(el=>el.querySelectorAll('path,line,rect,polygon,circle,ellipse').length>5 && !el.querySelector('image,a,script,foreignObject')));
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),row.id);
    if(i===0||i===master.length-1){
     const zoom=fig.getByRole('button',{name:'Увеличить схему'});await zoom.press('Enter');
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-iveco-orientation="'+layout+'"]').waitFor();
     if(w>900)await p.keyboard.press('Escape');
     else await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
    }
   }
   assert.equal(drawings.size,11,'11 distinct physical orientation boards');
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS Iveco Euro VI: 16 exact opens, 11 authored orientations',w,h);
  }finally{await c.close();}
 }
}finally{await browser.close();}
