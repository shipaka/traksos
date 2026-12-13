import {resolve,extname} from 'node:path';
const base='http://garage-recovery-test.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
async function common(r){
 const a=new URL(r.request().url()).pathname;
 if(a.startsWith('/api/'))return r.fulfill({json:a==='/api/health'?{ok:true,sandbox:true,buildRevision:revision}:{}});
 const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
 try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
}
import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id='afb30000-0000-4000-8000-000000000001', other='afb30000-0000-4000-8000-000000000002', missing='afb30000-0000-4000-8000-000000000009';
const cars=[{id,brand:'Scania',model:'R450',year:2021,plate:'А001АА178'},{id:other,brand:'MAN',model:'TGX',year:2022,plate:'А002АА178'}];
const out=process.env.QA_LOG;
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])for(const role of ['owner','driver']){
 const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);
 let allowed=[cars[0]],vfail=0,reads=0,hold=null;const writes=[],errors=[],hist=[];
 p.on('pageerror',e=>errors.push(e.message));
 await c.addInitScript(origin=>{if(location.origin!==origin)return;localStorage.setItem('traksos.token','qa-garage');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');},base);
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  const ok=json=>r.fulfill({json});
  if(a==='/api/me')return ok({id:'qa-'+role,roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-owner':null,name:'Учебный '+role});
  if(a==='/api/vehicles'){reads++;if(hold)await hold;return vfail-->0?r.fulfill({status:503,json:{error:'Временная учебная ошибка'}}):ok(allowed);}
  if(a.startsWith('/api/vehicles/')&&a.endsWith('/history')){
    hist.push(a);return ok({page:1,nextPage:null,items:[],summary:{total:0,spent:0},diagnostics:[]});
  }
  if(a==='/api/vehicle-service-requests')return ok([]);
  if(a==='/api/me/mini-trailers'||a==='/api/vehicle-services')return ok({items:[],total:0});
  if(a.startsWith('/api/offers/current/'))return ok(null);
  return common(r,'client');
 });
 const main=p.locator('main.client-garage-page');
 const car=main.locator('#garage-vehicle-'+id), title=main.getByRole('heading',{name:'Мой гараж',exact:true});
 const field=main.getByRole('searchbox',{name:'Найти машину'});
 const visible=async l=>p.waitForFunction(e=>{
  const r=e.getBoundingClientRect();return e===document.activeElement&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 },await l.elementHandle());
 try{
  await p.goto(base+'/#/garage/'+missing);
  const notice=main.getByText('Машина по этой ссылке недоступна',{exact:true});
  await notice.waitFor();await car.waitFor();
  assert.equal(await car.locator('button[aria-expanded]').getAttribute('aria-expanded'),'false');
  assert.equal(hist.length,0,'no loading of another truck history under the unavailable URL');
  if(out&&((w===320&&role==='driver')||(w===1440&&role==='owner')))await p.screenshot({path:out+'/missing-'+w+'.jpg',type:'jpeg',quality:28});
  await main.getByRole('link',{name:'К списку машин'}).press('Enter');
  await p.waitForURL(u=>u.hash==='#/garage');
  await notice.waitFor({state:'hidden'});
  await p.goto(base+'/#/garage/'+id);
  await main.getByRole('button',{name:/История · обращений 0/}).and(main.locator('[aria-expanded=true]')).waitFor();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  assert.equal(await main.getByRole('button',{name:'Мой парк',exact:false}).count(),role==='owner'?1:0);
  console.log('PASS exact vehicle, missing direct link, exit and role controls',role,w,h);
  await p.goto('about:blank');
  // A fresh document cannot share a queued read from the previous route.
  allowed=cars;vfail=2;await p.goto(base+'/#/garage');
  const retry=main.getByRole('button',{name:'Повторить загрузку транспорта',exact:true});
  const during=main.getByRole('button',{name:'Транспорт загружается…',exact:true});
  await retry.waitFor();
  for(let i=0;i<2;i++){
   let release;
   hold=new Promise(r=>release=r);
   const count=reads;
   const sent=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/vehicles');
   await retry.press('Enter');await sent;await during.waitFor();
   assert.equal(await during.getAttribute('aria-disabled'),'true');await visible(during);
   await during.press('Enter');
   assert.equal(reads,count+1,'do not repeat a read already in flight');
   hold=null;release();
   if(i===0){await retry.waitFor();await visible(retry);}
  }
  await field.waitFor();await visible(field);
  console.log('PASS retry keeps initiator and restores visible search',role,w,h);
  await field.fill('неизвестная марка');await main.getByText('Показано машин: 0 из 2').waitFor();
  const clear=main.getByRole('button',{name:'Сбросить поиск',exact:true});await clear.press('Enter');
  await main.getByText('Показано машин: 2 из 2').waitFor();await clear.waitFor({state:'hidden'});
  await visible(field);assert.equal(await field.inputValue(),'');
  await field.fill('tgx');await main.getByText('Показано машин: 1 из 2').waitFor();
  assert.equal(await car.count(),0);assert.equal(await main.locator('#garage-vehicle-'+other).count(),1);
  console.log('PASS keyboard reset, visible focus, correct search counts',role,w,h);
  if(role==='owner'&&w===390){
    await p.goto('about:blank');vfail=1;await p.goto(base+'/#/garage');await retry.waitFor();
    let release;hold=new Promise(r=>release=r);
    await retry.press('Enter');await during.waitFor();
    const another=main.getByRole('button',{name:'Мой парк',exact:false});
    await another.focus();
    hold=null;release();
    await field.waitFor();
    assert.ok(await another.evaluate(e=>document.activeElement===e),'a newer focus must not be stolen');
    console.log('PASS explicit focus move while garage retries');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 }catch(e){console.error('GROUP_FAIL',role,w,h,e.message,(await main.innerText().catch(()=>'' )).slice(-600));process.exitCode=1;}
 finally{await c.close();}
}}finally{await b.close();}
