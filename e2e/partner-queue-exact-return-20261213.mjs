import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {build} from 'esbuild';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
// Build the real router locally. Every browser request is fulfilled by a
// static file or the fixture below. No signed-in or production URL is used.
const base='http://queue-regression.invalid', rev='d'.repeat(40);
const bundled=await build({entryPoints:['web/src/main.tsx'],bundle:true,format:'esm',target:['es2018','chrome69'],
  jsx:'automatic',outfile:'app.js',write:false,logLevel:'error',minify:true,
  define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
  external:['/*.webp','/*.png','/*.jpg','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const content=new Map(bundled.outputFiles.map(f=>['/'+f.path.split('/').at(-1),f.contents]));
content.set('/',(await fs.readFile('web/index.html','utf8')).replaceAll('%BUILD%',rev.slice(0,8)));
const shots=process.env.QA_SHOTS_DIR||null;
if(shots)await fs.mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const roots=['web/public','web/dist'].map(f=>resolve(f));
const mode={
 insurance:{role:'insurer',route:'#/insurance/chats',stem:'/api/insurer/requests',detailStem:'/api/insurance/requests',detailRoute:'#/insurance/request/',field:'Найти страховое дело',search:'DAF',history:'История',title:/Дело №/,back:'К списку чатов',nav:'Страницы чатов',retry:'Повторить загрузку чатов'},
 inspection:{role:'inspection_operator',route:'#/inspections/processing',stem:'/api/insurer/inspections',detailStem:'/api/insurer/inspections',detailRoute:'#/inspections/',field:'Найти техосмотр',search:'DAF',history:'История техосмотров',title:/Техосмотр №/,back:'К техосмотрам',nav:'Страницы техосмотров',retry:'Повторить загрузку техосмотров'},
 courier:{role:'courier',route:'#/courier/jobs',stem:'/api/courier/jobs',detailStem:'/api/courier/jobs',detailRoute:'#/courier/jobs/',field:'Номер заказа',search:'',history:'История',title:/Доставка №/,back:'К моим доставкам',nav:'Страницы доставок',retry:'Повторить'},
};
const b=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM,args:['--disable-dev-shm-usage']}:{});
function uid(i){return '50d604cb-62a8-4528-9d8c-'+i.toString(16).padStart(12,'0');}
const last=uid(31);
function job(i,view){return {id:uid(i),shopOrderId:uid(i+1000),orderNumber:5500+i,status:view==='history'?'received':'arrived',
 deliveryAddress:'Учебный адрес, дом '+i,codeAttemptsRemaining:5,receivedAt:'2026-12-11T22:30:00Z',
 items:[{productId:'example-item',name:'Учебный фильтр',article:'AB-1234',qty:1}]};}
function service(i,view,k){return {id:uid(i),kind:k,status:view==='history'?'completed':'sent_to_partner',
 insurance_stage:view==='history'?'policy_issued':'received',case_number:String(5500+i),brand:'DAF',
 model:i===31?'XF 106 Последнее дело':'XF 106',year:2020,plate:'А555ВС47',customer_name:'Учебный клиент',
 comment:'Учебное обращение без реальных операций.',agent_name:'Учебный партнёр',created_at:'2026-12-11T14:00:00Z',
 staff_note:view==='history'?'Учебный результат':undefined};}
const sizes=[[320,568],[390,844],[568,320],[1440,900]];
const results=[];
async function run(kind,width,height,backMode='link',edge='normal'){
 const f={...mode[kind],...(edge==='number'?{search:'5531'}:{})};
 const out={kind,width,height,backMode,edge,checks:[],writes:[],errors:[],queries:[]};
 const returnPage=edge==='number'?1:2;
 const context=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===568?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await context.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>out.errors.push(String(e)));
 let sockets=[],phase='normal',lastRead=0,release=null;
 try{
  await context.addInitScript(({role,kind})=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode',kind==='courier'?'courier':'client');localStorage.setItem('traksos.cookie','1');},{role:f.role,kind});
  await context.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await context.route('**/*',async r=>{
   const request=r.request(),u=new URL(request.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(request.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
   if(request.method()!=='GET'){out.writes.push(p);return r.abort();}
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
   if(p==='/api/me')return r.fulfill({json:{id:'fixture-'+kind,name:'Учебный кабинет',roles:[f.role]}});
   if(p==='/api/courier/presence')return r.fulfill({json:{online:true}});
   if(p==='/api/insurer/finance')return r.fulfill({json:{entries:[],totals:[]}});
   if(p===f.stem+'/page'){
    const view=u.searchParams.get('view'),pn=Number(u.searchParams.get('page')),q=u.searchParams.get('q');
    out.queries.push([view,pn,q,phase]);lastRead++;
    if(phase==='error'&&pn===2)return r.fulfill({status:503,json:{error:'Временный учебный сбой'}});
    if(phase==='hold-return'&&view==='history'&&pn===2)await new Promise(ok=>{release=ok;});
    const total=phase==='shrink'?30:31;
    const historyIds=Array.from({length:total},(_,i)=>i+1);
    const all=view==='history'||view==='all'?historyIds:[80];
    const matched=kind==='courier'&&q?all.filter(i=>String(5500+i)===q):all;
    const ids=matched.slice((pn-1)*30,pn*30);
    const items=ids.map(i=>kind==='courier'?job(i,view):service(i,view,kind));
    return kind==='courier'?r.fulfill({json:{view,page:pn,pageSize:30,total:matched.length,totalUnits:matched.length,items}}):
     r.fulfill({json:{items,active:1,history:total,action:1,working:0,completed:total,page:pn,pageSize:30,stages:{policy_issued:total}}});
   }
   if(p===f.detailStem+'/'+last){
    if(kind==='courier')return r.fulfill({json:job(31,'history')});
    if(kind==='inspection')return r.fulfill({json:service(31,'history',kind)});
    return r.fulfill({json:{request:service(31,'history',kind),isPartner:true,isClient:false,proposals:[],messages:[],hasPolicy:false,policy:null}});
   }
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   if(content.has(p)){
    const value=content.get(p);return r.fulfill({body:typeof value==='string'?value:Buffer.from(value),contentType:mime[p==='/'?'.html':extname(p)]});
   }
   for(const root of roots){
    const file=resolve(root,'.'+p);
    if(!file.startsWith(root+'/'))continue;
    try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}catch{}
   }
   return r.fulfill({status:404,body:''});
  });
  const button=n=>page.getByRole('button',{name:n,exact:true});
  const search=page.getByRole('searchbox',{name:f.field,exact:true});
  const nav=page.getByRole('navigation',{name:f.nav,exact:true});
  const lastLink=page.locator('a[href="'+f.detailRoute+last+'"]').first();
  const status=kind==='courier'?page.locator('main p[role="status"]').filter({hasText:/Найдено:/}):nav.getByRole('status');
  async function historyPageTwo(){
   await button(f.history).click();
   await search.fill(f.search);await search.press('Enter');
   const next=nav.getByRole('button',{name:kind==='courier'?'Следующая страница':'Далее',exact:true});
   await page.waitForFunction(()=>[...document.querySelectorAll('main nav button')].some(x=>!x.disabled&&/^(Далее|Следующая страница)$/.test(x.textContent||'')));
   await next.press('Enter');
   await lastLink.waitFor();
   assert.ok(out.queries.some(([v,p,q])=>v==='history'&&p===2&&q===f.search));
   assert.match(await status.textContent(),/страница 2 из 2/i);
  }
  async function trigger(){
   for(let i=0;i<60&&!sockets.length;i++)await page.waitForTimeout(30);
   assert.ok(sockets.length>0,'Missing realtime socket');
   await sockets.at(-1).send(JSON.stringify(kind==='courier'?{type:'shop',shopOrderId:uid(1031)}:{type:'vehicle_service',kind,requestId:last}));
  }
  await page.goto(base+'/'+f.route);
  if(edge==='number'){
   await button(f.history).click();await search.fill(f.search);await search.press('Enter');
   await lastLink.waitFor();
   await page.waitForFunction(()=>[...document.querySelectorAll('main [role="status"]')].some(e=>/Найдено: 1 · страница 1 из 1/i.test(e.textContent||'')));
  }else await historyPageTwo();
  out.checks.push('requested history and specific page render');
  const accountQueries=out.queries.length;
  await lastLink.press('Enter');
  await page.waitForURL(base+'/'+f.detailRoute+last);
  const back=page.getByRole('link',{name:new RegExp(f.back)}).first();
  await back.waitFor();
  if(edge==='missing')phase='shrink';
  if(edge==='interrupt')phase='hold-return';
  if(backMode==='browser')await page.goBack();else await back.press('Enter');
  await page.waitForURL(base+'/'+f.route);
  await search.waitFor();
  if(edge==='interrupt'){
   for(let i=0;i<60&&!release;i++)await page.waitForTimeout(30);
   assert.ok(release,'Returned scoped read did not start');
   await search.focus();await search.evaluate(el=>el.blur());
   phase='normal';release();
  }
  await page.waitForFunction(pn=>[...document.querySelectorAll('main [role="status"]')].some(e=>
    new RegExp('страница '+pn+' (из '+pn+'|больше недоступна)','i').test(e.textContent||'')),returnPage);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await search.inputValue(),f.search);
  assert.equal(await button(f.history).getAttribute('aria-pressed'),'true');
  assert.deepEqual(out.queries.slice(accountQueries).map(x=>x.slice(0,3)),[['history',returnPage,f.search]],'Return read must not flash an unrelated page');
  const focused=await page.evaluate(()=>({tag:document.activeElement?.tagName,href:document.activeElement?.getAttribute('href'),
    fallback:document.activeElement?.hasAttribute('data-queue-return-heading')}));
  out.return={focused,status:await status.textContent()};
  if(edge==='missing'){
   assert.equal(await lastLink.count(),0);
   assert.equal(focused.fallback,true,'Missing row must focus the queue heading');
   assert.match(out.return.status,/страница 2 больше недоступна/i);
   assert.equal(await page.getByText(/по выбранным условиям.*нет|доставок не найдено/i).count(),0);
   out.checks.push('missing row keeps filter and focuses queue heading');
  }else if(edge==='interrupt'){
   assert.equal(focused.tag,'BODY','Blur after deliberate interaction must not be overridden');
   out.checks.push('late result does not restore after manual focus change');
  }else{
   assert.equal(focused.href,f.detailRoute+last,'Return focus must land on the exact row');
   out.checks.push('return preserves search, filter, page and exact row focus');
  }
  if(shots&&backMode==='link'&&edge==='normal')await page.screenshot({path:shots+'/'+kind+'-'+width+'-return.png'});
  if(edge!=='normal'){
   assert.deepEqual(out.writes,[]);assert.deepEqual(out.errors,[]);
   return;
  }
  const n=lastRead;
  phase='error';await trigger();
  await button(f.retry).waitFor();
  assert.ok(lastRead>n&&out.queries.at(-1)[1]===2);
  assert.equal(await lastLink.count(),0);
  phase='normal';await button(f.retry).press('Enter');
  await lastLink.waitFor();
  assert.deepEqual(out.queries.at(-1).slice(0,3),['history',2,f.search]);
  out.checks.push('503 не выглядит пустой историей; повтор на правильной странице');
  phase='shrink';await trigger();
  const recovery=nav.getByRole('button',{name:kind==='courier'?'К последней доступной странице':'К последней странице',exact:true});
  await recovery.waitFor();
  assert.equal(await lastLink.count(),0);
  out.shrink={status:await status.textContent(),emptyLabel:await page.getByText(/по выбранным условиям.*нет|доставок не найдено/i).allTextContents()};
  assert.match(out.shrink.status??'',/страница 2 больше недоступна/i);
  assert.deepEqual(out.shrink.emptyLabel,[],'Unavailable page may not masquerade as an empty search');
  if(shots&&backMode==='link')await page.screenshot({path:shots+'/'+kind+'-'+width+'-shrink.png'});
  await recovery.press('Enter');
  await page.waitForFunction(()=>[...document.querySelectorAll('main [role="status"]')].some(e=>/страница 1 из 1/i.test(e.textContent||'')));
  assert.match(await status.textContent(),/страница 1 из 1/i);
  assert.equal(await page.locator('main a[href="'+f.detailRoute+uid(30)+'"]').count(),1);
  out.checks.push('пути на последнюю доступную страницу без потери поиска');
  out.dims=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert.deepEqual(out.writes,[]);assert.deepEqual(out.errors,[]);
 }catch(e){out.error=String(e);if(release)release();if(shots)try{await page.screenshot({path:shots+'/'+kind+'-'+width+'-'+backMode+'-'+edge+'-error.png'});}catch{}}
 finally{await context.close();results.push(out);}
}
try{
 for(const [w,h] of sizes)await Promise.all(Object.keys(mode).map(k=>run(k,w,h)));
 const backSizes=process.env.QA_FULL_BACK==='1'?sizes:[[390,844]];
 for(const [w,h] of backSizes)await Promise.all(Object.keys(mode).map(k=>run(k,w,h,'browser')));
 await Promise.all(Object.keys(mode).map(k=>run(k,390,844,'link','missing')));
 await Promise.all(Object.keys(mode).map(k=>run(k,390,844,'link','interrupt')));
 await run('courier',390,844,'link','number');
}finally{await b.close();}
const failed=results.filter(x=>x.error);
if(failed.length)console.error(JSON.stringify(failed,null,2));
assert.deepEqual(failed,[],'Exact partner queue regressions failed');
console.log('PASS partner archive: '+results.length+' browser groups; scoped return, out-of-range messages, retry, missing row and late focus');


await import('./partner-workdesk-explicit-retry-20261213.mjs');
