import {chromium,devices} from 'playwright';
import {build} from 'esbuild';
import {tmpdir} from 'node:os';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const base='http://admin-global-search-test.invalid',rev='admin-search-regression',root=await fs.mkdtemp(resolve(tmpdir(),'traksos-admin-search-'));
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
await build({entryPoints:['web/src/main.tsx'],bundle:true,format:'esm',target:['es2018','chrome69'],jsx:'automatic',outfile:resolve(root,'app.js'),minify:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},external:['/*.webp','/*.png','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const html=await fs.readFile('web/index.html','utf8');
await fs.writeFile(resolve(root,'index.html'),html.replaceAll('%BUILD%',rev.slice(0,8)));
const photoPath='traksos-brand-logo-approved-618.png';
try{await fs.copyFile(resolve('web/public',photoPath),resolve(root,photoPath));}catch{
  try{await fs.copyFile(resolve('web/dist',photoPath),resolve(root,photoPath));}catch{}
}
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const sizes=[[320,568],[390,844],[568,320],[1440,900]];
const focus=()=>({tag:document.activeElement?.tagName,text:document.activeElement?.getAttribute('placeholder')??document.activeElement?.textContent?.trim().slice(0,40)});
function uid(i){return '50d604cb-62a8-4528-9d8c-'+i.toString(16).padStart(12,'0');}
const exact=(id,name,more={})=>({id:uid(id),phone:'+79995554321',name,roles:['client'],status:'active',...more});
const plateOwner=exact(95,'Учебный владелец тягача');
const unrelated=exact(96,'Учебный посторонний владелец',{phone:'+79031231788'});
const alpha=exact(87,'Учебный Альфа');
const beta=exact(88,'Учебный Бета');
const long=exact(89,'Контрольный клиент',{company_name:'СевероЗападноеАвтотранспортноеУправлениеМежрегиональныхГрузовыхПеревозок',status:'blocked'});
const sample=Array.from({length:50},(_,i)=>exact(100+i,'Петров '+(100+i)));
function pause(ms){return new Promise(s=>setTimeout(s,ms));}
async function run([width,height],kind){
 const o={kind,width,height,writes:[],unexpected:[],queries:[],errors:[],controls:[]};
 const role=kind.startsWith('moderator')?'moderator':'admin';
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:height===320?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>o.errors.push(String(e)));
 let betaMode='fail',resolver,lastPhoto=0,dropNextAlpha=false;
 await c.addInitScript(role=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.cookie','1');},role);
 await c.routeWebSocket('**/ws?*',s=>{});
 await c.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),path=u.pathname;
  if(u.origin!==base)return r.abort();
  if(req.method()==='POST'&&path==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(req.method()!=='GET'){o.writes.push(path);return r.abort();}
  if(path==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
  if(path==='/api/me')return r.fulfill({json:{id:'fixture-'+role,name:'Учебный оператор',roles:[role]}});
  if(path==='/api/admin/search'){
   const k=u.searchParams.get('q');o.queries.push(k);
   const offset=Number(u.searchParams.get('offset')??0);
   const payload=(users,orders=[],usersTotal=users.length)=>r.fulfill({json:{users,orders,usersTotal,offset,pageSize:50}});
   if(k==='А123ВС178'||k==='Б123ВХ178')return payload(k==='А123ВС178'?[plateOwner]:[]);
   if(k==='Петров')return payload(offset===0?sample:[exact(52,'Петров 51')],[],51);
   if(k==='Альфа'&&dropNextAlpha){dropNextAlpha=false;return payload([]);}
   if(k==='Бета'&&betaMode!=='ok'){
    await new Promise(resolve=>{resolver=resolve;});
    if(betaMode==='fail')return r.fulfill({status:503,json:{error:'Временный учебный сбой поиска'}});
   }
   return payload(k==='Альфа'?[alpha]:k==='Бета'?[beta]:k==='Контрольный'?[long]:[],k==='9702'?[{id:uid(9702),number:9702,status:'completed',service:'electric',created_at:'2026-12-11T22:30:00Z'}]:[]);
  }
  if(path==='/api/admin/users/'+alpha.id)return r.fulfill({json:{user:{...alpha,created_at:'2026-12-11T22:30:00Z'},pricing:{defaultFeePct:5,bonus:0,feePctOverride:null,bonusEntries:[]},asClient:[],asPerformer:[],vehicles:[],sessions:[],reviews:[],payments:[],events:[],performer:null}});
  if(path==='/api/admin/verification')return r.fulfill({json:[{id:uid(8907),name:'Учебный мастер',phone:'+79999990000',kind:'master',submitted_at:'2026-12-11T22:30:00Z',flags:[],missing:[],docs:[{id:uid(8908),name:'Учебный снимок',status:'pending'}]}]});
  if(path==='/api/documents/'+uid(8908)+'/file'){
   lastPhoto++;
   if(lastPhoto===1)return r.fulfill({status:503,json:{error:'Учебный снимок недоступен'}});
   return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="420" height="300"><rect width="420" height="300" fill="#d0dfeb"/><rect x="28" y="58" width="364" height="184" fill="#274062"/><text x="44" y="124" fill="#fff">SYNTHETIC DOCUMENT / NOT A REAL PERSON</text><text x="44" y="152" fill="#fff">TRAKSOS QA · 123456</text></svg>'});
  }
  if(path.startsWith('/api/')){o.unexpected.push(path);return r.fulfill({json:[]});}
  const file=resolve(root,path==='/'?'index.html':'.'+path);
  if(!file.startsWith(root+'/'))return r.abort();
  try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}catch{return r.fulfill({status:404,body:''});}
 });
 try {
  if(kind==='search'){
   await p.goto(base+'/#/admin/section/search');
   const field=p.getByPlaceholder('Телефон, имя, компания, № заявки, госномер');
   const submit=p.getByRole('button',{name:'Найти',exact:true});const al=p.getByRole('link',{name:/Учебный Альфа/});const be=p.getByRole('link',{name:/Учебный Бета/});
   await field.waitFor();assert.equal(await submit.isDisabled(),true);
   await field.fill('Альфа');await field.press('Enter');await al.waitFor();o.controls.push('отдельный точный поиск пользователя');
   await field.fill('Бета');await field.press('Enter');await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(e=>e.textContent==='Найти'&&e.disabled));
   for(let i=0;i<60&&!resolver;i++)await pause(45);assert.ok(resolver);
   assert.equal(await al.count(),0,'Previous results must not masquerade as pending Beta');
   await p.getByRole('status').filter({hasText:/Ищем по запросу.*Бета/}).waitFor();
   if(shots&&(width===320||width===1440))await p.screenshot({path:resolve(shots,'search-'+width+'-pending.png')});
   resolver();
   const error=p.getByRole('alert').filter({hasText:/Бета/});await error.waitFor();
   assert.equal(await al.count(),0);
   if(shots&&(width===320||width===1440))await p.screenshot({path:resolve(shots,'search-'+width+'-failed.png')});
   betaMode='ok';await error.getByRole('button',{name:'Повторить поиск'}).press('Enter');await be.waitFor();
   assert.equal(await al.count(),0);assert.match(await be.textContent(),/Клиент/);
   o.controls.push('отдельный поиск, понятные роли, ожидание, 503 и повтор');
   await field.fill('Нет Учебного Совпадения');await field.press('Enter');await p.getByText('Ничего не нашлось',{exact:true}).waitFor();o.controls.push('реальный пустой ответ отличим от предыдущего списка');
   await field.fill('9702');await field.press('Enter');await p.getByRole('link',{name:/Заявка №9702/}).waitFor();o.controls.push('номер открывает ссылку на нужную заявку');
   await field.fill('Петров');await field.press('Enter');const rows=p.locator('a[href^="#/admin/user/"]');await p.waitForFunction(()=>document.querySelectorAll('a[href^="#/admin/user/"]').length===50);
   await p.getByRole('status').filter({hasText:/1–50 из 51/}).waitFor();
   const pager=p.getByRole('navigation',{name:'Страницы пользователей в поиске'});
   await pager.getByRole('button',{name:'Следующая'}).press('Enter');
   await p.getByRole('link',{name:/Петров 51/}).waitFor();
   assert.equal(await rows.count(),1);
   await p.getByRole('status').filter({hasText:/51 из 51/}).waitFor();
   await pager.getByRole('button',{name:'Предыдущая'}).press('Enter');
   await p.waitForFunction(()=>document.querySelectorAll('a[href^="#/admin/user/"]').length===50);
   o.controls.push('граница 50, последняя запись и возврат на первую страницу');
   await field.fill('Контрольный');await field.press('Enter');
   const l=p.getByRole('link',{name:/Контрольный клиент/});await l.waitFor();
   o.overflow=await l.evaluate(e=>{let text=e.querySelector('b'),badge=e.querySelector('.pill'),r=e.getBoundingClientRect(),t=text.getBoundingClientRect(),s=badge.getBoundingClientRect();return {window:innerWidth,viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth,link:[r.left,r.right],title:[t.left,t.right],titleInk:[text.clientWidth,text.scrollWidth],badge:[s.left,s.right],intersects:t.right>s.left+1};});
   if(shots&&(width===320||width===1440))await p.screenshot({path:resolve(shots,'search-'+width+'-long.png')});
   assert.ok(o.overflow.badge[0]>=o.overflow.link[0]&&o.overflow.badge[1]<=o.overflow.link[1],'Blocked badge was clipped');
   assert.ok(o.overflow.titleInk[1]<=o.overflow.titleInk[0]+1,'Identity text extends beyond the rendered line');
   if(width>=600)assert.equal(o.overflow.intersects,false);
   o.controls.push('название и статус помещаются');
   async function openPerson(){
    await field.fill('Альфа');await field.press('Enter');await al.waitFor();
    await al.press('Enter');
    await p.waitForURL(base+'/#/admin/user/'+alpha.id);
    await p.getByRole('heading',{name:alpha.name,exact:true}).waitFor();
   }
   await openPerson();
   const back=p.locator('main a[href="#/admin"]').first();await back.waitFor();
   const firstEntry=await p.evaluate(()=>JSON.stringify(history.state??{}));
   assert.ok(!firstEntry.includes('Альфа'));
   async function onReturn(){
    await p.waitForURL(base+'/#/admin/section/search');await al.waitFor();
    assert.equal(await field.inputValue(),'Альфа');
    await p.waitForFunction(()=>document.activeElement?.textContent?.includes('Учебный Альфа'));
    assert.equal(await p.evaluate(()=>[location.href,JSON.stringify(history.state??{}),JSON.stringify(sessionStorage)].some(x=>x.includes('Альфа'))),false);
   }
   await p.goBack();await onReturn();
   await openPerson();await back.press('Enter');await onReturn();
   await openPerson();dropNextAlpha=true;await p.goBack();
   await p.getByRole('status').filter({hasText:/Ранее открытая карточка больше не в этой выдаче/}).waitFor();
   assert.equal(await al.count(),0);assert.equal(await field.inputValue(),'Альфа');
   o.controls.push('оба возврата восстанавливают запрос и строку; пропавшая строка обозначена');
   await field.fill('А123ВС178');await field.press('Enter');
   await p.getByRole('link',{name:/Учебный владелец тягача/}).waitFor();
   assert.equal(await p.getByRole('link',{name:/Учебный посторонний владелец/}).count(),0);
   await field.fill('Б123ВХ178');await field.press('Enter');
   await p.getByText('Ничего не нашлось',{exact:true}).waitFor();
   o.controls.push('госномер не подмешивает телефон');

  }else{
   await p.goto(base+'/'+(role==='moderator'?'#/moderation/verify':'#/admin/section/verify'));
   const retry=p.getByRole('button',{name:'Повторить загрузку фото',exact:true});await retry.waitFor();
   const approve=p.getByRole('button',{name:'Принять',exact:true});assert.equal(await approve.isDisabled(),true);
   await retry.press('Enter');const image=p.getByRole('img',{name:'Учебный снимок'});await image.waitFor();
   await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(e=>e.textContent==='Принять'&&!e.disabled));
   o.controls.push('503 блокирует приём; повтор грузит учебное изображение, после него приём доступен');
   o.photoRetry={focus:await p.evaluate(focus),lastPhoto};await p.keyboard.press('Tab');o.photoRetry.next=await p.evaluate(focus);
   o.photoRetry.visibility=[];
   for(let i=0;i<2;i++){
    await p.waitForTimeout(100);
    o.photoRetry.visibility.push(await p.evaluate(()=>{
     const e=document.activeElement,r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);
     return {label:e.textContent.trim(),top:r.top,bottom:r.bottom,screen:innerHeight,target:hit?.closest('button,a')?.textContent?.trim().slice(0,40),visible:e.contains(hit)};
    }));
    if(i===0)await p.keyboard.press('Tab');
   }
   assert.ok(o.photoRetry.visibility.every(x=>x.visible),'Focused verification action stayed behind the menu');
   if(shots&&(width===320||width===568))await p.screenshot({path:resolve(shots,kind+'-'+width+'-focused-accept.png')});
   const yBefore=await approve.evaluate(e=>e.getBoundingClientRect().top);
   await approve.evaluate(e=>window.scrollBy(0,125));
   o.photoRetry.manualScroll=await approve.evaluate(e=>{
    const r=e.getBoundingClientRect();return {t:r.top,hit:e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
   });
   assert.ok(Number.isFinite(yBefore));
   await image.click();assert.equal(await image.evaluate(e=>e.style.maxHeight),'none');await image.click();assert.equal(await image.evaluate(e=>e.style.maxHeight),'180px');
   o.controls.push('тап открывает и сворачивает изображение');
   if(shots&&(width===320||width===1440))await p.screenshot({path:resolve(shots,kind+'-'+width+'.png')});
  }
 }catch(e){o.error=String(e);if(shots)await p.screenshot({path:resolve(shots,kind+'-'+width+'-failure.png')}).catch(()=>{});}
 finally{await c.close();}
 return o;
}
try{
  const result=[];
  // Run four viewport groups independently; limit Chromium concurrency in CI.
  for(const size of sizes){
    result.push(...await Promise.all(['search','admin-verify','moderator-verify'].map(kind=>run(size,kind))));
  }
  for(const x of result){
    assert.deepEqual(x.errors,[]);
    assert.deepEqual(x.writes,[]);
    assert.equal(x.error,undefined,JSON.stringify(x));
  }
  console.log('Admin search and verification mobile occlusion: '+result.length+' browser groups passed');
  if(shots)await fs.writeFile(resolve(shots,'results.json'),JSON.stringify(result,null,2));
}finally{await b.close();await fs.rm(root,{recursive:true,force:true});}
