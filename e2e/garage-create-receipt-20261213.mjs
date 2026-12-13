import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
const base='http://127.0.0.1:18567',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const out=process.env.QA_LOG;if(out)await mkdir(out,{recursive:true});
const b=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const endpoint='/api/vehicles';
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage(), writes=[],errors=[],reads=[],ledger=new Map();
 p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 let attempt='lost-committed',owner='qa-owner';
 const store=(body)=>{const replay=ledger.get(body.requestId);if(replay)return replay;
   const row={...body,id:ledger.size?'10000000-0000-4000-8000-000000000002':'10000000-0000-4000-8000-000000000001',trailer_plate:body.trailerPlate};
   ledger.set(body.requestId,row);return row;};
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-garage');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()==='POST'&&a===endpoint){
      const body=q.postDataJSON();writes.push(body);
      if(attempt==='lost-not-committed'){attempt='normal';return r.fulfill({status:503,json:{error:'fixture_precommit'}});}
      const row=store(body);
      if(attempt==='lost-committed'){attempt='normal';return r.fulfill({status:503,json:{error:'fixture_lost_reply'}});}
      return r.fulfill({json:row});
    }
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(a==='/api/me')return r.fulfill({json:{id:owner,name:'Учебный владелец',roles:['client','owner']}});
    if(a===endpoint)return r.fulfill({json:owner==='qa-owner'?[...ledger.values()]:[]});
    if(a.startsWith(endpoint+'/create-receipts/')){
      const id=a.split('/').at(-1);reads.push(id);
      const row=ledger.get(id);
      return r.fulfill({json:row?{state:'saved',vehicleId:row.id}:{state:'missing'}});
    }
    if(a==='/api/me/mini-trailers')return r.fulfill({json:{items:[]}});
    if(a.startsWith('/api/vehicles/')&&a.endsWith('/history'))return r.fulfill({json:{page:1,nextPage:null,diagnostics:[],items:[],summary:{isPage:true,total:0,spent:0}}});
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{
      try{return await r.fulfill({path:resolve('web/public','.'+a),contentType:mime[extname(path)]});}
      catch{return r.fulfill({status:404,body:''});}
    }
  });
  const form=p.locator('#garage-add-form'), brand=form.getByRole('combobox',{name:'Марка',exact:true});
  const plate=form.getByPlaceholder('Госномер тягача'), save=form.getByRole('button',{name:'Сохранить',exact:true});
  const check=form.getByRole('button',{name:'Проверить квитанцию добавления',exact:true});
  const retry=form.getByRole('button',{name:'Повторить ту же попытку',exact:true});
  const meta=()=>p.evaluate(()=>Object.entries(sessionStorage).filter(([k])=>k.startsWith('traksos.garage.create.pending:')));
  const fill=async mark=>{await brand.selectOption('Scania');await plate.fill(mark);};
  await p.goto(base+'/#/garage');await form.waitFor();
  await fill('А001АА78');await save.click();await check.waitFor();
  await form.getByText(/Результат не подтверждён/).waitFor();
  assert.equal(writes.length,1);assert.equal(ledger.size,1);
  const items=await meta();assert.equal(items.length,1);
  const stored=JSON.parse(items[0][1]);assert.deepEqual(Object.keys(stored).sort(),['fingerprint','requestId']);
  assert.match(stored.fingerprint,/^[a-f0-9]{64}$/);assert.ok(!items[0][1].includes('А001АА78')&&!items[0][1].includes('Scania'));
  owner='qa-other';await p.reload();await save.waitFor();assert.equal(await check.count(),0);assert.equal(writes.length,1);
  owner='qa-owner';await p.reload();await check.waitFor();assert.equal(await plate.inputValue(),'');assert.equal(await brand.inputValue(),'');
  assert.ok(await retry.isDisabled());assert.equal(writes.length,1);assert.equal(reads.length,0);
  if(out&&[390,1440].includes(width)){await check.scrollIntoViewIfNeeded();await p.screenshot({path:out+'/receipt-'+width+'.png'});}
  await check.click();await form.getByText('Сохранение подтверждено. Машина в гараже.').waitFor();
  assert.equal(writes.length,1);assert.equal(ledger.size,1);assert.equal((await meta()).length,0);assert.deepEqual(reads,[stored.requestId]);
  attempt='lost-not-committed';
  await fill('В002ВВ78');await save.click();await form.getByText(/Результат не подтверждён/).waitFor();
  await p.reload();await check.waitFor();await check.click();await form.getByText(/Квитанции пока нет/).waitFor();
  await fill('В003ВВ78');await retry.click();await form.getByText(/Изменённые данные не отправлены/).waitFor();
  assert.equal(writes.length,2);
  await fill('В002ВВ78');await retry.click();await form.getByText('Машина добавлена.',{exact:true}).waitFor();
  assert.equal(writes.length,3);assert.equal(writes[1].requestId,writes[2].requestId);assert.equal(ledger.size,2);
  assert.equal((await meta()).length,0);assert.deepEqual(errors,[]);
  console.log('PASS garage receipt',width,height);
 }finally{await c.close();}
}));}finally{await b.close();}
