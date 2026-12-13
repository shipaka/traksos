import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const base='http://support-list-regression.invalid', rev='support-return-regression';
const root=await fs.mkdtemp(resolve(tmpdir(),'traksos-support-return-'));
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
await build({entryPoints:['web/src/main.tsx'],bundle:true,format:'esm',target:['es2018','chrome69'],jsx:'automatic',
  outfile:resolve(root,'app.js'),logLevel:'error',define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
  external:['/*.webp','/*.png','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const html=await fs.readFile('web/index.html','utf8');
await fs.writeFile(resolve(root,'index.html'),html.replaceAll('%BUILD%',rev.slice(0,8)));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const viewports=[[320,568],[390,844],[568,320],[1440,900]];
const roles=['client','admin','moderator'];
const routes={client:'#/support',admin:'#/admin/section/support',moderator:'#/moderation/support'};
const uid=i=>'50d604cb-62a8-4528-9d8c-'+i.toString(16).padStart(12,'0');
const last=uid(31), open=uid(47),time='2026-12-11T14:00:00Z';
const makeRow=(n,status)=>({id:uid(n),number:7000+n,topic:'Учебный вопрос '+n,status,created_at:time,updated_at:time,
  first_pending:false,overdue:false,name:'Учебный участник'});
const detail=(id,status)=>({id,status,number:id===last?7031:7047,topic:'Учебная переписка',createdAt:time,messages:[{id:'m1',body:'Учебное сообщение'}]});
async function run([width,height],role){
 const ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===568?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],queries=[],checks=[];
 const id=width+'x'+height+'-'+role;
 page.on('pageerror',e=>errors.push(String(e)));
 let closePhase='lost-before-server', actual='open', fail=false,shrink=false,closeReads=0;
 try{
  await ctx.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.token','qa-token');},role);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(req.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
   if(req.method()==='POST'&&p==='/api/support/'+open+'/close'){
     writes.push(p);
     if(closePhase==='lost-after-commit')actual='closed';
     return r.fulfill({status:503,json:{error:'fixture-lost-response',message:'Учебный сбой'}});
   }
   if(req.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
   if(p==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный участник',roles:[role]}});
   if(p==='/api/support/page'||p==='/api/admin/support/page'){
     const status=u.searchParams.get('status'), pn=Number(u.searchParams.get('page')), q=u.searchParams.get('q');
     queries.push([p,status,pn,q]);
     const total=status==='closed'?(shrink?30:31):1;
     const n=status==='closed'?Array.from({length:total},(_,i)=>i+1).slice((pn-1)*30,pn*30):[47];
     return r.fulfill({json:{status,page:pn,pageSize:30,total,serverNow:time,items:n.map(i=>makeRow(i,status))}});
   }
   if(p==='/api/support/'+last)return r.fulfill({json:detail(last,'closed')});
   if(p==='/api/support/'+open){
     closeReads++;
     if(fail)return r.fulfill({status:503,json:{error:'fixture-verify'}});
     return r.fulfill({json:detail(open,actual)});
   }
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   const file=resolve(root,p==='/'?'index.html':'.'+p);
   if(!file.startsWith(root+'/'))return r.abort();
   try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}catch{return r.fulfill({status:404,body:''});}
  });
  const button=n=>page.getByRole('button',{name:n,exact:true});
  const search=page.getByRole('searchbox',{name:'Номер обращения, заявки или доставки'});
  const row=page.locator('a[href="#/support/'+last+'"]');
  await page.goto(base+'/'+routes[role]);await button('Закрытые').click();
  await search.fill('700');await search.press('Enter');
  await button('Следующая страница').press('Enter');await row.waitFor();
  assert.equal(queries.at(-1)[0],role==='client'?'/api/support/page':'/api/admin/support/page');
  assert.deepEqual(queries.at(-1).slice(1),['closed',2,'700']);
  const href='#/support/'+last;
  const returnCheck=async()=>{
   await page.waitForURL(base+'/'+routes[role]);await row.waitFor();
   assert.equal(await search.inputValue(),'700');
   assert.equal(await button('Закрытые').getAttribute('aria-pressed'),'true');
   assert.deepEqual(queries.at(-1).slice(1),['closed',2,'700']);
   await page.waitForFunction(h=>document.activeElement?.getAttribute('href')===h,href);
   assert.equal(await page.evaluate(()=>JSON.stringify(history.state??{}).includes('#/support/')),false);
  };
  await row.press('Enter');await page.waitForURL(base+'/'+href);await page.getByRole('heading',{name:/Учебная переписка/}).waitFor();await page.goBack();await returnCheck();
  await row.press('Enter');await page.waitForURL(base+'/'+href);await page.getByRole('heading',{name:/Учебная переписка/}).waitFor();
  await page.getByRole('link',{name:/Назад/}).first().press('Enter');await returnCheck();
  await row.press('Enter');await page.waitForURL(base+'/'+href);await page.getByRole('heading',{name:/Учебная переписка/}).waitFor();shrink=true;
  await page.goBack();
  await page.getByText(/Ранее открытое обращение больше не в этой выдаче/).waitFor();
  assert.equal(await search.inputValue(),'700');assert.equal(await row.count(),0);
  assert.equal(await button('К первой доступной странице').isVisible(),true);
  checks.push('both Back routes restore closed filter, page and exact focus; missing row not substituted');

  await page.goto(base+'/#/support/'+open);
  const close=button(role==='client'?'Вопрос решён — закрыть':'Закрыть обращение');
  const verify=button('Проверить состояние обращения'),send=button('Отправить сообщение');
  await close.waitFor();const before=closeReads;await close.press('Enter');await verify.waitFor();
  assert.equal(writes.length,1);assert.equal(closeReads,before);
  assert.ok(await page.getByText('Статус уточняется',{exact:true}).isVisible());
  assert.ok(await close.isDisabled()&&await send.isDisabled());
  fail=true;await verify.press('Enter');await page.getByText(/Не удалось проверить состояние обращения/).waitFor();
  assert.ok(await close.isDisabled());assert.equal(writes.length,1);
  fail=false;await verify.press('Enter');await page.getByText(/Теперь можно закрыть его вручную/).waitFor();
  assert.equal(writes.length,1);assert.ok(await close.isEnabled());
  closePhase='lost-after-commit';await close.press('Enter');await verify.waitFor();
  await verify.press('Enter');await button('Новое обращение').waitFor();
  assert.equal(writes.length,2);assert.equal(await close.count(),0);assert.equal(await send.count(),0);
  await page.getByText('Состояние подтверждено: обращение закрыто.',{exact:true}).waitFor();
  assert.ok(await page.getByText('Закрыто',{exact:true}).isVisible());
  checks.push('closed only after manual read, uncertain state blocks writes, no automatic retry');
  assert.deepEqual(errors,[]);
  if(shots)await page.screenshot({path:resolve(shots,'support-'+id+'.png')});
  console.log('PASS support',id,checks.join('; '));
 }catch(e){console.log(JSON.stringify({id,url:page.url(),queries,state:await page.evaluate(()=>history.state),body:(await page.locator("body").innerText()).slice(-1800)}));if(shots)await page.screenshot({path:resolve(shots,'fail-'+id+'.png')}).catch(()=>{});throw e;}
 finally{await ctx.close();}
}
try{for(const size of viewports)await Promise.all(roles.map(role=>run(size,role)));}
finally{await b.close();await fs.rm(root,{recursive:true,force:true});}
