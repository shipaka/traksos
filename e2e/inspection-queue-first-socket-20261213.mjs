import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';

const base='http://inspection-queue-first-socket.invalid',rev='f'.repeat(40);
const root=await fs.mkdtemp(resolve(tmpdir(),'traksos-inspection-first-socket-'));
await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:`
 import './web/src/main.tsx';
 import {onEvent} from './web/src/api.ts';
 onEvent(e=>{if(e.type==='connection_restored')document.documentElement.dataset.qaSocketState=e.reconnected===false?'first':'reconnected';});
 `},bundle:true,format:'esm',target:['es2018','chrome69'],jsx:'automatic',
 outfile:resolve(root,'app.js'),logLevel:'error',define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
 external:['/*.webp','/*.png','/*.jpg','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const html=await fs.readFile('web/index.html','utf8');
await fs.writeFile(resolve(root,'index.html'),html.replaceAll('%BUILD%',rev.slice(0,8)));
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const uuid='50d604cb-62a8-4528-9d8c-000000000001',pathname='/api/insurer/inspections/page';
const fixture=plate=>({id:uuid,kind:'inspection',status:'sent_to_partner',case_number:'5510',brand:'DAF',model:'XF 106',year:2020,plate,customer_name:'Учебный клиент',created_at:'2026-12-11T14:00:00Z'});
const latch=()=>{let release;return {promise:new Promise(r=>release=r),release:()=>release()};};

async function run([width,height]){
 const mobile=width<900;
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(mobile?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);
 const ticket=latch(),manual=latch(),observed=[],writes=[],errors=[],sockets=[];
 let state='first-fail',wait=false;
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-qa');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),path=u.pathname;
   if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(path==='/api/auth/realtime-ticket'&&q.method()==='POST'){await ticket.promise;return ok({ticket:'fixture-only'});}
   if(q.method()!=='GET'){writes.push(path);return r.abort();}
   if(path==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(path==='/api/me')return ok({id:'inspection-qa',name:'Учебный оператор',roles:['inspection_operator']});
   if(path===pathname){
    const read=state;observed.push(read);
    if(wait)await manual.promise;
    if(read==='first-fail')return r.fulfill({status:503,json:{error:'Временный учебный сбой'}});
    const items=[fixture(read==='restored'?'В222ВА78':read==='event'?'С333СА78':'А111АА78')];
    return ok({items,active:1,history:0,action:1,working:0,completed:0,page:Number(u.searchParams.get('page')),pageSize:30,stages:{received:1}});
   }
   if(path.startsWith('/api/'))return ok([]);
   const f=resolve(root,path==='/'?'index.html':'.'+path);
   if(!f.startsWith(root+'/'))return r.abort();
   try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const reply=()=>p.waitForResponse(r=>new URL(r.url()).pathname===pathname);
  await p.goto(base+'/#/inspections/processing');
  const retry=p.locator('main').getByRole('button',{name:'Повторить загрузку техосмотров',exact:true});
  await retry.waitFor();await retry.focus();assert.deepEqual(observed,['first-fail']);
  ticket.release();await p.waitForFunction(()=>document.documentElement.dataset.qaSocketState==='first');
  await p.waitForTimeout(170);
  assert.deepEqual(observed,['first-fail'],'initial real WebSocket must not reload the local error');
  assert.equal(await retry.evaluate(e=>document.activeElement===e),true);
  state='manual';wait=true;
  const request=p.waitForRequest(r=>new URL(r.url()).pathname===pathname);
  await retry.press('Enter');await request;await retry.waitFor({state:'hidden'});
  await p.keyboard.press('Enter');assert.deepEqual(observed,['first-fail','manual']);
  wait=false;manual.release();
  await p.getByText('А111АА78',{exact:false}).first().waitFor();
  state='restored';const afterReconnect=reply();
  await sockets[0].close({code:1012,reason:'Учебный обрыв'});
  assert.equal((await afterReconnect).status(),200);
  assert.equal(sockets.length,2);
  await p.waitForFunction(()=>document.documentElement.dataset.qaSocketState==='reconnected');
  await p.getByText('В222ВА78',{exact:false}).first().waitFor();
  state='event';const afterEvent=reply();
  await sockets[1].send(JSON.stringify({type:'vehicle_service',kind:'inspection',requestId:uuid}));
  assert.equal((await afterEvent).status(),200);
  await p.getByText('С333СА78',{exact:false}).first().waitFor();
  assert.deepEqual(observed,['first-fail','manual','restored','event']);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS inspection queue: manual retry survives first socket and refreshes on reconnect/case event',width,height);
 }finally{await c.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await run(dims);}
finally{await browser.close();await fs.rm(root,{recursive:true,force:true});}
