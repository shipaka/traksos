import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://garage-details-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const rows=[];const wait=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
async function run(width,height,role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<800&&width!==620?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 let engines={a:'DC13',b:'D13'},block=null,entered=null,reads=0,outcome='normal',failedReadbacks=0,failNextVerify=false,allowCreate=false;const errors=[],writes=[];
 const m={width,height,role,writes,errors};
 const car=(id,brand,model)=>({id,brand,model,plate:id==='a'?'У001УУ00':'У002УУ00',year:2022,kind:'truck',driver_id:role==='driver'?'qa-driver':null,vin:null,engine:engines[id],configuration_notes:null});
 try{
 p.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-driver-assignment');});
 await ctx.routeWebSocket('**/ws?*',()=>{});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()==='PATCH'&&/^\/api\/vehicles\/[ab]\/details$/.test(a)){
   const body=q.postDataJSON(),target=a.split('/')[3];writes.push({target,body});
   if(block){entered.go();await block.p;}
   if(outcome==='stored-without-response'){
    engines[target]=body.engine;failNextVerify=true;outcome='normal';
    return r.abort();
   }
   if(outcome==='not-stored'){
    outcome='normal';
    return r.fulfill({status:503,json:{error:'fixture_only'}});
   }
   engines[target]=body.engine;
   return ok({ok:true});
  }
  if(q.method()==='POST'&&a==='/api/vehicles'){
   const body=q.postDataJSON();writes.push(allowCreate?{created:body}:{unexpectedAdd:body});
   return allowCreate?ok({id:'new-qa',...body}):r.abort();
  }
  if(q.method()!=='GET')return r.abort();
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:role!=='owner'?['client','driver']:['client'],owner_id:role==='driver'?'qa-fleet':null});
  if(a==='/api/vehicles'){reads++;
   if(failNextVerify){failNextVerify=false;failedReadbacks++;
    return r.fulfill({status:503,json:{error:'fixture_only'}});
   }
   return ok(role==='owner'?[car('a','Scania','R'),car('b','Volvo','FH')]:[car('a','Scania','R')]);}
  if(a==='/api/me/mini-trailers')return ok({items:[]});
  if(a.endsWith('/history'))return ok({vehicle:{id:a.split('/')[3]},summary:{total:0,isPage:false,spent:0},items:[],diagnostics:[],page:1,nextPage:null});
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const A=p.locator('#garage-vehicle-a'),B=p.locator('#garage-vehicle-b');
 const openA=A.getByRole('button',{name:/Scania R/}),openB=B.getByRole('button',{name:/Volvo FH/});
 const details=scope=>scope.getByRole('button',{name:'Дополнительные данные машины',exact:true});
 const engine=scope=>scope.getByRole('textbox',{name:'Фактический двигатель'});
 const save=scope=>scope.getByRole('button',{name:'Сохранить характеристики'});
 await p.goto(base+'/#/garage');await A.waitFor();
 if(role==='driver'){
   await details(A).press('Enter');
   await A.getByText('Ограниченный доступ').waitFor();
   assert.equal(await engine(A).count(),0);assert.equal(await p.locator('#garage-add-form').count(),0);assert.deepEqual(writes,[]);rows.push(m);return;
 }
 await openA.press('Enter');await details(A).press('Enter');
 await engine(A).fill('DC13 черновик');
 let keep=true,dialogs=0;p.on('dialog',async d=>{assert.match(d.message(),/несохранённые характеристики этой машины/);dialogs++;if(keep)await d.dismiss();else await d.accept();});
 await details(A).press('Enter');assert.equal(await engine(A).inputValue(),'DC13 черновик');
 await openA.press('Enter');assert.equal(await engine(A).inputValue(),'DC13 черновик');
 await openB.press('Enter');assert.equal(await engine(A).inputValue(),'DC13 черновик');
 assert.equal(dialogs,3);
 const search=p.getByRole('searchbox',{name:'Найти машину'});
 await search.fill('Volvo');
 assert.equal(await search.inputValue(),'');
 assert.equal(await engine(A).inputValue(),'DC13 черновик');
 assert.equal(dialogs,4);
 await search.fill('Scania');
 assert.equal(await search.inputValue(),'Scania');
 assert.equal(await engine(A).inputValue(),'DC13 черновик');
 await search.fill('');
 assert.equal(dialogs,4,'matching or clearing search must not ask to discard the draft');
 assert.deepEqual(writes,[]);
 keep=false;await openB.press('Enter');await details(B).press('Enter');assert.equal(await engine(B).inputValue(),'D13');
 await openA.press('Enter');await details(A).press('Enter');assert.equal(await engine(A).inputValue(),'DC13');
 await engine(A).fill('DC13 146');block=wait();entered=wait();
 await save(A).press('Enter');await Promise.race([entered.p,p.waitForTimeout(6500).then(()=>{throw Error('Missing fixture PATCH');})]);
 assert.equal(await engine(A).isDisabled(),true);assert.equal(await details(A).isDisabled(),true);
 await openB.press('Enter');assert.equal(await engine(A).inputValue(),'DC13 146');assert.equal(dialogs,5);
 await search.fill('Volvo');
 assert.equal(await search.inputValue(),'');
 assert.equal(await engine(A).inputValue(),'DC13 146');
 assert.equal(dialogs,5,'pending save must not ask to discard or hide the card');
 assert.equal(writes.length,1);
 block.go();block=null;
 await A.getByText(/Сервер подтвердил характеристики: двигатель: DC13 146/).waitFor();
 assert.deepEqual(writes,[{target:'a',body:{engine:'DC13 146'}}]);
 // Request accepted, then response and the first status read are both lost.
 await engine(A).fill('DC13-165');
 outcome='stored-without-response';await save(A).press('Enter');
 const check=A.getByRole('button',{name:'Проверить характеристики без повтора',exact:true});
 await A.getByText('Не удалось сверить характеристики. Проверьте сервер без повторной записи.',{exact:true}).waitFor();
 assert.equal(failedReadbacks,1);assert.equal(writes.length,2);
 assert.equal(await engine(A).inputValue(),'DC13-165');
 assert.equal(await engine(A).isDisabled(),true);assert.equal(await save(A).isDisabled(),true);
 assert.equal(await A.getByText(/Сервер подтвердил характеристики: двигатель: DC13-165/).count(),0);
 await search.fill('Volvo');
 assert.equal(await search.inputValue(),'');
 assert.equal(await engine(A).inputValue(),'DC13-165');
 assert.equal(dialogs,5,'uncertain receipt must remain available for verification');
 assert.equal(writes.length,2);
 await check.press('Enter');
 await A.getByText(/Сервер подтвердил характеристики: двигатель: DC13-165/).waitFor();
 await check.waitFor({state:'detached'});
 assert.deepEqual(writes[1],{target:'a',body:{engine:'DC13-165'}});
 assert.equal(writes.length,2,'a manual verification is GET-only');
 await search.fill('Volvo');
 assert.equal(await search.inputValue(),'Volvo');
 await A.waitFor({state:'detached'});
 await B.waitFor();
 await search.fill('');
 await A.waitFor();
 await details(A).press('Enter');
 assert.equal(await engine(A).inputValue(),'DC13-165');
 assert.equal(dialogs,5,'confirmed save must allow normal search without discard prompt');
 assert.equal(writes.length,2);
 console.log('PASS',width,'garage search preserves dirty and pending details until confirmed');

 // Request not applied: confirmed old value must not erase the user's draft.
 await engine(A).fill('DC13-166');outcome='not-stored';await save(A).press('Enter');
 await A.getByText(/На сервере: двигатель: DC13-165\. Черновик сохранён/).waitFor();
 assert.equal(await engine(A).inputValue(),'DC13-166');
 assert.equal(await engine(A).isDisabled(),false);assert.equal(await save(A).isEnabled(),true);
 assert.equal(await A.getByText(/Сервер подтвердил характеристики: двигатель: DC13-166/).count(),0);
 assert.equal(engines.b,'D13');
 assert.deepEqual(writes[2],{target:'a',body:{engine:'DC13-166'}});
 assert.equal(writes.length,3,'no automatic resubmission or cross-vehicle write');

 const form=p.locator('#garage-add-form');await form.getByLabel('Марка',{exact:true}).selectOption('Scania');
 const truck=form.getByRole('textbox',{name:'Госномер тягача',exact:true}),trailer=form.getByRole('textbox',{name:'Госномер прицепа',exact:true});
 const saveNew=form.getByRole('button',{name:'Сохранить',exact:true});
 assert.match(await truck.getAttribute('aria-describedby'),/garage-registration-limit/);
 await truck.fill('1234567890123456');assert.equal(await truck.inputValue(),'1234567890123456');
 assert.equal(await truck.getAttribute('aria-invalid'),'true');
 await form.getByText('В госномере тягача больше 15 символов.').waitFor();assert.equal(await saveNew.isDisabled(),true);
 await truck.fill('123456789012345');await trailer.fill('1234567890123456');
 assert.equal(await trailer.inputValue(),'1234567890123456');assert.equal(await trailer.getAttribute('aria-invalid'),'true');
 await form.getByText('В госномере прицепа больше 15 символов.').waitFor();assert.equal(await saveNew.isDisabled(),true);
 await trailer.fill('123456789012345');assert.equal(await saveNew.isEnabled(),true);
 const vin=form.getByRole('textbox',{name:'VIN (необязательно)',exact:true});
 await vin.fill('bad');assert.equal(await vin.getAttribute('aria-invalid'),'true');assert.equal(await saveNew.isDisabled(),true);
 await vin.fill('');assert.equal(await saveNew.isEnabled(),true,'VIN stays optional');
 await vin.fill('vf611mta000123456');assert.equal(await vin.inputValue(),'VF611MTA000123456');assert.equal(await saveNew.isEnabled(),true);
 assert.equal(writes.length,3);allowCreate=true;await saveNew.click();await form.getByText('Машина добавлена.',{exact:true}).waitFor();
 assert.equal(writes.length,4);assert.equal(writes[3].created.vin,'VF611MTA000123456');
 assert.equal(await vin.inputValue(),'');assert.equal(await p.evaluate(()=>Object.values(sessionStorage).some(v=>v.includes('VF611MTA000123456'))),false);
 assert.deepEqual(errors,[]);
 rows.push(m);console.log('PASS garage details',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,reads,writes,e:String(e),body:(await p.locator('body').innerText()).slice(-4000)}));throw e;}
 finally{block?.go();await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[620,820],[1440,900]])await Promise.all(['owner','driver'].map(role=>run(...dims,role)));}finally{await browser.close();}
assert.equal(rows.length,10);
