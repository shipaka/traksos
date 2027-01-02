import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://qa-renewal.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-renewal';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const rows=[];const wait=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
async function run(width,height,role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<800&&width!==620?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 let record='2097-01-15',data='completed',write='ok',readMode='ok',block=null,entered=null,reads=0,ws=[];const errors=[],writes=[];
 const m={width,height,role,writes,errors};
 const dates=()=>[{id:'policy-synthetic',kind:'insurance',vehicle_id:'truck-synthetic',status:data,created_at:'2026-12-01T10:00:00Z',policy_expires_on:record}];
 try{
 p.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-vehicle-policy');});
 await ctx.routeWebSocket('**/ws?*',s=>ws.push(s));
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()==='PATCH'&&a==='/api/vehicle-service-requests/policy-synthetic/renewal'){
   const body=q.postDataJSON();writes.push(body);if(write!=='not-applied')record=body.expiresOn;
   if(block){entered.go();await block.p;}return write!=='ok'?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный ответ потерян'}}):ok(dates()[0]);
  }
  if(q.method()!=='GET')return r.abort();
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-fleet':null});
  if(a==='/api/vehicles')return ok([{id:'truck-synthetic',brand:'Scania',model:'R',plate:'А001АА00',year:2022,kind:'truck'}]);
  if(a==='/api/vehicles/truck-synthetic/service-history'){
   reads++;if(readMode==='fail')return r.fulfill({status:503,json:{error:'fixture_only'}});
   return ok(readMode==='missing'?[]:dates());
  }
  if(a==='/api/vehicles/truck-synthetic/history')return ok({summary:{total:0,isPage:false,spent:0},items:[],diagnostics:[],page:1,nextPage:null});
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const toggle=p.getByRole('button',{name:/Страхование и техосмотр ·/});
 const change=p.getByRole('button',{name:'Указать новый срок полиса',exact:true});
 const input=p.getByLabel('Новая дата окончания полиса');
 const save=p.getByRole('button',{name:'Сохранить срок',exact:true});
 const cancel=p.getByRole('button',{name:'Отмена',exact:true}).filter({visible:true});
 const check=p.getByRole('button',{name:'Проверить историю перед повтором',exact:true});
 const snap=()=>p.evaluate(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return {tag:e?.tagName,text:e===document.body?'BODY':e?.textContent?.trim().slice(0,100),hit:!!r&&e?.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};});
 const shot=s=>process.env.QA_SHOTS&&[320,1440].includes(width)&&role==='owner'?p.screenshot({path:process.env.QA_SHOTS+'/'+width+'-'+s+'.png'}):Promise.resolve();
 await p.goto(base+'/#/garage');await toggle.waitFor();await toggle.press('Enter');
 await p.getByText('Дата окончания в истории: 2097-01-15',{exact:false}).waitFor();await p.getByText('Запись в истории не подтверждает, что полис действует.',{exact:true}).waitFor();
 assert.equal(await p.getByText(/Действует до/).count(),0);await shot('history');
 if(role==='driver'){assert.equal(await change.count(),0);assert.deepEqual(writes,[]);rows.push(m);console.log('PASS recorded policy date not coverage',role,width,height);return;}
 const hasFocus=loc=>loc.evaluate(e=>document.activeElement===e);
 const result=p.getByText('Дата окончания в истории подтверждена: 2097-03-16.',{exact:true});
 const retry=p.getByRole('button',{name:'Повторить загрузку истории',exact:true});
 await change.press('Enter');await input.waitFor();assert.ok(await hasFocus(input));await p.getByText('Изменяется только дата в истории и сроки напоминаний. Это не продление, покупка или выдача полиса.',{exact:true}).waitFor();await shot('edit');
 await input.fill('2097-03-16');await cancel.press('Enter');await change.waitFor();assert.ok(await hasFocus(change));
 await change.press('Enter');await input.fill('2097-03-16');await input.focus();
 const ws0=ws.length,rs0=reads;
 // A replacement websocket may appear before the reconnect signal's GET.
 // Observe that exact read before checking the counter and settled editor.
 const reloaded=p.waitForResponse(res=>res.request().method()==='GET'&&new URL(res.url()).pathname==='/api/vehicles/truck-synthetic/service-history');
 ws.at(-1).close({code:1012,reason:'fixture reconnect'});
 assert.equal((await reloaded).status(),200);
 await p.getByText(/^Сверяем актуальную историю услуг/).waitFor({state:'hidden'});
 assert.equal(ws.length,ws0+1);assert.equal(reads,rs0+1);
 assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 assert.equal(await input.inputValue(),'2097-03-16');assert.ok(await hasFocus(input));await shot('reconnect-draft');
 write='lost';const pre=reads;
 block=wait();entered=wait();const a=save.press('Enter');await Promise.race([entered.p,p.waitForTimeout(6800).then(()=>{throw Error('No renewal PATCH');})]);await a;
 assert.ok(await save.isDisabled());assert.ok(await input.isDisabled());block.go();block=null;
 await check.waitFor();assert.ok(await hasFocus(check));assert.equal(reads,pre);assert.ok(await save.isDisabled());
 readMode='fail';await check.press('Enter');await retry.waitFor();assert.ok(await hasFocus(retry));assert.equal(writes.length,1);
 readMode='ok';await retry.press('Enter');await result.waitFor();assert.ok(await hasFocus(result));assert.ok(await result.isVisible());
 assert.equal(await input.count(),0);assert.equal(writes.length,1);
 assert.ok(await p.getByText('Дата окончания в истории: 2097-03-16',{exact:false}).isVisible());await p.getByText('Запись в истории не подтверждает, что полис действует.',{exact:true}).waitFor();await shot('confirmed-no-repeat');
 await change.press('Enter');await input.fill('2097-04-17');write='not-applied';
 await save.press('Enter');await check.waitFor();await check.press('Enter');
 await p.getByText('История обновлена. Проверьте текущий результат перед повтором.').waitFor();
 assert.equal(await input.inputValue(),'2097-04-17');assert.ok(await save.isEnabled());assert.equal(writes.length,2);
 // A fresh history no longer containing this completed policy must not carry its draft into another row.
 readMode='missing';const beforeRemove=reads,priorWS=ws.length;await input.focus();ws.at(-1).close({code:1012,reason:'fixture removes policy'});
 for(let i=0;i<110&&ws.length<=priorWS;i++)await p.waitForTimeout(50);
 const unavailable=p.getByText(/Полис больше недоступен для изменения срока/);
 await unavailable.waitFor();assert.equal(reads,beforeRemove+1);assert.equal(await input.count(),0);assert.ok(await hasFocus(unavailable));
 assert.equal(writes.length,2);assert.deepEqual(errors,[]);
 rows.push(m);console.log('PASS renewal',role,width,height);console.log('PASS recorded policy date not coverage',role,width,height);
 }catch(e){console.error(JSON.stringify({width,height,role,reads,writes,e:String(e),body:(await p.locator('body').innerText()).slice(-4000)}));throw e;}
 finally{block?.go();await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[620,820],[1440,900]])await Promise.all(['owner','driver'].map(r=>run(...dims,r)));}finally{await browser.close();}
assert.equal(rows.length,10);
