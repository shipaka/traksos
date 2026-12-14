// Real staff React screens, synthetic transport; no production requests.
import {build} from 'esbuild';
import {chromium} from 'playwright';
const api=`
export class ApiError extends Error {constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
export const getToken=()=>window.__token;
export const get=path=>window.__get(path);
export const post=(path,body)=>window.__post(path,body);
export const onEvent=fn=>{window.__listeners.add(fn);return()=>window.__listeners.delete(fn);};
`;
const bundle=await build({stdin:{contents:`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {FleetStaffPilot} from './web/src/screens/fleetStaffPilot.tsx';
import {PlatformStaffPilot} from './web/src/screens/platformStaffPilot.tsx';
const root=createRoot(document.getElementById('root'));
window.__token='synthetic';
window.__listeners=new Set();
window.__ticks=new Map();
let timer=0;
window.setInterval=(cb,ms)=>{if(ms!==20000)throw Error('unexpected timer');window.__ticks.set(++timer,cb);return timer;};
window.clearInterval=id=>window.__ticks.delete(id);
window.__tick=()=>{for(const cb of window.__ticks.values())cb();};
window.__event=type=>{for(const cb of window.__listeners)cb({type});};
window.__mode='owner';
window.__hold=false;
window.__pending=[];
window.__calls=[];
window.__failPath=null;
window.__staffFixture=false;
window.__writes=[];
window.__pendingInvite=true;
window.__pendingGrant=true;
window.__post=(path,body)=>{
 if(!window.__staffFixture)return Promise.reject(Error('Unexpected write'));
 if(path==='/api/fleet/staff/organizations/org-ci/invitations/invite-ci/revoke')window.__pendingInvite=false;
 else if(path==='/api/fleet/staff/organizations/org-ci/grants/grant-ci/revoke')window.__pendingGrant=false;
 else return Promise.reject(Error('Unexpected write '+path));
 window.__writes.push({path,body});return Promise.resolve({});
};
const context=(role)=>({organizationId:'org-ci',membershipId:'member-'+role,name:'CI fleet',role});
window.__get=path=>{
 window.__calls.push(path);
 if(path===window.__failPath)return Promise.reject(Error('Временная ошибка HTTP 503'));
 let value;
 if(path==='/api/fleet/staff')value={enabled:true,contexts:window.__mode==='revoked'?[]:[context(window.__mode)],invitations:[]};
 else if(path==='/api/platform-staff/cabinet/manage?page=1')value={page:1,pageSize:30,total:0,items:[]};
 else if(path.endsWith('/manage'))value=window.__staffFixture?{
 employees:[{id:'mechanic-ci',name:'Учебный механик',role:'mechanic'}],
 vehicles:[{id:'vehicle-ci',brand:'Scania',model:'R',plate:'TEST-CI'}],
 grants:window.__pendingGrant?[{id:'grant-ci',membershipId:'mechanic-ci',vehicleId:'vehicle-ci'}]:[],
 pending:window.__pendingInvite?[{id:'invite-ci',name:'Учебный получатель',role:'accountant',expiresAt:'2026-12-31T12:00:00Z'}]:[]
 }:{employees:[],vehicles:[],grants:[],pending:[]};
 else if(path.includes('/accounting/invoices')){
 const after=new URL(path,'http://fixture.invalid').searchParams.get('after');
 const row=(id,invoiceNumber)=>({id,invoiceNumber,amountKopecks:id==='second'?'150':'100',documentStatus:'issued',bankStatus:null,issuedAt:'2026-12-01'});
 value=after==='third'?{invoices:[row('third','PAGE-THREE')],nextCursor:null}:after==='second'?{invoices:[row('second','PAGE-TWO')],nextCursor:'third'}:{invoices:[row('first','PAGE-ONE')],nextCursor:'second'};
 }
 else if(path.endsWith('/vehicles'))value={vehicles:[],nextCursor:null};
 else if(path==='/api/platform-staff/cabinet')value={enabled:true,canManage:window.__mode==='owner',assignments:window.__mode.startsWith('platform_')?[{id:'assignment',role:window.__mode.slice(9),state:'active',expiresAt:'2026-12-31'}]:[]};
 else if(path.includes('/assignment/report/')){const role=path.split('/').at(-1);value={role,period:role==='advertiser'?null:{from:'2026-11-01',to:'2026-12-01'},data:role==='accountant'?{entries:'1',platformNet:'100',clientPayments:'100',refunds:'0'}:role==='analyst'?{orders:'12',completedOrders:null,unfulfilledOrders:null,otherOrders:null}:{activePromotions:'2',scheduledPromotions:'0',endedPromotions:'0',disabledPromotions:'0'}};}
 else throw Error('unexpected '+path);
 if(window.__holdPath===path)return new Promise(resolve=>window.__pending.push(()=>resolve(value)));
 if(window.__hold&&(path==='/api/fleet/staff'||path==='/api/platform-staff/cabinet'))return new Promise(resolve=>window.__pending.push(()=>resolve(value)));
 return Promise.resolve(value);
};
window.__mount=kind=>root.render(kind==='fleet'?<FleetStaffPilot key={kind} accountId="ci"/>:<PlatformStaffPilot key={kind} accountId="ci"/>);
window.__mount('fleet');
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'staff-synthetic',setup(b){b.onResolve({filter:/^\.\.\/api\.ts$/},()=>({path:'api',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:api,loader:'js'}));}}]});
const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{});
const assert=(x,m)=>{if(!x)throw Error(m);};
async function verifyOfflineBoundary(page,privateField,discovery,accessStatus){
  const before=await page.evaluate(()=>window.__calls.length);
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
    window.dispatchEvent(new Event('offline'));
  });
  const notice=page.getByText('Рабочие данные скрыты без подключения.',{exact:true});
  await notice.waitFor();
  assert(await privateField.count()===0,'Protected staff data remained mounted offline');
  await page.evaluate(()=>window.__tick());
  assert(await page.evaluate(()=>window.__calls.length)===before,'Staff data requested while offline');
  await page.evaluate(()=>{
    window.__hold=true;
    Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
    window.dispatchEvent(new Event('online'));
  });
  await page.getByText(accessStatus,{exact:true}).waitFor();
  await page.waitForFunction(path=>window.__pending.length>0&&window.__calls.at(-1)===path,discovery);
  assert(await privateField.count()===0,'Private staff data exposed before reconnect access check');
  await page.evaluate(()=>{
    window.__hold=false;
    for(const done of window.__pending.splice(0))done();
  });
  await privateField.waitFor();
  assert(await privateField.inputValue()==='','Stale private draft survived offline boundary');
  assert(await notice.count()===0,'Offline notice survived reconnect');
}

try{
 const page=await browser.newPage({viewport:{width:Number(process.env.QA_WIDTH||390),height:Number(process.env.QA_HEIGHT||844)}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const input=page.getByLabel('Телефон существующего личного аккаунта');
 await input.fill('79990000001');
 await input.evaluate(el=>{el.setSelectionRange(4,7);window.__staffDraftProbe=el;});
 await page.evaluate(()=>{window.__hold=true;window.__tick();});
 await page.getByText('Проверяем назначения…').waitFor();
 assert(!await input.isVisible(),'Private fleet subtree visible before access check');
 await page.evaluate(()=>{window.__hold=false;for(const done of window.__pending.splice(0))done();});
 await input.waitFor();
 await page.waitForFunction(()=>document.activeElement===window.__staffDraftProbe,{},{timeout:3000});
 assert(await input.evaluate(el=>el.selectionStart===4&&el.selectionEnd===7),'Draft caret changed');
 assert(await input.inputValue()==='79990000001','Fleet draft lost on routine refresh');
 await input.focus();
 await page.evaluate(()=>{window.__hold=true;window.__tick();});
 await page.getByText('Проверяем назначения…').waitFor();
 const menuinput=page.getByRole('link',{name:/Личное меню/});
 await menuinput.focus();
 await page.evaluate(()=>{window.__hold=false;for(const done of window.__pending.splice(0))done();});
 await input.waitFor();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert(await menuinput.evaluate(el=>document.activeElement===el),'Refresh stole focus after leaving draft');
 // Ordinary focus must recheck access, not discard an authorized owner draft.
 await page.evaluate(()=>{window.__hold=true;window.dispatchEvent(new Event('focus'));});
 await page.getByText('Проверяем назначения…').waitFor();
 await page.waitForFunction(()=>window.__pending.length>0);
 assert(!await input.isVisible(),'Owner draft exposed during focus access check');
 await page.evaluate(()=>{window.__hold=false;for(const done of window.__pending.splice(0))done();});
 await input.waitFor();
 assert(await input.inputValue()==='79990000001','Fleet draft lost on same-scope focus refresh');
 await page.getByText(/Несохранённые номер и роль могут сброситься.*даже если доступ не изменился/).waitFor();
 // Live assignment changes must still hard-reset drafts, even at the same scope.
 await page.evaluate(()=>{window.__hold=true;window.__event('fleet_staff');});
 await page.getByText('Проверяем назначения…').waitFor();
 await page.waitForFunction(()=>window.__pending.length>0);
 assert(await input.count()===0,'Live assignment change kept the old draft mounted');
 await page.evaluate(()=>{window.__hold=false;for(const done of window.__pending.splice(0))done();});
 await input.waitFor();
 assert(await input.inputValue()==='','Live assignment change retained owner draft');
 await input.fill('79990000001');
 // A failed access read must also unmount the protected form.
 await page.evaluate(()=>{window.__failPath='/api/fleet/staff';window.dispatchEvent(new Event('focus'));});
 await page.getByText('Временная ошибка HTTP 503').waitFor();
 assert(await input.count()===0,'Failed focus discovery retained the owner form');
 await page.evaluate(()=>{window.__failPath=null;});
 await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
 await input.waitFor();
 assert(await input.inputValue()==='','Old draft revived after failed discovery');
 await input.fill('79990000001');
 // Denied discovery during focus must remove the owner form and its draft.
 await page.evaluate(()=>{window.__mode='revoked';window.dispatchEvent(new Event('focus'));});
 await page.getByText(/Нет действующих назначений/).waitFor();
 assert(await input.count()===0,'Focus refresh retained a revoked owner draft');
 await page.evaluate(()=>{window.__mode='owner';window.__event('fleet_staff');});
 await input.waitFor();
 assert(await input.inputValue()==='','Old draft revived after fresh assignment');
 await input.fill('79990000001');
 await verifyOfflineBoundary(page,input,'/api/fleet/staff','Проверяем назначения…');
 await page.evaluate(()=>{window.__staffFixture=true;window.__event('fleet_staff');});
 const revoke=page.getByRole('button',{name:'Отозвать',exact:true});
 const unassign=page.getByRole('button',{name:'Снять назначение',exact:true});
 await revoke.waitFor();await unassign.waitFor();
 const chooseDialog=async(button,accept,required)=>{
  let message='';
  page.once('dialog',async dialog=>{message=dialog.message();if(accept)await dialog.accept();else await dialog.dismiss();});
  await button.click();
  assert(required.every(x=>message.includes(x)),'Confirmation must name exact target: '+message);
 };
 await chooseDialog(revoke,false,['Учебный получатель','Бухгалтер']);
 await chooseDialog(unassign,false,['Учебный механик','Scania','TEST-CI']);
 assert(await page.evaluate(()=>window.__writes.length)===0,'Cancelled confirmation wrote data');
 await chooseDialog(revoke,true,['Учебный получатель','Бухгалтер']);
 await page.getByText('Нет приглашений.',{exact:true}).waitFor();
 await chooseDialog(unassign,true,['Учебный механик','Scania','TEST-CI']);
 await unassign.waitFor({state:'detached'});
 assert(await page.evaluate(()=>window.__writes.map(x=>x.path).join('|'))==='/api/fleet/staff/organizations/org-ci/invitations/invite-ci/revoke|/api/fleet/staff/organizations/org-ci/grants/grant-ci/revoke','Incorrect or duplicate revoke target');
 await page.evaluate(()=>{window.__staffFixture=false;window.__mode='accountant';window.__event('fleet_staff');});
 await page.getByText('Счёт № PAGE-ONE').waitFor();
 await page.getByRole('button',{name:'Следующая страница'}).click();
 await page.getByText('Счёт № PAGE-TWO').waitFor();
 await page.evaluate(()=>window.__tick());
 await page.waitForFunction(()=>window.__calls.filter(x=>x.includes('/accounting/invoices?after=')).length>=2);
 await page.getByText('Счёт № PAGE-TWO').waitFor();
 assert(await page.getByText('Счёт № PAGE-ONE').count()===0,'Invoice page reset');
 await page.getByRole('button',{name:'Следующая страница'}).evaluate(el=>{el.click();el.click();});
 await page.getByText('Счёт № PAGE-THREE').waitFor();
 await page.getByText('Страница 3',{exact:true}).waitFor();
 assert(await page.getByRole('button',{name:'Следующая страница'}).count()===0,'Last page offers another cursor');
 await page.getByRole('button',{name:'Предыдущая страница'}).click();
 await page.getByText('Счёт № PAGE-TWO').waitFor();
 await page.getByText('Страница 2',{exact:true}).waitFor();
 await page.getByRole('button',{name:'К первой странице'}).click();
 await page.getByText('Счёт № PAGE-ONE').waitFor();
 await page.getByText('Страница 1',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Следующая страница'}).click();
 await page.getByText('Счёт № PAGE-TWO').waitFor();
 await page.evaluate(()=>{window.__mode='revoked';window.__tick();});
 await page.getByText(/Нет действующих назначений/).waitFor();
 assert(await page.getByText('Счёт № PAGE-TWO').count()===0,'Revoked company data survived polling');
 await page.evaluate(()=>{window.__mode='owner';window.__mount('platform');});
 const employee=page.getByLabel('Телефон существующего аккаунта');
 await employee.fill('79990000002');
 await employee.evaluate(el=>{el.setSelectionRange(4,7);window.__staffDraftProbe=el;});
 await page.evaluate(()=>{window.__hold=true;window.__tick();});
 await page.getByText('Проверяем доступ…').waitFor();
 assert(!await employee.isVisible(),'Private platform subtree visible before access check');
 await page.evaluate(()=>{window.__hold=false;for(const done of window.__pending.splice(0))done();});
 await employee.waitFor();
 await page.waitForFunction(()=>document.activeElement===window.__staffDraftProbe,{},{timeout:3000});
 assert(await employee.evaluate(el=>el.selectionStart===4&&el.selectionEnd===7),'Draft caret changed');
 assert(await employee.inputValue()==='79990000002','Platform draft lost on routine refresh');
 await employee.focus();
 await page.evaluate(()=>{window.__hold=true;window.__tick();});
 await page.getByText('Проверяем доступ…').waitFor();
 const menuemployee=page.getByRole('link',{name:/Личное меню/});
 await menuemployee.focus();
 await page.evaluate(()=>{window.__hold=false;for(const done of window.__pending.splice(0))done();});
 await employee.waitFor();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert(await menuemployee.evaluate(el=>document.activeElement===el),'Refresh stole focus after leaving draft');
 await verifyOfflineBoundary(page,employee,'/api/platform-staff/cabinet','Проверяем доступ…');
 await page.evaluate(()=>{window.__mode='revoked';window.__event('platform_staff_cabinet');});
 await page.getByText('Нет действующих назначений.').waitFor();
 assert(await employee.count()===0,'Revocation kept platform draft');

 // QA regression: a transient protected-data failure is distinct from
 // access discovery. Retry the failed endpoint without refreshing the page.
 for(const [kind,mode,path,label] of [
   ['fleet','owner','/api/fleet/staff/organizations/org-ci/manage','Нет назначенных сотрудников.'],
   ['platform','owner','/api/platform-staff/cabinet/manage?page=1','Нет назначений.'],
   ['fleet','accountant','/api/fleet/staff/organizations/org-ci/accounting/invoices','Счёт № PAGE-ONE'],
   ['fleet','mechanic','/api/fleet/staff/organizations/org-ci/vehicles','Техника ещё не назначена.'],
   ['platform','platform_accountant','/api/platform-staff/cabinet/assignment/report/accountant','Сводка существующих проводок'],
   ['platform','platform_analyst','/api/platform-staff/cabinet/assignment/report/analyst','Общая активность'],
   ['platform','platform_advertiser','/api/platform-staff/cabinet/assignment/report/advertiser','Сводка по акциям комиссии']
 ]){
   await page.evaluate(({kind,mode,path})=>{
     window.__mode=mode;window.__failPath=path;window.__mount(kind);
     window.__event(kind==='fleet'?'fleet_staff':'platform_staff_cabinet');
   },{kind,mode,path});
   await page.getByRole('alert').filter({hasText:'Временная ошибка HTTP 503'}).waitFor();
   assert(!await page.getByText(label,{exact:true}).count(),mode+': stale protected data survived error');
   const discovery=kind==='fleet'?'/api/fleet/staff':'/api/platform-staff/cabinet';
   const focusTitles={accountant:'Реестр счетов',mechanic:'Закреплённая техника',
     platform_accountant:'Бухгалтер TrakSOS',platform_analyst:'Аналитик TrakSOS',platform_advertiser:'Рекламщик TrakSOS'};
   const heading=focusTitles[mode]?page.getByRole('heading',{name:focusTitles[mode],exact:true}):null;
   const retry=page.getByRole('alert').filter({hasText:'Временная ошибка HTTP 503'}).locator('..').getByRole('button',{name:'Повторить загрузку',exact:true});
   const isFocused=locator=>locator.evaluate(el=>document.activeElement===el);
   const awaitFocus=async locator=>{
     const h=await locator.elementHandle();
     try{await page.waitForFunction(el=>document.activeElement===el,h,{timeout:3000});}finally{await h?.dispose();}
   };
   if(heading){
     await retry.focus();await retry.press('Enter');
     await page.waitForFunction(path=>window.__calls.filter(x=>x===path).length>=2,path);
     await awaitFocus(retry);
   }
   const before=await page.evaluate(({path,discovery})=>{
     window.__failPath=null;
     return [window.__calls.filter(x=>x===path).length,window.__calls.filter(x=>x===discovery).length];
   },{path,discovery});
   if(heading){await retry.focus();await retry.press('Enter');}else await retry.click();
   await page.getByText(label,{exact:true}).waitFor();
   const after=await page.evaluate(({path,discovery})=>
     [window.__calls.filter(x=>x===path).length,window.__calls.filter(x=>x===discovery).length],{path,discovery});
   assert(after[0]===before[0]+1&&after[1]===before[1],mode+': retry did not target failed read only');
   if(heading)await awaitFocus(heading);
   if(mode.startsWith('platform_')){
     const refresh=page.getByRole('button',{name:'Обновить отчёт',exact:true});
     await refresh.focus();await refresh.press('Enter');await awaitFocus(heading);
   }
   if(mode==='mechanic'){
     await page.evaluate(({path})=>{window.__failPath=path;window.__event('fleet_staff');},{path});
     await retry.waitFor();
     await page.evaluate(path=>{window.__failPath=null;window.__holdPath=path;},path);
     await retry.focus();await retry.press('Enter');
     await page.waitForFunction(()=>window.__pending.length>0);
     const menu=page.getByRole('link',{name:/Личное меню/});
     await menu.focus();
     // Even after the user blurs to BODY, an earlier intentional move cancels restore.
     await menu.evaluate(el=>el.blur());
     await page.evaluate(()=>{window.__holdPath=null;for(const done of window.__pending.splice(0))done();});
     await page.getByText(label,{exact:true}).waitFor();
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     assert(!await isFocused(heading),'Retry restored focus after manual navigation');
     await page.evaluate(({path})=>{window.__failPath=path;window.__event('fleet_staff');},{path});
     await retry.waitFor();
     await page.evaluate(path=>{window.__failPath=null;window.__holdPath=path;},path);
     await retry.focus();await retry.press('Enter');
     await page.waitForFunction(()=>window.__pending.length>0);
     await page.evaluate(()=>{window.__mode='revoked';window.__event('fleet_staff');});
     await page.getByText(/Нет действующих назначений/).waitFor();
     await page.evaluate(()=>{window.__holdPath=null;for(const done of window.__pending.splice(0))done();});
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     assert(await heading.count()===0&&await page.getByText(label,{exact:true}).count()===0,'Late retry reopened a revoked workspace');
   }
 }
 assert(errors.length===0,'React errors: '+errors.join('; '));
 console.log('PASS: staff refresh preserves authorized drafts and pagination, hides pending access, clears revoked data, rechecks offline access and retries targeted reads for seven workspaces; explicit focus stays with the result, second error or user choice');
}finally{await browser.close();}
