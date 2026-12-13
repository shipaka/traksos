import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';

const base='http://owner-location-qa.invalid',root=resolve('web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const cars=[{id:id(7011),kind:'truck',brand:'DAF',model:'XF105',year:2015},{id:id(7012),kind:'truck',brand:'Volvo',model:'FH',year:2018}];
for(let i=3;i<=7;i++)cars.push({id:id(7010+i),kind:'truck',brand:'DAF',model:'XF105',year:2015});
const orders=[
 {id:id(701),number:840701,service:'electric',status:'working',address:'Учебный адрес A',description:'Учебная заявка A',vehicle:cars[0]},
 {id:id(702),number:840702,service:'tow',status:'accepted',address:'Учебный адрес B',description:'Учебная заявка B',vehicle:cars[1]},
];
const views=[[900,700],[1440,900],[1536,864],[320,568],[390,844],[568,320]];
const screenshots=process.env.QA_SHOTS;
if(screenshots)await fs.mkdir(screenshots,{recursive:true});
async function open(width,height,role='owner',fault=null){
 const wide=width>=900,ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(wide?{}:{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],serviceReads=[],fleetReads=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{
  localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-owner-location');
  window.qaGpsCalls=0;
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_yes,no){window.qaGpsCalls++;queueMicrotask(()=>no({code:1,message:'Permission denied (fixture)'}));}}});
 });
 await ctx.routeWebSocket('**/ws?*',()=>{});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:id(role==='owner'?1:2),name:'Учебный пользователь',roles:role==='owner'?['client']:['driver'],owner_id:role==='owner'?null:id(1)});
  if(a==='/api/orders')return ok(fault==='active'?orders:[]);
  if(a.startsWith('/api/orders/'))return ok(orders.find(o=>o.id===a.split('/').at(-1))??{});
  if(a==='/api/fleet'){
   fleetReads.push(a);
   return fault==='fleet-retry'&&fleetReads.length===1?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}}):ok({cars,pending:[]});
  }
  if(a==='/api/vehicles')return ok(cars);
  if(a==='/api/services'){serviceReads.push(u.searchParams.toString());return ok([]);}
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 return {page,ctx,writes,errors,serviceReads,fleetReads,wide,shot:label=>screenshots&&[390,1440].includes(width)?page.screenshot({path:screenshots+'/'+width+'-'+label+'.png',fullPage:true,animations:'disabled'}):Promise.resolve()};
}
const active=el=>el===document.activeElement;

try{for(const [w,h] of [[900,700],[1440,900],[1536,864]]){
 const {ctx,page:p,writes,errors}=await open(w,h);
 try{
  await p.goto(base+'/#/');
  const pane=p.locator('.approved-pc-fleet-list');
  const cards=pane.locator('a.approved-pc-fleet-vehicle');await cards.first().waitFor();
  const lst=await cards.evaluateAll(xs=>xs.map(el=>el.getAttribute('href')));
  const summary=await p.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:'Сводка автопарка',exact:true})}).innerText();
  const title=await pane.innerText();const label=await pane.locator('a[href="#/fleet"]').innerText();
  assert.equal(lst.length,5);assert.match(summary,/Машин в автопарке: 7/);
  assert.match(title,/Показано 5 из 7 машин/);
  assert.equal(await pane.locator('a[href="#/fleet"]').count(),1);
  if(screenshots){await pane.scrollIntoViewIfNeeded();await p.screenshot({path:screenshots+'/fleet-'+w+'.png'});}
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS fleet preview: five of seven, single link',w,h);
 }finally{await ctx.close();}
}}finally{await browser.close();}
