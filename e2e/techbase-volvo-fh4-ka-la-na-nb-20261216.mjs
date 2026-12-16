import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {basename,extname,resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';
import {techBaseAudience,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../server/src/domain/techbase.ts';
import {VOLVO_FH4_CAB_TILT_BODY_BUILDER as cards} from '../server/src/domain/techbaseVolvoFh4CabTiltBodyBuilder.ts';
import {catalogModelMatches,materialSearchMatches} from '../web/src/screens/techBaseSearchPresentation20261209.ts';

const ids=new Set(cards.map(row=>row.id)),detail=techBaseIllustratedVersionForRoles;
const master=techBaseDirectoryForRoles(['master'],'master').filter(row=>ids.has(row.id));
assert.equal(ids.size,12);
assert.equal(master.length,12);
assert.equal(techBaseDirectoryForRoles(['client','driver'],'driver').filter(row=>ids.has(row.id)).length,0);
assert.deepEqual(cards.filter(row=>row.materialParameters).map(row=>[row.id.split('-').at(-1),row.materialParameters.rows[0].value]),[['f45','30'],['f19','15'],['f88','15']]);
assert.deepEqual([...new Set(cards.map(row=>row.materialStructure.block.id))].sort(),['volvo-fh4-ka','volvo-fh4-la','volvo-fh4-na','volvo-fh4-nb']);
for(const row of master){
 const card=detail(['master'],'master',row.id,'r1');
 assert.ok(card);
 assert.deepEqual(row.illustratedRef,{id:row.id,version:'r1'});
 assert.equal(row.url,undefined);
 assert.equal(row.illustratedMaterial,undefined);
 assert.equal(row.catalogDiagnosticKey,undefined);
 assert.equal(row.materialDiagnosticKey,undefined);
 assert.equal(row.modelYearFrom,undefined);
 assert.equal(row.modelYearTo,undefined);
 assert.equal(card.illustratedMaterial.placementSketch,row.id);
 assert.equal(card.illustratedMaterial.status,'approved');
 assert.ok(card.illustratedMaterial.path.every(p=>typeof p==='string'&&p.length<=38));
 assert.equal(card.materialStructure.coverage.location,'unconfirmed');
 assert.equal(card.materialStructure.coverage.diagram,'functional');
 for(const chid of ['A740874','B645496','D200003','W112925'])assert.ok(card.warning.includes(chid));
 for(const model of ['FH (4)','Volvo FH4'])assert.ok(row.models.some(x=>catalogModelMatches('Volvo',x,model)));
 assert.ok(!row.models.some(x=>catalogModelMatches('Volvo',x,'FH3')));
 assert.ok(materialSearchMatches(row.catalogLiteralCode??row.catalogSearchAliases[0],row));
 for(const terms of [row.catalogLiteralCode+'0','S262B','F15','Volvo FH3 F19'])assert.equal(materialSearchMatches(terms,row),false);
 assert.equal(detail(['driver'],'master',row.id,'r1'),null);
 assert.equal(detail([],'master',row.id,'r1'),null);
 assert.equal(detail(['master'],'master',row.id,'r2'),null);
}
for(const [query,end] of [['Volvo FH4 S52R','ka-s52-pair'],['Volvo FH4 EL3','nb-el2-el3'],['M11_RHD','ka-m11']])
 assert.deepEqual(master.filter(row=>materialSearchMatches(query,row)).map(row=>row.id),['volvo-fh4-aux-'+end]);

// Built web UI with in-memory rehearsal of the exact server catalogue functions.
// No live network, database, users, protected pilot texts or production writes.
const base='http://volvo-fh4-aux-stand.invalid',rev=process.env.QA_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const output=await build({absWorkingDir:resolve('web'),entryPoints:['src/main.tsx'],bundle:true,outfile:'dist/app.js',format:'esm',
 target:['chrome69','es2018'],write:false,jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"',__API_URL__:'""',__TRAKSOS_BUILD_REV__:JSON.stringify(rev)},
 loader:{'.css':'css','.svg':'file','.webp':'file'},external:['/*.webp','/*.svg','/*.png','/*.jpg','/*.jpeg']});
const rendered=new Map(output.outputFiles.map(f=>['/'+basename(f.path),Buffer.from(f.contents)]));
rendered.set('/',Buffer.from((await readFile('web/index.html','utf8')).replaceAll('%BUILD%','aux-test')));
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
try{
 for(const [w,h] of [[1440,900],[390,844]]){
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
    await form.getByLabel('Марка техники').fill('Volvo');
    const model=form.getByLabel('Модель',{exact:true});
    const link=p.getByRole('link',{name:'Открыть иллюстрацию: '+row.title,exact:true});
    if(i===0){
     await model.fill('FH3');
     await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor().catch(async e=>{console.error(await p.locator('body').innerText());throw e;});
     assert.equal(await link.count(),0);
    }
    await model.fill(w===390?'Volvo FH4':'FH (4)');
    await form.getByLabel('Название, модель или система').fill(row.catalogLiteralCode??row.catalogSearchAliases[0]);
    const section=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:row.system})});
    await section.waitFor();
    if(await section.getAttribute('open')===null)await section.locator(':scope > summary').press('Enter');
    assert.equal(await link.getAttribute('href'),'#/techbase/master/material/'+row.id+'/r1');
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const fig=p.getByRole('figure'),svg=fig.locator('svg[data-volvo-fh4-aux="'+row.id+'"]');
    await svg.waitFor().catch(async e=>{console.error(row.id,p.url(),reads,await p.locator('body').innerText());throw e;});
    await fig.getByText('Схема связи',{exact:true}).waitFor();
    assert.ok(reads.includes('/api/techbase/materials/'+row.id+'/r1'));
    assert.equal(await svg.locator('[data-tech-zoom-target="true"]').count(),1);
    const bounded=await svg.evaluate(node=>{
     const h=node.viewBox.baseVal.height;
     return [...node.querySelectorAll('text')].every(e=>{const b=e.getBBox();return b.x>=3&&b.x+b.width<=637&&b.y>=0&&b.y+b.height<=h;});
    });
    assert.ok(bounded,'text bounds: '+row.id);
    drawings.add(await svg.evaluate(el=>[...el.querySelectorAll('path,g[transform]')].map(n=>n.getAttribute('d')??n.getAttribute('transform')).join('|')));
    assert.deepEqual(await fig.locator('li b').allTextContents(),row.illustratedMaterial?.path??detail(['master'],'master',row.id,'r1').illustratedMaterial.path);
    const details=detail(['master'],'master',row.id,'r1');
    if(details.materialParameters)await p.getByRole('region',{name:'Подтверждённые характеристики'}).getByText(details.materialParameters.rows[0].label,{exact:true}).waitFor();
    else assert.equal(await p.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(i===0||i===master.length-1){
     const zoom=fig.getByRole('button',{name:'Увеличить схему'});await zoom.press('Enter');
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-volvo-fh4-aux="'+row.id+'"]').waitFor();
     if(w>900)await p.keyboard.press('Escape');
     else await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
     await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
    }
   }
   assert.equal(drawings.size,12,'twelve different graphic node/link compositions');
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS Volvo FH4 KA/LA/NA/NB: 12 exact card opens, search and original diagrams',w,h);
  }finally{await c.close();}
 }
}finally{await browser.close();}
