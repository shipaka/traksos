import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const origin='http://offers-fixture.invalid', rev='962b951b67f800da842101ce48899983854a50d6';
const dirs=[process.env.QA_WEB_DIST??'web/dist','web/public'].map(x=>resolve(x));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
const roles=process.env.QA_ROLE?[process.env.QA_ROLE]:['master','tow'];
const order=(role,id,number,address)=>({id,number,status:'accepted',service:role==='tow'?'tow':'electric',you:'performer',actions:[],events:[],createdAt:'2026-12-14T03:12:00Z',address,vehicle:{brand:'Scania',model:'R',year:2022},performer:{name:'Учебный мастер'},client:{name:'Учебный клиент'}});

const entries=role=>[
 {order_id:'bid-1',brand:'Scania',number:9131,is_sos:true},
 {order_id:'bid-2',brand:'Volvo',number:9132,is_sos:false},
 {order_id:'bid-3',brand:'КамАЗ',number:9133,is_sos:true},
].map((x,i)=>({...x,service:role==='tow'?'tow':'electric',description:'Учебный отклик '+(i+1),address:'Учебный адрес',distance_km:8,limits:{usual:150000,floor:130000,ceil:195000}}));
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
try{for(const role of roles)for(const [w,h,surface,motion] of [[1440,900,'pc','no-preference'],[980,780,'desktop-touch','reduce'],[390,844,'mobile','reduce'],[320,568,'mobile','no-preference'],[568,320,'mobile','reduce']]){
 const ctx=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:motion,...(surface==='pc'?{}:{isMobile:true,hasTouch:true,userAgent:surface==='mobile'?devices['Pixel 7'].userAgent:undefined})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 const first=order(role,'first-fixture',5151,'Учебный адрес первой заявки'),second=order(role,'second-fixture',5152,'Учебный адрес второй заявки');
 let jobs=[first,second];const writes=[],errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 p.on('console',e=>{if(e.text().includes('Section failed to render'))errors.push(e.text());});
 try{
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.token','qa-work-only');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({json,status});
   if(u.origin!==origin)return r.abort();
   if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return j({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(a);return r.abort();}
   if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:revision});
   const profile={kind:role,line_status:'online',verification:'approved',extras:{}};
   if(a==='/api/me')return j({id:'fixture-master',name:'Учебный мастер',roles:[role],performer:profile});
   if(a==='/api/performer/profile')return j(profile);
   if(a==='/api/orders')return j(jobs);
   if(a==='/api/orders/'+first.id)return j(first);
   if(a==='/api/orders/'+second.id)return j(second);
   if(a==='/api/performer/auctions')return j(entries(role));
   if(a==='/api/performer/balance')return j({to_pay:0,cash_debt:0});
   if(a.startsWith('/api/'))return j([]);
   for(const root of dirs){
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))continue;
    try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
   }
   return r.fulfill({status:404,body:''});
  });
  await p.goto(origin+'/#/work');
  const start=p.locator('main');
  let link;
  if(surface==='mobile'){
   const search=start.getByRole('searchbox',{name:/Поиск по своим заявкам/});
   await search.fill('№ 5152');
   link=start.getByRole('link',{name:/5152.*Открыть/i});
  }else{
   await start.getByRole('button',{name:/5152/}).click();
   link=start.getByRole('link',{name:/Открыть текущую заявку №5152/});
  }
  await link.waitFor();await link.press('Enter');
  await p.waitForURL(/#\/order\/second-fixture/);
  const close=p.getByRole('button',{name:'Закрыть заявку и вернуться к рабочему списку'});
  if(surface==='mobile'){
   await p.getByRole('heading',{level:1,name:/№5152 ·/}).waitFor();
   await p.evaluate(()=>history.back());
  }else{
   await close.waitFor();await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Закрыть заявку и вернуться к рабочему списку');
   if(process.env.QA_SHOTS&&w===1440)await p.screenshot({path:'shots/'+role+'-'+w+'-open.jpg',type:'jpeg',quality:45});
   await p.keyboard.press('Escape');
  }
  await p.waitForURL(/#\/work$/);
  let context;
  if(surface==='mobile'){
    const search=start.getByRole('searchbox',{name:/Поиск по своим заявкам/});
    await search.waitFor();
    await start.getByRole('region',{name:'Активная заявка'}).waitFor();
    context={query:await search.inputValue(),resultVisible:await link.isVisible()};
  }else{
    const active=start.getByRole('link',{name:/Открыть текущую заявку/});
    await active.waitFor();
    context={chosen:await active.textContent(),href:await active.getAttribute('href')};
  }
  if(surface==='mobile')assert.deepEqual(context,{query:'№ 5152',resultVisible:true});
  else assert.equal(context.href,'#/order/second-fixture');
  await p.waitForFunction(()=>document.activeElement?.getAttribute('href')==='#/order/second-fixture');

  if(process.env.QA_SHOTS&&(w===1440||w===390))await p.screenshot({path:'shots/'+role+'-'+w+'-return.jpg',type:'jpeg',quality:45});
  // Fresh response no longer includes the selected assignment.
  await link.press('Enter');await p.waitForURL(/#\/order\/second-fixture/);
  if(surface==='mobile')await p.getByRole('heading',{level:1,name:/№5152 ·/}).waitFor();
  else await close.waitFor();
  jobs=[first];
  if(surface==='mobile')await p.evaluate(()=>history.back());
  else await close.click();
  await p.waitForURL(/#\/work$/);
  if(surface==='mobile'){
    const search=start.getByRole('searchbox',{name:/Поиск по своим заявкам/});
    await start.getByText('Ничего не найдено. Проверьте номер или переключите фильтр.',{exact:true}).waitFor();
    assert.equal(await search.inputValue(),'№ 5152');
    assert.equal(await link.count(),0);
    assert.equal(await search.evaluate(e=>document.activeElement===e),true);
  }else{
    await start.getByText('Прежней заявки больше нет в текущем списке. Выберите другую явно.',{exact:true}).waitFor();
    assert.equal(await start.getByRole('link',{name:/Открыть текущую заявку/}).count(),0);
    await start.getByRole('button',{name:/5151/}).click();
    assert.equal(await start.getByRole('link',{name:/Открыть текущую заявку №5151/}).getAttribute('href'),'#/order/first-fixture');
  }
  // An auth session change invalidates the snapshot; direct navigation is not a return.
  jobs=[first,second];
  await p.reload();
  if(surface==='mobile'){
    await start.getByRole('searchbox',{name:/Поиск по своим заявкам/}).fill('№ 5152');
  }else await start.getByRole('button',{name:/5152/}).click();
  await link.press('Enter');await p.waitForURL(/#\/order\/second-fixture/);
  if(surface==="mobile")await p.getByText("Учебный адрес второй заявки",{exact:false}).first().waitFor();
  else await close.waitFor();
  await p.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
  await p.evaluate(()=>history.back());await p.waitForURL(/#\/work$/);
  if(surface==='mobile'){ const field=start.getByRole('searchbox',{name:/Поиск по своим заявкам/}); await field.waitFor(); await p.waitForFunction(()=>document.querySelector('.work-mobile-search input')?.value===''); assert.equal(await field.inputValue(),''); }
  else await start.getByRole('link',{name:/Открыть текущую заявку №5151/}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS',role,w,h,surface,'same order and focus / removed assignment / session fence');
 }catch(e){console.log('FAILSTATE',w,errors,await p.locator('main').first().innerText().then(x=>x.slice(0,3200)).catch(()=>''));throw e;}finally{await ctx.close();}
}}finally{await b.close();}
