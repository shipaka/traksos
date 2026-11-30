// #37/#227 — actual SOS routes and approved scene atlas on disposable local CI only.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const BASE = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:8080');
assert.ok(['127.0.0.1','localhost'].includes(BASE.hostname), 'local disposable server only');
const OUT = process.argv[2] ?? 'e2e/shots/sos-tiles';
await mkdir(OUT,{recursive:true});
const password = 'TrakSOS-Test-2026!';
async function api(path, body, token) {
  const response = await fetch(new URL(path,BASE),{
    method:body===undefined?'GET':'POST',redirect:'error',
    headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  assert.ok(response.ok,path+' returned '+response.status);
  return response.json();
}
let fixtures;
let expectedVehicle;
// Explicit opt-in only. The caller MUST use a disposable CI database and mock SMS.
if (process.env.SOS_CREATE_DISPOSABLE_FIXTURES === '1') {
  assert.equal(process.env.SMS_PROVIDER,'log','explicit log SMS configuration required in disposable test runner');
  assert.equal(process.env.NODE_ENV,'development','explicit nonproduction runner required');
  const health=await api('/api/health');
  assert.equal(health.db,true);
  assert.equal(health.sandbox,false,'not the shared sandbox instance');
  const ownerPhone='+79990000981',driverPhone='+79990000982';
  const {randomUUID}=await import('node:crypto');
  const pw='SyntheticA-'+randomUUID();
  async function register(phone,accountType) {
    const code=await api('/api/auth/code',{phone,accountType});
    assert.match(code.devCode??'',/^\d{4,6}$/,'mock SMS required');
    const account=await api('/api/auth/verify',{phone,code:code.devCode,accountType,password:pw,acceptOffers:true});
    assert.ok(account.token && account.user?.id);
    return account;
  }
  const owner=await register(ownerPhone,'owner');
  const driver=await register(driverPhone,'driver');
  const car=await api('/api/vehicles',{brand:'КАМАЗ',model:'5490',year:2020},owner.token);
  assert.ok(car.id);
  const assignment=await api('/api/vehicles/'+car.id+'/driver',{phone:driverPhone},owner.token);
  assert.equal(assignment.driverId,driver.user.id);
  const ownerCars=await api('/api/vehicles',undefined,owner.token);
  assert.equal(ownerCars.find(v=>v.id===car.id)?.driver_id,driver.user.id,'owner sees linked driver');
  expectedVehicle={id:car.id,owner:owner.user.id,driver:driver.user.id};
  fixtures=[['owner',ownerPhone,pw],['driver',driverPhone,pw]];
} else {
  fixtures=[
    ['owner',process.env.SOS_OWNER_PHONE??'+79991112233',process.env.SOS_OWNER_PASSWORD??password],
    ['driver',process.env.SOS_DRIVER_PHONE,process.env.SOS_DRIVER_PASSWORD??password],
  ];
  assert.ok(fixtures[1][1],'provide disposable driver credentials or explicitly enable mock fixture creation');
}
assert.notEqual(fixtures[0][1],fixtures[1][1]);
const roleFilter=process.env.SOS_BROWSER_ROLE??'both';
assert.ok(['both','owner','driver'].includes(roleFilter),'invalid browser role selector');
const browserFixtures=roleFilter==='both'?fixtures:fixtures.filter(([role])=>role===roleFilter);
assert.ok(browserFixtures.length);
const browser = await chromium.launch();
try {
  for (const [role, phone, pw] of browserFixtures) {
    const login = await fetch(new URL('/api/auth/login',BASE), {
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({phone,password:pw}),
    });
    assert.equal(login.status,200,role+' fixture login');
    const {token} = await login.json();
    assert.ok(token);
    const meResponse = await fetch(new URL('/api/me',BASE),{headers:{authorization:'Bearer '+token}});
    assert.equal(meResponse.status,200);
    const me = await meResponse.json();
    assert.ok(Array.isArray(me.roles),'actual account roles required');
    assert.ok(me.roles.includes('client') || me.roles.includes('driver'));
    assert.equal(Boolean(me.owner_id || me.roles.includes('driver')),role==='driver','actual owner/driver identity');
    if (expectedVehicle) {
      assert.equal(me.id,expectedVehicle[role]);
      if (role==='driver') assert.equal(me.owner_id,expectedVehicle.owner);
      const cars=await api('/api/vehicles',undefined,token);
      const assigned=cars.find(car=>car.id===expectedVehicle.id);
      assert.ok(assigned,'assigned vehicle visible to '+role);
      assert.equal(assigned.driver_id,expectedVehicle.driver);
    }
    for (const width of [390,1440]) {
      const context = await browser.newContext({viewport:{width,height:900},locale:'ru-RU'});
      try {
        await context.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');},token);
        const page = await context.newPage();
        const errors = [];
        const mutations = [];
        page.on('pageerror',e=>errors.push(e.message));
        page.on('request',r=>{
          if (['POST','PUT','PATCH','DELETE'].includes(r.method()) &&
              new URL(r.url()).pathname.match(/^\/api\/(orders|payments|service-requests)(\/|$)/))
            mutations.push(r.method()+' '+new URL(r.url()).pathname);
        });
        const sos = page.locator('.client-sos-directions');
        const choices = sos.getByRole('region',{name:'Направление помощи'});
        const selected = sos.locator('.client-sos-selected');
        const consultation = sos.getByRole('link',{name:/Консультация по телефону/});
        const directions = [['Выездной мастер','repair'],['Эвакуатор','tow'],['Грузовая СТО','service']];
        const pick = name => choices.getByRole('button',{name:new RegExp(name)});
        async function openSOS() {
          await page.goto(new URL('/#/sos',BASE).href);
          await choices.waitFor();
          assert.equal(await choices.getByRole('button').count(),3,'exactly three SOS choices');
          assert.equal(await consultation.count(),1,'consultation is separate');
          assert.equal(await choices.getByRole('link',{name:/Консультация/}).count(),0);
        }
        await openSOS();
        const positions=[];
        for (const [name,kind] of directions) {
          const tile=pick(name);
          await tile.waitFor({state:'visible'});
          const art=tile.locator('.tr-service-illustration--'+kind);
          assert.equal(await art.count(),1,name+' approved illustration');
          assert.equal(await art.getAttribute('aria-hidden'),'true');
          const visual=await art.evaluate(async el=>{
            const s=getComputedStyle(el), r=el.getBoundingClientRect();
            const m=s.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
            if (!m) throw Error('missing CSS atlas');
            const image=new Image();
            image.src=m[1];
            await image.decode();
            return {path:new URL(image.src).pathname,position:s.backgroundPosition,
              width:r.width,height:r.height,opacity:Number(s.opacity),pointer:s.pointerEvents,
              naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight};
          });
          assert.equal(visual.path,width>=900?'/traksos-service-scenes-desktop-hq.webp':'/traksos-service-scenes-shared.webp');
          assert.ok(visual.width>0 && visual.height>0 && visual.opacity>0 && visual.naturalWidth>0 && visual.naturalHeight>0);
          assert.equal(visual.pointer,'none','art must not intercept clicks');
          positions.push(visual.position);
        }
        assert.equal(new Set(positions).size,3,'distinct service crops');
        assert.ok(await pick('Эвакуатор').locator('svg').isVisible(),'visible tow symbol');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+3),'no horizontal page overflow');
        await page.screenshot({path:OUT+'/'+role+'-'+width+'.png',fullPage:true});
        // Select and change in place; no extra direction or accidental form.
        for (const [name] of directions) {
          await pick(name).click();
          await selected.getByRole('heading',{name,exact:true}).waitFor();
          assert.equal(await choices.count(),0,'other directions hidden');
          const selectedUrl=page.url();
          const historyLength=await page.evaluate(()=>history.length);
          await sos.getByRole('button',{name:'← Назад',exact:true}).click();
          await choices.waitFor();
          assert.equal(page.url(),selectedUrl,'Back returns to SOS directions without leaving');
          assert.equal(await page.evaluate(()=>history.length),historyLength,'local Back does not add history');
          assert.equal(await choices.getByRole('button').count(),3);
          assert.equal(await selected.count(),0);
          // Both established return controls work independently.
          await pick(name).click();
          await selected.getByRole('heading',{name,exact:true}).waitFor();
          await selected.getByRole('button',{name:'Изменить',exact:true}).click();
          await choices.waitFor();
        }
        await pick('Выездной мастер').click();
        assert.equal(await selected.locator('.client-sos-specialties a').count(),5);
        await selected.getByRole('link',{name:/Электрик/}).click();
        await page.waitForURL('**/#/new/electric?sos=light');
        await page.getByText('Регион местонахождения машины',{exact:false}).waitFor();
        await openSOS();
        await pick('Эвакуатор').click();
        await selected.getByRole('link',{name:/Оформить вызов эвакуатора/}).click();
        await page.waitForURL('**/#/new/tow?sos=accident');
        await page.getByText('Регион местонахождения машины',{exact:false}).waitFor();
        await openSOS();
        await pick('Грузовая СТО').click();
        await selected.getByRole('link',{name:/Выбрать СТО/}).click();
        await page.waitForURL('**/#/services');
        await sos.waitFor({state:'detached'});
        await page.getByRole('heading',{name:'Найти рембазу',exact:true}).last().waitFor();
        await page.getByText('Где машина',{exact:true}).last().waitFor();
        await openSOS();
        await consultation.click();
        await page.waitForURL('**/#/new/consult');
        await page.getByRole('heading',{name:'Консультация по телефону',exact:true}).last().waitFor();
        await page.getByText('Стоимость консультации',{exact:true}).waitFor();
        assert.deepEqual(mutations,[],'navigation must not create orders or initiate payments');
        assert.deepEqual(errors,[],'no uncaught browser errors');
      } finally {await context.close();}
    }
  }
  console.log('PASS: selected real SOS roles, approved assets and navigation at both widths');
} finally {await browser.close();}
