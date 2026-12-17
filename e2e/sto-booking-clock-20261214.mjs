import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://header-menu-test.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const roles={
 owner:['client','client'],driver:['driver','client'],master:['master','performer'],tow:['tow','performer'],
 service:['service','service'],insurer:['insurer','insurer'],inspection:['inspection_operator','inspection'],
 courier:['courier','courier'],moderator:['moderator','moderator'],admin:['admin','admin'],
};
async function run(role,width,height){
 const touch=width<900,[roleKey,mode]=roles[role];
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],id='11111111-2222-4333-8444-000000000001';
 const metrics={role,width,height,writes,errors};
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.text().includes('Section failed to render'))errors.push(m.text());});
  await ctx.addInitScript(m=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',m);localStorage.setItem('traksos.token','fixture-account-menu');},mode);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id,name:'Учебный пользователь',phone:'+79000000011',roles:[roleKey],owner_id:role==='driver'?'test-owner':null,
    ...(role==='master'||role==='tow'?{performer:{kind:role,availability:'offline'}}:{})});
   if(a==='/api/notifications/unread-count')return ok({count:0});
   if(a.startsWith("/api/services/"))return ok({name:"Учебная СТО",address:"Учебный адрес",closedToday:false,staff:{electric:"own"}});
   if(a==="/api/vehicles")return ok([{id,brand:"КамАЗ",model:"54901",plate:"Учебный №10"}]);
   if(a==="/api/me/mini-trailers")return ok({items:[]});
   if(a.startsWith("/api/orders/"))return r.fulfill({status:503,json:{error:"unavailable",message:"Учебный сбой"}});
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  await page.goto(base+'/#/services/'+id+'/book?need=electric');
  const submit=page.getByRole('button',{name:'Отправить запрос'});
  const time=page.getByRole('textbox',{name:'Примерное время'});
  await page.getByText('Учебный №10',{exact:true}).waitFor();await time.waitFor();
  assert.equal(await submit.isEnabled(),true);
  for(const s of ['25:61','24:00','12:60','7:05','14.00','утром']){
    await time.fill(s);
    assert.equal(await submit.isDisabled(),true,s);
    assert.equal(await time.getAttribute('aria-invalid'),'true');
    assert.equal(await time.getAttribute('aria-describedby'),'sto-book-time-help');
    await page.getByText(/Укажите время в формате ЧЧ:ММ/).waitFor();
  }
  for(const s of ['','00:00','23:59',' 14:00 ']){
    await time.fill(s);assert.equal(await submit.isEnabled(),true,s);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log(role,width,height,'six invalid clocks blocked, four valid/optional values accepted');
 }finally{await ctx.close();}
}
try{for(const r of ['owner','driver'])for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])await run(r,w,h);}finally{await browser.close();}
