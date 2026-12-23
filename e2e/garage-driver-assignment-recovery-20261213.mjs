import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://driver-assignment-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-driver';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const rows=[];const wait=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const phoneA='+79000000011',phoneB='+79000000012';
async function run(width,height,role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<800&&width!==620?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 let mapping={a:null,b:null},mode='ok',getMode='ok',block=null,entered=null,reads=0,ws=[];const errors=[],writes=[];
 const m={width,height,role,writes,errors};
 const car=(id,brand,model)=>({id,brand,model,plate:id==='a'?'У001УУ00':'У002УУ00',year:2022,kind:'truck',driver_id:mapping[id]});
 try{
 p.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-driver-assignment');});
 await ctx.routeWebSocket('**/ws?*',s=>ws.push(s));
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()==='POST'&&/^\/api\/vehicles\/[ab]\/driver$/.test(a)){
   const body=q.postDataJSON(),target=a.split('/')[3],source=mode;writes.push({target,phone:body.phone,source});
   if(![phoneA,phoneB,null].includes(body.phone))return r.fulfill({status:400,json:{error:'bad_phone',message:'Неверный номер'}});
   mapping[target]=body.phone===null?null:body.phone===phoneA?'qa-driver-A':'qa-driver-B';
   if(block){entered.go();await block.p;}return source==='lost'?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный ответ потерян'}}):ok({driverId:mapping[target]});
  }
  if(q.method()!=='GET')return r.abort();
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:role!=='owner'?['client','driver']:['client'],owner_id:role==='driver'?'qa-fleet':null});
  if(a==='/api/vehicles'){reads++;if(getMode==='fail')return r.fulfill({status:503,json:{error:'fixture_only'}});
   return ok(role==='owner'?[car('a','Scania','R'),car('b','Volvo','FH')]:[car('a','Scania','R')]);}
  if(a==='/api/me/mini-trailers')return ok({items:[]});
  if(a.endsWith('/history'))return ok({vehicle:{id:a.split('/')[3]},summary:{total:0,isPage:false,spent:0},items:[],diagnostics:[],page:1,nextPage:null});
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const A=p.locator('#garage-vehicle-a'),B=p.locator('#garage-vehicle-b');
 const openA=A.getByRole('button',{name:/Scania R/}),openB=B.getByRole('button',{name:/Volvo FH/});
 const assign=scope=>scope.getByRole('button',{name:/^(Назначить|Сменить) водителя$/});
 const phone=scope=>scope.locator('input[type=tel]');
 const save=scope=>scope.getByRole('button',{name:'Закрепить',exact:true});
 const cancel=scope=>scope.getByRole('button',{name:'Отмена',exact:true});
 const focus=()=>p.evaluate(()=>{let e=document.activeElement;return e===document.body?'BODY':e?.getAttribute('type')||e?.textContent?.trim().slice(0,100);});
 const shot=s=>process.env.QA_SHOTS&&[320,1440].includes(width)&&role==='owner'?p.screenshot({path:process.env.QA_SHOTS+'/'+width+'-'+s+'.png'}):Promise.resolve();
 await p.goto(base+'/#/garage');await A.waitFor();
 if(role!=='owner'){assert.equal(await assign(A).count(),0);assert.deepEqual(writes,[]);rows.push(m);return;}
 const visibleFocus=loc=>loc.evaluate(e=>document.activeElement===e);
 const form=scope=>scope.getByRole('form',{name:/Водитель:/});
 const check=scope=>scope.getByRole('button',{name:'Проверить назначение',exact:true});
 await openA.press('Enter');await assign(A).press('Enter');await phone(A).waitFor();
 assert.ok(await visibleFocus(A.getByRole('textbox',{name:'Номер телефона водителя'})));
 assert.match(await form(A).getAttribute('aria-label'),/Scania/);await shot('edit-labelled');
 await save(A).press('Enter');await A.getByText('Укажите полный номер телефона.',{exact:false}).waitFor();
 assert.equal(writes.length,0);assert.ok(await visibleFocus(phone(A)));
 await phone(A).fill(phoneA);
 await openA.press('Enter');await phone(A).waitFor({state:'hidden'});
 await openA.press('Enter');await phone(A).waitFor();assert.equal(await phone(A).inputValue(),phoneA);assert.ok(await visibleFocus(phone(A)));
 await cancel(A).press('Enter');await assign(A).waitFor();assert.ok(await visibleFocus(assign(A)));
 await openB.press('Enter');await assign(B).press('Enter');await phone(B).waitFor();
 assert.equal((await phone(B).inputValue()).trim(),'+7');assert.ok(await visibleFocus(phone(B)));
 await phone(B).fill(phoneB);await openA.press('Enter');await assign(A).press('Enter');
 assert.equal((await phone(A).inputValue()).trim(),'+7');
 await phone(A).fill(phoneA);
 mode='lost';const pre=reads;
 block=wait();entered=wait();const a=save(A).press('Enter');await Promise.race([entered.p,p.waitForTimeout(7000).then(()=>{throw Error('Missing fixture POST');})]);await a;
 assert.equal(await phone(A).getAttribute('readonly'),'');
 assert.ok(await cancel(A).isDisabled());assert.ok(await A.getByRole('button',{name:'Закрепляем…',exact:true}).isDisabled());
 block.go();block=null;
 await check(A).waitFor();assert.ok(await visibleFocus(check(A)));assert.equal(await save(A).count(),0);
 assert.equal(reads,pre);assert.equal(writes.length,1);await shot('needs-check');
 getMode='fail';await check(A).press('Enter');await A.getByText(/Не удалось проверить назначение/).waitFor();
 assert.ok(await visibleFocus(check(A)));assert.equal(writes.length,1);
 await openB.press('Enter');assert.ok(await assign(B).isDisabled());
 await p.getByRole('button',{name:'Вернуться к текущему назначению водителя'}).press('Enter');await check(A).waitFor();
 getMode='ok';await check(A).press('Enter');
 const status=A.getByText('Сейчас на машине есть водитель. По этому ответу нельзя сверить его полный номер.',{exact:true});
 await status.waitFor();assert.ok(await visibleFocus(status));assert.equal(writes.length,1);
 assert.equal(await save(A).count(),0);await shot('checked');
 await A.getByRole('button',{name:'Закрыть после сверки'}).press('Enter');
 const checked=p.getByText(/Текущее назначение сверено/);await checked.waitFor();await A.waitFor();assert.equal(writes.length,1);assert.ok(await visibleFocus(checked));
 await openB.press('Enter');
 await p.waitForFunction(()=>[...document.querySelectorAll('#garage-vehicle-b button')].some(b=>b.textContent.trim()==='Назначить водителя'&&b.getAttribute('aria-disabled')==='false'));
 await assign(B).press('Enter');await phone(B).fill(phoneB);mode='ok';
 await phone(B).press('Enter');const success=p.getByText('Водитель закреплён. Он входит по своему номеру.',{exact:true});
 await success.waitFor();assert.ok(await visibleFocus(success));assert.equal(writes.length,2);
 assert.deepEqual(writes.map(r=>[r.target,r.phone]),[['a',phoneA],['b',phoneB]]);
 assert.deepEqual(errors,[]);
 rows.push(m);console.log('PASS driver assignment',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,reads,writes,e:String(e),body:(await p.locator('body').innerText()).slice(-4000)}));throw e;}
 finally{block?.go();await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[620,820],[1440,900]])await Promise.all((dims[0]===390?['owner','driver','unassigned-driver']:['owner','driver']).map(role=>run(...dims,role)));}finally{await browser.close();}
assert.equal(rows.length,11);
