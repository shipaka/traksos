import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://night-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-night',id='31b40000-0000-4000-8000-000000000323',api='/api/bookings/'+id;
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const rows=[];
const t=s=>Date.parse('2026-12-13T'+s+':00+03:00'),binding={bookingId:id,centerId:'31b40000-0000-4000-8000-000000000324',bookingRevision:'1',scheduleRevision:'1:test'};
async function run(width,height,role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<800&&width!==620?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 let state='pending',version=1,write='lost',readMode='ok',reads=0,ws=[],delta=1;const errors=[],writes=[];
 const m={width,height,role,writes,errors};
 const snap=()=>({binding,policy:{startMinute:1260,endMinute:420,maxDurationMinutes:180},party:'customer',canNegotiate:true,observedAtMs:t('19:05'),latestRevision:version,state,agreement:{...binding,revision:version,startMs:t('22:15'),endMs:t('23:15'),expiresMs:t('21:45'),proposedAtMs:t('18:59'),proposedBy:'station',acceptedAtMs:state==='confirmed'?t('19:04'):null,withdrawnAtMs:null,withdrawnBy:null}});
 try{
 p.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-night-only');let hidden=false;Object.defineProperty(document,'hidden',{get:()=>hidden});window.qaVisibility=x=>{hidden=x;document.dispatchEvent(new Event('visibilitychange'));};});
 await ctx.routeWebSocket('**/ws?*',s=>ws.push(s));
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()==='POST'&&a===api+'/night-agreement'){
   const body=q.postDataJSON();writes.push(body);state='confirmed';version+=delta;
   return write==='lost'?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный ответ потерян'}}):ok({agreement:snap().agreement,state});
  }
  if(q.method()!=='GET')return r.abort();
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-fleet':null});
  if(a===api)return ok({id,number:73123,status:'accepted',statusName:'Принята',center:{name:'Учебный сервис',address:'Учебный проезд, 1'},needName:'Ремонт',vehicle:{brand:'Scania',model:'R450',plate:'У000УУ00'},whenDay:'2026-12-13',whenTime:'14:00',arrival:'self',works:[],notes:[],stoNightAgreementEnabled:true});
  if(a===api+'/night-agreement'){
   reads++;
   if(readMode==='fail')return r.fulfill({status:503,json:{error:'fixture_only'}});
   return ok(snap());
  }
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const panel=p.getByRole('region',{name:'Ночной приём по согласованию'});
 const accept=panel.getByRole('button',{name:'Подтвердить предложенный интервал',exact:true});
 const refresh=panel.getByRole('button',{name:'Обновить',exact:true});
 const withdraw=panel.getByRole('button',{name:/Отозвать согласование/});
 const manual=panel.getByRole('button',{name:'Я проверил актуальные условия',exact:true});
 const confirmed=panel.getByText('Согласовано обеими сторонами',{exact:true});
 const start=panel.locator('input[type=datetime-local]').first();
 const active=()=>p.evaluate(()=>{let e=document.activeElement;return e===document.body?'BODY':e?.textContent?.trim().slice(0,100);});
 const shot=s=>process.env.QA_SHOTS&&[320,1440].includes(width)&&role==='owner'?p.screenshot({path:process.env.QA_SHOTS+'/'+width+'-'+s+'.png'}):Promise.resolve();
 await p.goto(base+'/#/booking/'+id);await accept.waitFor();await shot('pending');m.button=await accept.evaluate(e=>{const s=getComputedStyle(e);const b=e.getBoundingClientRect();return {color:s.color,img:s.backgroundImage,bg:s.backgroundColor,font:s.fontSize,w:b.width,h:b.height};});const rgb=s=>s.match(/[0-9]+/g).slice(0,3).map(Number), lum=x=>x.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
 const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05),fg=lum(rgb(m.button.color));
 const colors=m.button.img==='none'?[m.button.bg]:[...m.button.img.matchAll(/rgb\([^)]+\)/g)].map(x=>x[0]);
 assert.ok(colors.length>0&&colors.every(x=>ratio(fg,lum(rgb(x)))>=4.5),JSON.stringify(m.button));
 assert.ok(m.button.h>=44);
 // Real tab-away handler, invoked through an isolated fixture because headless tabs do not reliably deliver background lifecycle.
 await start.fill('2026-12-13T22:35');await p.evaluate(()=>{window.qaVisibility(true);});await panel.waitFor({state:'hidden'});
 await p.evaluate(()=>{window.qaVisibility(false);});await accept.waitFor();m.visibilityDraft=await start.inputValue();assert.equal(m.visibilityDraft,'2026-12-13T22:35');
 await p.evaluate(()=>{window.qaVisibility(true);});await panel.waitFor({state:'hidden'});version++;
 await p.evaluate(()=>{window.qaVisibility(false);});await manual.waitFor();
 assert.equal(await start.inputValue(),'2026-12-13T22:35');assert.ok(await accept.isDisabled());
 assert.ok(await panel.getByText(/Введённый интервал сохранён/).isVisible());
 await manual.press('Enter');assert.ok(await accept.isEnabled());
 const pre=reads;readMode='fail';await refresh.press('Enter');await panel.getByText('Согласование недоступно. Повторите чтение.').waitFor();
 // The error is rendered before React's passive focus-restoration effect.
 await p.waitForFunction(()=>document.activeElement?.matches('button[aria-disabled="false"]')&&
   document.activeElement.textContent?.trim()==='Обновить');
 m.retryFailure={removed:!await accept.isVisible(),reads:reads-pre,focus:await active(),next:await refresh.isEnabled()};
 readMode='ok';await refresh.press('Enter');await accept.waitFor();m.retrySuccessFocus=await active();
 assert.equal(m.retryFailure.focus,'Обновить');assert.notEqual(m.retrySuccessFocus,'BODY');
 await accept.press('Enter');await confirmed.waitFor();await panel.getByText('Подтверждение сверено с сервером.',{exact:true}).waitFor();await shot('confirmed');
 assert.equal(await manual.count(),0);assert.ok(await withdraw.isEnabled());assert.equal(writes.length,1);assert.notEqual(await active(),'BODY');
 state='pending';version=5;delta=2;await p.reload();await accept.waitFor();
 await accept.press('Enter');await confirmed.waitFor();await manual.waitFor();
 assert.ok(await withdraw.isDisabled());assert.ok(await panel.getByText(/Исход действия не установлен/).isVisible());assert.equal(writes.length,2);
 await manual.press('Enter');assert.ok(await withdraw.isEnabled());assert.notEqual(await active(),'BODY');
 state='pending';version=3;await p.reload();await accept.waitFor();
 readMode='fail';const beforeReject=writes.length;await accept.press('Enter');await panel.getByText('Не удалось перечитать соглашение. Действие не отправлено.').waitFor();
 m.preflight={posts:writes.length-beforeReject,focus:await active(),retry:await refresh.isEnabled()};
 assert.equal(m.preflight.posts,0);assert.notEqual(m.preflight.focus,'BODY');assert.deepEqual(errors,[]);rows.push(m);console.log('PASS night agreement recovery',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,reads,writes,e:String(e),body:(await p.locator('body').innerText()).slice(-3000)}));throw e;}
 finally{await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[620,820],[1440,900]])await Promise.all(['owner','driver'].map(role=>run(...dims,role)));}finally{await browser.close();}
assert.equal(rows.length,10);
