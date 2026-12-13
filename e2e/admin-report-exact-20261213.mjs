import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://127.0.0.1:18666';
const id=n=>'50d604cb-62a8-4528-9d8c-'+String(n).padStart(12,'0');
const row=n=>({id:id(n),user_id:null,phone:null,category:'registration',details:'Учебный сценарий '+n,status:'queued',
 created_at:'2026-12-12T12:00:00Z',user_name:null,delivery_configured:false,delivery_sent_at:null,delivery_attempts:0});
const recent=Array.from({length:100},(_,i)=>row(101-i)),old=row(1);

const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const roots=[process.env.TRAKSOS_WEB_DIST??'web/dist','web/public'].map(x=>resolve(x));
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const tests=[];
async function run(width,height){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],readUrls=[];
 let exactBehavior='ok',release=null;
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',s=>{});
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(p==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/me')return r.fulfill({json:{id:'fixture-admin',name:'Учебный администратор',roles:['admin']}});
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.TRAKSOS_BUILD_REV??'unknown'}});
   if(p==='/api/admin/developer-reports'){
    readUrls.push(u.search);
    if(u.searchParams.has('id')){
      const wanted=u.searchParams.get('id');
      if(wanted===old.id&&exactBehavior==='hold')await new Promise(ok=>release=ok);
      if(exactBehavior==='failure')return r.fulfill({status:503,json:{error:'Учебный 503'}});
      if(exactBehavior==='mismatch')return r.fulfill({json:[recent[0]]});
      if(wanted===old.id)return r.fulfill({json:[old]});
      return r.fulfill({json:[]});
    }
    return r.fulfill({json:recent});
   }
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   for(const root of roots){const path=resolve(root,p==='/'?'index.html':'.'+p);if(!path.startsWith(root+'/'))continue;
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{}}
   return r.fulfill({status:404,body:''});
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
  const input=p.getByRole('textbox',{name:'Номер обращения',exact:true});
  const exact=p.getByRole('button',{name:'Найти по полному номеру',exact:true});
  const clear=p.getByRole('button',{name:'Вернуться к очереди',exact:true});
  const copy=p.getByRole('button',{name:'Скопировать для разработчика',exact:true});
  const archive=p.getByText('Учебный сценарий 1',{exact:true});
  const missing=p.getByText('Обращение с таким номером не найдено.',{exact:true});
  await p.goto(base+'/#/admin/section/access',{waitUntil:'domcontentloaded'});
  await input.waitFor();
  await input.fill('№ '+recent.at(-1).id.slice(-6));
  await p.getByText('Учебный сценарий 2',{exact:true}).waitFor();
  assert.ok(await exact.isDisabled());assert.ok(readUrls.every(x=>x===''));
  await input.fill('№ '+old.id.toUpperCase());await input.press('Enter');
  await archive.waitFor();assert.ok(readUrls.includes('?id='+old.id));
  assert.equal(await copy.count(),1);
  assert.equal(await p.getByText('Учебный сценарий 101',{exact:true}).count(),0);
  assert.equal(await p.getByText('Обращение найдено по точному номеру.',{exact:true}).count(),1);
  if(process.env.QA_SHOTS&&(width===390||width===1440))
    await p.screenshot({path:resolve(process.env.QA_SHOTS,width+'-exact.png')});

  exactBehavior='failure';
  await p.getByRole('button',{name:'Перепроверить точный номер',exact:true}).click();
  await p.getByText('Не удалось загрузить обращения: Не удалось проверить точный номер',{exact:true}).waitFor();
  assert.equal(await archive.count(),0);assert.equal(await copy.count(),0);assert.equal(await missing.count(),0);
  exactBehavior='mismatch';
  const recount=readUrls.length;
  const mismatched=p.waitForResponse(r=>new URL(r.url()).searchParams.get('id')===old.id&&r.ok());
  await p.getByRole('button',{name:'Повторить загрузку обращений',exact:true}).click();
  await mismatched;
  await p.getByText('Не удалось загрузить обращения: Не удалось проверить точный номер',{exact:true}).waitFor();
  assert.ok(readUrls.length>recount);
  assert.equal(await p.getByText('Учебный сценарий 101',{exact:true}).count(),0);
  assert.equal(await copy.count(),0);
  exactBehavior='ok';
  await p.getByRole('button',{name:'Повторить загрузку обращений',exact:true}).click();await archive.waitFor();

  exactBehavior='hold';
  await p.getByRole('button',{name:'Перепроверить точный номер',exact:true}).click();
  for(let n=0;n<100&&!release;n++)await p.waitForTimeout(20);
  assert.ok(release,'the earlier exact request is held before choosing a different number');
  const unknown=id(999);
  await input.fill(unknown);await input.press('Enter');await missing.waitFor();
  assert.equal(await archive.count(),0);assert.equal(await copy.count(),0);
  if(release)release();
  await missing.waitFor();
  assert.equal(await archive.count(),0,'late earlier result must not replace the exact no-match state');
  await clear.click();
  await p.getByText('Учебный сценарий 101',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'');
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  tests.push({width,height,passed:true});
 }catch(e){if(release)release();tests.push({width,height,error:String(e),writes,errors,readUrls});}
 finally{await c.close();}
}
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(x=>run(...x)));}
finally{await b.close()}
console.log(JSON.stringify(tests,null,2));
assert.equal(tests.filter(x=>x.passed).length,4);
