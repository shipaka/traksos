// Real runtime and browser acceptance, only against a disposable loopback database.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import pg from 'pg';
const base=process.env.BASE_URL||'';
const database=process.env.DATABASE_URL||'';
const dbUrl=new URL(database);
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||dbUrl.hostname!=='127.0.0.1'||
   !/^\/traksos_staff_sandbox$/.test(dbUrl.pathname)||process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO!=='true')
  throw Error('A disposable loopback server and staff sandbox DB are required');
const expectFleet=process.env.TRAKSOS_FLEET_STAFF_PILOT==='true';
const expectPlatform=process.env.TRAKSOS_PLATFORM_STAFF_PILOT==='true';
const root={fleet:'/api/fleet/staff',platform:'/api/platform-staff/cabinet'};
const db=new pg.Client({connectionString:database});
let browser;
async function api(method,path,body,token){
 const r=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 assert.equal(r.status,200,method+' '+path+' returned '+r.status);
 return r.json();
}
const login=async phone=>{
 const {devCode}=await api('POST','/api/auth/code',{phone});
 assert.match(devCode,/^\d{4,6}$/);
 const {token,user}=await api('POST','/api/auth/verify',{phone,code:devCode});
 return {phone,token,id:user.id};
};
function staffLink(page,space){return page.locator('a[href="#/'+space+'-staff"]:visible').first();}
async function openFromMenu(page,space){
 await page.goto(base+'/#/menu',{waitUntil:'domcontentloaded'});
 let link=staffLink(page,space);
 await page.locator('header.top .account-menu>summary').waitFor({state:'visible'});
 if(!await link.isVisible()){
   const menu=page.locator('header.top .account-menu>summary');
   if(await menu.locator('..').getAttribute('open')===null)await menu.click();
 }
 await link.click();
 await page.waitForURL(base+'/#/'+space+'-staff');
}
async function pageFor(account,width){
 const context=await browser.newContext({viewport:{width,height:width===1440?900:844},isMobile:width<900,hasTouch:width<900,locale:'ru-RU',serviceWorkers:'block'});
 await context.addInitScript(t=>localStorage.setItem('traksos.token',t),account.token);
 const page=await context.newPage();page.setDefaultTimeout(7500);
 page.on('pageerror',e=>{errors.push(e.message)});
 return page;
}
const errors=[];
try{
 await db.connect();
 const admin=await login('+79990000001');
 const owner=await login('+79997771002');
 const neutral=await login('+79997771003');
 for(const profile of [admin,owner,neutral]){
  const me=await api('GET','/api/me',undefined,profile.token);
  assert.equal(me.fleetStaffPilotEnabled===true,expectFleet);
  assert.equal(me.platformStaffPilotEnabled===true,expectPlatform);
 }
 assert.equal((await api('GET',root.fleet,undefined,neutral.token)).enabled,expectFleet);
 assert.equal((await api('GET',root.platform,undefined,admin.token)).canManage,expectPlatform);
 if(!expectFleet||!expectPlatform){
  console.log('PASS stock server switches, fleet='+expectFleet+', platform='+expectPlatform);
 }else{
  const {rows:[org]}=await db.query('insert into fleet_organizations(created_by) values ($1) returning id',[owner.id]);
  await db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org.id,owner.id]);
  const settings=[
   ['fleet','accountant','Кабинет бухгалтера','Реестр счетов'],
   ['fleet','mechanic','Кабинет механика','Закреплённая техника'],
   ['platform','accountant','Бухгалтер TrakSOS','Сводка существующих проводок'],
   ['platform','analyst','Аналитик TrakSOS','Общая активность'],
   ['platform','advertiser','Рекламщик TrakSOS','Акции платформы'],
  ];
  browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH?{
   executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage']
  }:{});
  const no=await pageFor(neutral,390);
  await no.goto(base+'/#/platform-staff');
  await no.getByText('Нет действующих назначений.',{exact:true}).waitFor();
  await no.goto(base+'/#/fleet-staff');
  await no.getByText(/Нет действующих назначений/).waitFor();
  await no.context().close();
  for(let i=0;i<settings.length;i++){
   const [space,role,heading,detail]=settings[i];
   const actor=space==='fleet'?owner:admin;
   const employee=await login('+7999777110'+i);
   const inviter=await pageFor(actor,1440);
   await openFromMenu(inviter,space);
   const before=await api('GET',root[space],undefined,employee.token);
   assert.equal((space==='fleet'?before.invitations:before.assignments).length,0);
   await inviter.getByLabel(space==='fleet'?'Телефон существующего личного аккаунта':'Телефон существующего аккаунта').fill(employee.phone);
   await inviter.getByLabel(space==='fleet'?'Рабочее назначение':'Должность').selectOption(role);
   const invite=inviter.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/invite'));
   await inviter.getByRole('button',{name:'Пригласить сотрудника'}).click();
   assert.equal((await invite).status(),200);
   for(const width of [390,1440]){
    const p=await pageFor(employee,width);
    await openFromMenu(p,space);
    if(width===390){
     const accept=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/accept'));
     await p.getByRole('button',{name:space==='fleet'?'Принять приглашение':'Принять назначение'}).click();
     assert.equal((await accept).status(),200);
    }
    await p.getByRole('heading',{name:new RegExp(heading)}).waitFor();
    await p.getByRole('heading',{name:detail,exact:true}).waitFor();
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'horizontal overflow '+space+':'+role+' '+width);
    await p.getByRole('link',{name:/В меню личного аккаунта/}).click();
    await p.waitForURL(base+'/#/menu');
    await openFromMenu(p,space);
    await p.getByRole('heading',{name:detail,exact:true}).waitFor();
    await p.context().close();
    console.log('PASS browser '+space+' '+role+' '+width+'px');
   }
   await inviter.reload();
   inviter.once('dialog',d=>void d.accept());
   const end=inviter.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/end'));
   await inviter.getByRole('button',{name:space==='fleet'?'Прекратить доступ':'Отозвать доступ',exact:false}).first().click();
   assert.equal((await end).status(),200);
   const p=await pageFor(employee,390);
   await p.goto(base+'/#/'+space+'-staff');
   await p.getByText(/Нет действующих назначений/).waitFor();
   assert.equal(await p.getByRole('heading',{name:detail,exact:true}).count(),0);
   await p.context().close();
   await inviter.context().close();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS stock server + real browser: five staff roles, invitation, personal menu, revocation');
 }
} finally{
 await browser?.close();
 await db.end();
}
