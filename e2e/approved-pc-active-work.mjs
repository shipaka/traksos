import { watchPageErrors } from './visual-page-errors.mjs';
/**
 * REAL Playwright/Chromium rendering with SYNTHETIC local API data.
 * Never a screenshot of production requests, not proof of real dispatch.
 * Covers active job UI, offers mode, server-controlled step and client/owner
 * selected-order card without a real payment or external SMS.
 */
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
const BASE=process.env.BASE_URL||'http://127.0.0.1:8080';
if(!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))throw Error('Local CI ONLY');
const output='e2e/shots/pc-active-synthetic';
await mkdir(output,{recursive:true});
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};

/** Real CSS contract on actual authenticated PC role screens.
 * Photograph fills the WHOLE banner; the same truck is on the right,
 * with legible DOM text at left and no second boxed-in image. */
async function assertFullBleedCabinetBanner(page,role) {
 const banner=page.locator('.approved-pc-heading');
 await banner.waitFor({state:'visible'});
 const state=await banner.evaluate(el=>{
  const art=getComputedStyle(el,'::after');
  const box=el.getBoundingClientRect();
  const copy=el.querySelector(':scope > div')?.getBoundingClientRect();
  const image=el.querySelector(':scope > img');
  const feature=el.querySelector(':scope > .traksos-feature-art');
  return {
   role:el.getAttribute('data-role-art'),
   image:art.backgroundImage,mask:art.maskImage,position:art.backgroundPosition,
   background:getComputedStyle(el).backgroundImage,
   imageDisplay:image?getComputedStyle(image).display:'none',
   featureDisplay:feature?getComputedStyle(feature).display:'none',
   copyWidth:copy?.width??0,copyLeft:copy?.left??0,
   cardWidth:box.width,cardLeft:box.left,
   text:el.querySelector('h1')?.textContent||''
  };
 });
 assert(state.role===role && state.image.includes('traksos-role-banners-approved-atlas-20261122.webp'),
  role+': role-specific atlas not applied to the banner '+JSON.stringify(state));
 assert(state.mask.includes('linear-gradient')&&state.imageDisplay==='none'&&state.featureDisplay==='none',
  role+': duplicated rectangular truck or image cutout returned '+JSON.stringify(state));
 assert(state.copyWidth>90&&state.copyWidth<state.cardWidth*.7&&state.copyLeft>=state.cardLeft,
  role+': readable left-hand headline missing '+JSON.stringify(state));
 assert(state.text.length>3,role+': missing real role heading');
}

const post=async(path,data,token)=>{const r=await fetch(BASE+path,{
 method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(data)
});const d=await r.json().catch(()=>null);if(!r.ok)throw Error(path+' '+r.status+' '+JSON.stringify(d));return d};
const get=async(path,token)=>{const r=await fetch(BASE+path,{headers:{authorization:'Bearer '+token}});if(!r.ok)throw Error(path+' '+r.status);return r.json()};
const put=async(path,data,token)=>{const r=await fetch(BASE+path,{
 method:'PUT',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(data)
});const d=await r.json().catch(()=>null);if(!r.ok)throw Error(path+' '+r.status+' '+JSON.stringify(d));return d};
async function account({phone,type,mode,kind}){
 const authCode=await post('/api/auth/code',{phone});
 assert(/^\d{4,6}$/.test(authCode?.devCode||''),'Local dev code missing');
 const auth=await post('/api/auth/verify',{phone,code:authCode.devCode,
   accountType:type,password:'Synthetic-Visual-2026!'});
 assert(!!auth.token,'Missing LOCAL test token');
 if(kind){
   const profile=await get('/api/performer/profile',auth.token);
   if(!profile)await put('/api/performer/profile',{
     kind,name:'Синтетический мастер TrakSOS',specialties:['electric','diag'],brands:{},tier:'eco'
   },auth.token);
 }
 return {token:auth.token,mode};
}
const browser=await chromium.launch();
const report=[];
const id='synthetic-approved-pc-case-20261120';
const truck={id:'synthetic-vehicle',brand:'Scania',model:'R520',year:2016,plate:'ТЕСТ 000'};
const order={id,number:'LOCAL-0001',service:'electric',status:'accepted',you:'performer',
 address:'Тестовая стоянка — только CI',description:'Синтетический пример неисправности',
 vehicle:truck,client:{name:'Тестовый клиент CI'},lat:null,lng:null};
const json=(data)=>({status:200,contentType:'application/json',body:JSON.stringify(data)});
async function open(page,token,mode,hash){
 await page.addInitScript(({token,mode})=>{
   localStorage.setItem('traksos.token',token);
   localStorage.setItem('traksos.mode',mode);
 },{token,mode});
 await page.goto(BASE+'/'+hash,{waitUntil:'domcontentloaded'});
 await page.locator('.approved-pc').waitFor({timeout:18000});
 await page.evaluate(()=>document.fonts.ready);
 await page.waitForTimeout(350);
 const dims=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
 assert(dims.scroll<=dims.width+3,'Horizontal overflow '+JSON.stringify(dims));
}
try{
 const master=await account({phone:'+79990000471',type:'master',mode:'performer',kind:'master'});
 const ctx=await browser.newContext({viewport:{width:1647,height:927},locale:'ru-RU',serviceWorkers:'block'});
 const page=await ctx.newPage();
 const assertMasterClean=watchPageErrors(page);
 let stepStatus='accepted';
 await page.route(url=>url.pathname==='/api/me',async route=>{
   if(route.request().method()!=='GET')return route.continue();
   const response=await route.fetch();
   const account=await response.json();
   await route.fulfill({response,json:{...account,rating:4.82,rating_count:12}});
 });
 await page.route(url=>url.pathname==='/api/orders'&&url.searchParams.get('as')==='performer',
   route=>route.fulfill(json([order])));
 await page.route(url=>url.pathname==='/api/orders/'+id,
   route=>route.fulfill(json({...order,status:stepStatus})));
 await page.route(url=>url.pathname==='/api/orders/'+id+'/photos',
   route=>route.fulfill(json([])));
 await page.route(url=>url.pathname==='/api/orders/'+id+'/step',
   async route=>{
     if(route.request().method()!=='POST')return route.continue();
     const {action}=route.request().postDataJSON();
     const changes={depart:'en_route',arrive:'arrived',start_work:'working'};
     assert((action==='depart'&&stepStatus==='accepted')||
       (action==='arrive'&&stepStatus==='en_route')||
       (action==='start_work'&&stepStatus==='arrived'),'Out-of-order server action: '+action);
     stepStatus=changes[action];
     await route.fulfill(json({...order,status:stepStatus}));
   });
 await page.route(url=>url.pathname==='/api/performer/auctions',
   route=>route.fulfill(json([{order_id:'synthetic-auction',number:'LOCAL-0002',service:'electric',
     description:'Тестовое предложение (не назначено)',address:'Только CI',
     limits:{usual:100000,floor:75000,ceil:125000},my_price:null}])));
 await open(page,master.token,master.mode,'#/work');
 await assertFullBleedCabinetBanner(page,'master');
 const ownRating=page.getByRole('link',{name:'Мой рейтинг: ★ 4,8 · 12 оценок'});
 await ownRating.waitFor({state:'visible'});
 assert(await ownRating.getAttribute('href')==='#/work/me/level','Own rating level link missing');
 assert(await page.locator('.approved-pc-performer-case').count()===1,'Active job not opened');
 assert(await page.getByRole('button',{name:'Выехал'}).count()===1,'Correct first status action missing');
 assert(await page.locator('.approved-pc-techbook').count()===1,'TechBase book not on vehicle photo');
 await page.screenshot({path:output+'/master-active-1647.png',fullPage:false,animations:'disabled'});
 await assertMasterClean('master active order');
 await page.getByRole('button',{name:'Выехал'}).click();
 await page.getByRole('button',{name:'Подтвердить прибытие'}).waitFor();
 assert(stepStatus==='en_route','Server-controlled status was not changed');
 await page.screenshot({path:output+'/master-en-route-1647.png',fullPage:false,animations:'disabled'});
 await assertMasterClean('master en route');
 // Internal case tabs must not create duplicate order selectors.
 await page.getByRole('tab',{name:'Клиент и ТС'}).click();
 assert(await page.getByText('Тестовый клиент CI').count()>0,'Client details tab broken');
 await page.getByRole('tab',{name:'История'}).click();
 await page.getByRole('tab',{name:'Работа',exact:true}).click();
 await page.getByRole('tab',{name:/Новые предложения/}).click();
 assert(await page.getByText('Тестовое предложение (не назначено)').count()>0,'New proposals mode not rendered');
 await page.screenshot({path:output+'/master-new-proposals-1647.png',fullPage:false,animations:'disabled'});
 await page.getByRole('tab',{name:/Текущая работа/}).click();
 assert(await page.locator('.approved-pc-performer-case').count()===1,'Work mode not restored');
 await assertMasterClean('master order tabs and proposals');
 report.push({role:'master',status:'PASS',scenarios:['selected work','status sequence','TechBase','case tabs','offers mode'],
   screenshots:['master-active-1647.png','master-en-route-1647.png','master-new-proposals-1647.png']});
 // Separate synthetic availability response: confirmed state only, timed break and on-job guard.
 let line='offline', deadline=null, failLine=false, writes=0, vacation=false, failVacation=false, vacationWrites=0;
 await page.route(url=>url.pathname==='/api/me',async route=>{
   if(route.request().method()!=='GET')return route.continue();
   const response=await route.fetch();
   const account=await response.json();
   await route.fulfill({response,json:{...account,rating:4.82,rating_count:12,performer:{...account.performer,line_status:line,busy_until:deadline,paused:false,extras:{...account.performer.extras,vacation}}}});
 });
 await page.route(url=>url.pathname==='/api/performer/line',async route=>{
   const body=route.request().postDataJSON();writes++;
   if(failLine)return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({code:'on_job',message:'Статус не изменён'})});
   if(body.lineStatus==='busy'){
     const duration=Date.parse(body.busyUntil)-Date.now();
     assert(duration>14*60000&&duration<=16*60000,'Timed break deadline incorrect');
   }
   line=body.lineStatus;deadline=body.busyUntil??null;
   await route.fulfill(json({line_status:line,busy_until:deadline}));
 });
 await page.route(url=>url.pathname==='/api/performer/extras',async route=>{
   const body=route.request().postDataJSON();vacationWrites++;
   assert(route.request().method()==='PUT'&&typeof body.vacation==='boolean','Incorrect vacation request');
   if(failVacation)return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'vacation_denied',message:'Отпуск не изменён'})});
   vacation=body.vacation;await route.fulfill(json({line_status:line,extras:{vacation}}));
 });
 await page.reload({waitUntil:'domcontentloaded'});
 const availability=page.getByLabel('Доступность исполнителя',{exact:true});
 const offline=availability.getByRole('button',{name:/Статус · Не на линии/});
 await offline.waitFor();
 await offline.click();
 await availability.getByRole('button',{name:'На линии',exact:true}).click();
 const online=availability.getByRole('button',{name:/Статус · На линии/});
 await online.waitFor();
 await online.click();
 await availability.getByRole('button',{name:'Перерыв · выбрать время'}).click();
 await availability.getByRole('button',{name:'15 мин',exact:true}).click();
 const paused=availability.getByRole('button',{name:/Статус · Перерыв/});
 await paused.waitFor();
 await availability.getByText(/Перерыв до/).waitFor();
 await paused.click();
 failLine=true;
 await availability.getByRole('button',{name:'Не на линии',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('[aria-label="Доступность исполнителя"] button')?.disabled);
 assert(await paused.isVisible(),'Rejected mutation changed displayed status');
 assert(writes===3,'Unexpected number of status writes');
 // The rejected status write leaves the menu open; vacation is independent.
 failLine=false;
 await availability.getByRole('button',{name:'В отпуск',exact:true}).click();
 const vacationStatus=availability.getByRole('button',{name:/Статус · В отпуске/});
 await vacationStatus.waitFor();
 await availability.getByText('Статус смены: Перерыв',{exact:true}).waitFor();
 assert(line==='busy'&&deadline!==null&&writes===3,'Vacation overwrote timed break');
 await vacationStatus.click();
 failVacation=true;
 await availability.getByRole('button',{name:'Выйти из отпуска',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('[aria-label="Доступность исполнителя"] button')?.disabled);
 assert(await vacationStatus.isVisible(),'Rejected vacation change shown as success');
 failVacation=false;
 await availability.getByRole('button',{name:'Выйти из отпуска',exact:true}).click();
 await paused.waitFor();
 assert(vacationWrites===3&&!vacation&&line==='busy','Vacation return did not preserve line state');
 line='on_job';
 await page.reload({waitUntil:'domcontentloaded'});
 const locked=page.getByRole('button',{name:/Статус · На выезде/});
 await locked.waitFor();
 assert(await locked.isDisabled(),'On-job availability action not locked');
 await assertMasterClean('master availability');
 // Mobile browser uses the same control, without the old duplicate toggle.
 await page.setViewportSize({width:390,height:844});
 line='offline';failLine=false;
 await page.reload({waitUntil:'domcontentloaded'});
 const mobileAvailability=page.locator('.work-mobile-header .performer-mobile-availability');
 const mobileTrigger=mobileAvailability.getByRole('button',{name:/Статус · Не на линии/});
 await mobileTrigger.waitFor();
 assert(await page.locator('.performer-mobile-availability').count()===1,'Duplicate mobile availability menu');
 assert(await page.getByRole('switch',{name:'Принимать новые заявки'}).count()===0,'Legacy toggle still visible');
 await mobileTrigger.click();
 await mobileAvailability.getByRole('button',{name:'На линии',exact:true}).click();
 await mobileAvailability.getByRole('button',{name:/Статус · На линии/}).waitFor();
 await mobileAvailability.getByRole('button',{name:/Статус · На линии/}).click();
 await mobileAvailability.getByRole('button',{name:'В отпуск',exact:true}).click();
 const mobileVacation=mobileAvailability.getByRole('button',{name:/Статус · В отпуске/});
 await mobileVacation.waitFor();
 await mobileVacation.click();
 await mobileAvailability.getByRole('button',{name:'Выйти из отпуска',exact:true}).click();
 await mobileAvailability.getByRole('button',{name:/Статус · На линии/}).waitFor();
 assert(vacationWrites===5&&!vacation&&line==='online','Mobile vacation return incorrect');
 await assertMasterClean('master mobile availability');
 await ctx.close();

 const owner=await account({phone:'+79990000472',type:'owner',mode:'client'});
 const oc=await browser.newContext({viewport:{width:1647,height:927},locale:'ru-RU',serviceWorkers:'block'});
 const op=await oc.newPage();
 const assertOwnerClean=watchPageErrors(op);
 await op.route(url=>url.pathname==='/api/orders',
   route=>route.fulfill(json([{...order,you:'client',performer_name:'Синтетический мастер',status:'en_route'}])));
 await op.route(url=>url.pathname==='/api/orders/'+id,
   route=>route.fulfill(json({...order,you:'client',status:'en_route',
     performer:{id:'synthetic-master',name:'Синтетический мастер',rating:4.9,rating_count:12,
       car:{brand:'Renault',model:'Master'}}})));
 await op.route(url=>url.pathname==='/api/fleet',route=>route.fulfill(json({cars:[
   {...truck,id:'synthetic-vehicle',driver:{name:'Тестовый водитель CI'}}
 ],pending:[]})));
 await open(op,owner.token,owner.mode,'#/');
 assert(await op.locator('.approved-pc-client').count()===1,'Owner PC home missing');
 await assertFullBleedCabinetBanner(op,'owner');
 // Approved PC 617/role desktop should start with the actual work area,
 // not automatically render a training ribbon or a second first-visit card.
 assert(await op.locator('.tr-training-invite').count()===0,
   'Unapproved automatic training banner pushes the actual PC workplace down');
 assert(await op.locator('.desktop-content section[aria-label="Знакомство с TrakSOS"]').count()===0,
   'Duplicate desktop introduction card must be available from Help, not shown by default');
 // Both courses and the manual guided tour remain reachable inside the top-right menu.
 await op.locator('.account-menu > summary').click();
 assert(await op.locator('.account-menu nav a[href="#/learn"]').count()===1,
   'Platform introduction is missing from the help menu');
 assert(await op.locator('.account-menu nav a[href="#/training"]').count()===1,
   'Step-by-step training is missing from the help menu');
 assert(await op.locator('.account-menu nav .account-menu-tour').count()===1,
   'Manual button tour is missing from the help menu');
 await op.locator('.account-menu > summary').click();
 assert(await op.getByText('Синтетический мастер').count()>0,'Selected performer missing');
 assert(await op.getByText('Текущее местоположение исполнителя не подтверждено.').count()===1,
  'Stale or missing GPS incorrectly displayed as live');
 await op.screenshot({path:output+'/owner-active-1647.png',fullPage:false,animations:'disabled'});
 await assertOwnerClean('owner active order');
 // Shared inner-screen banners must NOT overlay the old separate photo tile
 // on top of the approved full-card photograph, as caught in real screenshots.
 await op.goto(BASE+'/#/garage',{waitUntil:'domcontentloaded'});
 const innerHero=op.locator('.desktop-content > .tr-inner-hero');
 await innerHero.waitFor({state:'visible'});
 const visual=await innerHero.evaluate(el=>({
   background:getComputedStyle(el).backgroundImage,
   separateArt:el.querySelector('.tr-inner-hero-art')
     ?getComputedStyle(el.querySelector('.tr-inner-hero-art')).display:'none',
   copyWidth:el.querySelector('.tr-inner-hero-copy')?.getBoundingClientRect().width||0,
   cardWidth:el.getBoundingClientRect().width
 }));
 assert(visual.background.includes('owner20-photo-background-approved-retouched.webp') &&
   visual.separateArt==='none' &&
   visual.copyWidth>90 && visual.copyWidth<visual.cardWidth*.72,
   'Inner cabinet hero still has a rectangular pasted image, missing photo or clipped left copy: '+JSON.stringify(visual));
 await op.screenshot({path:output+'/owner-garage-full-bleed-1647.png',fullPage:false,animations:'disabled'});
 await assertOwnerClean('owner garage');
 report.push({role:'owner',status:'PASS',scenarios:['selected order','performer details','safe GPS absence'],
   screenshots:['owner-active-1647.png']});
 await oc.close();

 // The real mobile browser uses the approved 618-style workspace. Its first
 // viewport must not be consumed by an unsolicited multi-line tutorial.
 const mobileContext=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU',serviceWorkers:'block'});
 const mobilePage=await mobileContext.newPage();
 const assertMobileClean=watchPageErrors(mobilePage);
 await mobilePage.addInitScript(({token,mode})=>{
   localStorage.setItem('traksos.token',token);
   localStorage.setItem('traksos.mode',mode);
 },owner);
 await mobilePage.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
 await mobilePage.locator('.and19-workspace.and19-client').waitFor({timeout:18000});
 assert(await mobilePage.locator('.tr-training-invite').count()===0,
   'Mobile browser 390px is obstructed by the old first-visit training ribbon');
 assert(await mobilePage.locator('section[aria-label="Знакомство с TrakSOS"]').count()===0,
   'Mobile browser shows a second unsolicited introduction');
 await mobilePage.screenshot({path:output+'/owner-mobile-no-training-banner-390.png',
   fullPage:false,animations:'disabled'});
 await assertMobileClean('owner mobile workdesk');
 report.push({role:'owner mobile browser',status:'PASS',
   scenarios:['approved 618 workspace starts without training banners'],
   screenshots:['owner-mobile-no-training-banner-390.png']});
 await mobileContext.close();

 // API failures must not masquerade as a genuinely empty approved desktop.
 // Retry must recover to the truthful server-confirmed empty state.
 const ec=await browser.newContext({viewport:{width:1440,height:900},locale:'ru-RU',serviceWorkers:'block'});
 const ep=await ec.newPage();
 const assertRetryClean=watchPageErrors(ep);
 let ordersUnavailable=true, ownerOrderReads=0;
 const unavailable={status:503,contentType:'application/json',body:JSON.stringify({error:'ci_outage',message:'Проверка недоступности API'})};
 await ep.route(url=>url.pathname==='/api/orders',
   route=>{ownerOrderReads++;return route.fulfill(ordersUnavailable?unavailable:json([]));});
 await ep.route(url=>url.pathname==='/api/fleet',route=>route.fulfill(unavailable));
 await open(ep,owner.token,owner.mode,'#/');
 const ownerError=ep.getByRole('status').filter({hasText:'Не удалось обновить заявки.'});
 await ownerError.waitFor();
 const ownerRetry=ownerError.getByRole('button',{name:'Повторить загрузку заявок',exact:true});
 assert(await ownerRetry.count()===1,'Expected one owner orders retry');
 const failedOwnerText=await ep.locator('main.approved-pc-client').innerText();
 assert(!failedOwnerText.includes('Активных заявок сейчас нет.'),
   'Client desktop falsely claims no orders while API is unavailable');
 assert(!failedOwnerText.includes('Машины ещё не добавлены в автопарк.'),
   'Fleet desktop falsely claims there are no vehicles while API failed');
 await assertRetryClean('owner API unavailable');
 ordersUnavailable=false;
 const ownerBefore=ownerOrderReads;
 await ownerRetry.press('Enter');
 await ep.locator('.approved-pc-center').getByText(/Активных заявок сейчас нет/).waitFor();
 assert(ownerOrderReads>ownerBefore,'Retry must reread the actual owner order list');
 assert(await ownerError.count()===0,'Successful response must remove the stale-error notice');
 await assertRetryClean('owner API retry');
 report.push({role:'owner API error/retry',status:'PASS',
   scenarios:['no false empty orders','no false empty fleet','retry on genuine empty response']});
 await ec.close();

 const mc=await browser.newContext({viewport:{width:1440,height:900},locale:'ru-RU',serviceWorkers:'block'});
 const mp=await mc.newPage();
 const assertFailureClean=watchPageErrors(mp);
 let assignedUnavailable=true, assignedReads=0;
 await mp.route(url=>url.pathname==='/api/orders'&&url.searchParams.get('as')==='performer',
   route=>{assignedReads++;return route.fulfill(assignedUnavailable?unavailable:json([]));});
 await open(mp,master.token,master.mode,'#/work');
 const assignedError=mp.getByRole('region',{name:'Состояние моих заявок'});
 await assignedError.getByRole('status').filter({hasText:/Не удалось подтвердить список моих заявок/}).waitFor();
 const retryAssigned=assignedError.getByRole('button',{name:'Повторить загрузку моих заявок',exact:true});
 assert(await retryAssigned.count()===1,'Master dashboard needs one read retry in the assigned-work error');
 assert(await mp.locator('.approved-pc-shift-empty [data-orders="0"]').count()===0,
   'Master dashboard must not display an empty shift until the server confirms zero orders');
 assert(await mp.locator('.desk-priority-action,.approved-pc-next-step').count()===0,
   'Unconfirmed assigned-work data must not present an action');
 await assertFailureClean('master API unavailable');
 assignedUnavailable=false;
 const assignedBefore=assignedReads;
 await retryAssigned.press('Enter');
 await mp.locator('.approved-pc-shift-empty [data-orders="0"]').waitFor();
 assert(assignedReads>assignedBefore,'Retry must perform a new assigned-work read');
 assert(await assignedError.count()===0,'Confirmed empty state must remove its read error');
 await assertFailureClean('master API retry');
 report.push({role:'master API error',status:'PASS',scenarios:['no synthetic empty shift on server failure',
   'unconfirmed data has no next action','one read retry restores confirmed empty work']});
 await mc.close();
}finally{await browser.close()}
await writeFile(output+'/report.json',JSON.stringify({
 source:'Actual Chromium rendering of real React components; LOCAL SYNTHETIC API FIXTURES',
 synthetic:true,production:false,generated_at:new Date().toISOString(),results:report
},null,2));
console.log('Approved PC active work: '+JSON.stringify(report));
