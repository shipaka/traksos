import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { config } from '../server/src/config.ts';
import { createDb } from '../server/src/db/index.ts';
import { issueSandboxTicket, SANDBOX_LANDING } from '../server/src/services/sandboxTickets.ts';

const base = process.env.SANDBOX_BROWSER_BASE_URL;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base || '') || !config.sandboxInstance ||
  process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO !== 'true') throw new Error('Disposable localhost sandbox required');
const db = await createDb(config.databaseUrl);
const browser = await chromium.launch({executablePath:process.env.QA_CHROME, args:['--no-sandbox','--disable-dev-shm-usage']});
const users = {};
async function api(method, path, token, body) {
  const response = await fetch(base + path, { method, headers: {
    ...(token ? {authorization:'Bearer '+token} : {}),
    ...(body === undefined ? {} : {'content-type':'application/json'})
  }, body:body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(9000) });
  const result = await response.json();
  assert.ok(response.ok, method+' '+path+' '+response.status+' '+JSON.stringify(result));
  return result;
}
async function auth(role, mode, audience) {
  const {token} = await api('POST','/api/sandbox/exchange',null,{ticket:issueSandboxTicket(role,config.sandboxSharedSecret)});
  users[role] = {token,mode,me:await api('GET','/api/me',token)};
  for (const kind of ['privacy',audience]) {
    const doc = await api('GET','/api/offers/current/'+kind);
    if (doc?.id) await api('POST','/api/offers/'+doc.id+'/accept',token,{});
  }
}
async function page(role, width, run) {
  const c = await browser.newContext({viewport:{width,height:width===320?568:width===390?844:900},
    isMobile:width<900,hasTouch:width<900,locale:'ru-RU',serviceWorkers:'block'});
  try {
    await c.addInitScript(({token,mode}) => {
      localStorage.setItem('traksos.token',token);
      localStorage.setItem('traksos.mode',mode);
    }, {token:users[role].token,mode:users[role].mode});
    const p = await c.newPage();
    const errors=[];
    p.on('pageerror', e=>errors.push(e.message));
    p.setDefaultTimeout(7500);
    await p.goto(base + '/' + (role==='owner'?'#/':SANDBOX_LANDING[role]), {waitUntil:'domcontentloaded'});
    await p.locator('header.top .account-menu>summary').waitFor();
    const cookie=p.getByRole('button',{name:'Понятно',exact:true});
    if (await cookie.count()&&await cookie.first().isVisible()) await cookie.first().click();
    await p.evaluate(()=>window.scrollTo(0,0));
    await run(p);
    assert.deepEqual(errors, [], role+' JS errors');
    console.log(role, width, 'OK');
  } finally { await c.close(); }
}
const clientVehicle = async (role, column) => (await db.one(
  'select id from vehicles where '+column+'=$1 limit 1',[users[role].me.id])).id;
const create = async (role, vehicleId, service='electric') => (await api('POST','/api/orders',users[role].token,{
  service,isSos:false,address:'Учебный адрес Санкт-Петербург',regionId:'spb',zoneId:'spb',city:'Санкт-Петербург',
  lat:59.93,lng:30.36,night:false,paymentMethod:'online',description:'Учебная заявка проверки рабочего стола',
  vehicleId,tier:'eco',...(service==='tow'?{destination:'Учебная точка назначения',cargo:'tractor',loaded:'empty'}:{})
})).order;
const before = async (a,b) => assert.ok((await a.boundingBox()).y < (await b.boundingBox()).y);
const firstScreen = async control => {
  const pos=await control.evaluate(e=>{
    const r=e.getBoundingClientRect();
    const bar=document.querySelector('.tabbar');
    const end=innerWidth<900&&bar?.getClientRects().length ? Math.min(innerHeight,bar.getBoundingClientRect().top) : innerHeight;
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return { top:r.top,bottom:r.bottom,end,hit:hit?.className,clickable:r.top>=0&&r.bottom<=end&&!!hit&&e.contains(hit) };
  });
  assert.equal(pos.clickable,true,'priority action must fit the first screen and receive clicks '+JSON.stringify(pos));
};
try {
  for (const role of ['owner','driver','client','master','tow','service']) {
    await auth(role,['owner','driver','client'].includes(role)?'client':'performer',
      ['owner','driver','client'].includes(role)?'client':'performer');
  }
  await api('PUT','/api/fleet',users.owner.token,{mode:'approve'});
  const pending = await create('driver',await clientVehicle('driver','driver_id'));
  assert.equal(pending.status,'awaiting_owner');
  for (const role of ['driver','owner']) for (const width of [390,1440]) {
    await page(role,width,async p=>{
      const section=p.getByRole('region',{name:'Ждут подтверждения владельца'});
      const link=section.locator('a[href="#/order/'+pending.id+'"]');
      await link.waitFor();
      assert.match(await section.innerText(), /· 1/);
      assert.equal(await p.getByText('Активных заявок нет',{exact:true}).count(),0);
      if(role==='owner') assert.match(await section.innerText(),/принять решение/);
      else assert.match(await section.innerText(),/только после подтверждения/);
      await link.click();
      await p.waitForURL(base+'/#/order/'+pending.id);
      if(role==='owner') await p.getByRole('button',{name:'Подтвердить',exact:true}).waitFor();
      else await p.getByText('Ждёт подтверждения владельца',{exact:true}).last().waitFor();
    });
  }
  const car=await clientVehicle('client','owner_id');
  const repair=await create('client',car);
  const tow=await create('client',car,'tow');
  // Establish two synthetic already-accepted jobs, not an assignment/dispatch test.
  for (const [role,o] of [['master',repair],['tow',tow]]) {
    await db.query("update orders set performer_id=$1,status='accepted',accepted_at=now() where id=$2",[users[role].me.id,o.id]);
  }
  for(const width of [320,390]) await page('client',width,async p=>{
    const tiles=p.locator('.and19-services');
    const active=p.locator('.and19-main-order');
    await active.waitFor();
    await before(active,tiles);
    const currentLink=active.getByRole('link',{name:'Открыть заявку ›',exact:true});
    assert.ok(['#/order/'+repair.id,'#/order/'+tow.id].includes(await currentLink.getAttribute('href')),
      'priority action targets one of the two accepted training orders');
    await firstScreen(currentLink);
    const consult=tiles.getByRole('link',{name:'Консультация',exact:true});
    assert.equal(await consult.evaluate(e=>{
      const label=e.querySelector('.and19-service-label');
      const range=document.createRange(); range.selectNodeContents(label);
      return range.getClientRects().length;
    }),1);
    await consult.click();
    await p.waitForURL(base+'/#/new/consult');
  });
  await page('client',1440,async p=>{
    const action=p.locator('.desk-priority-action');
    await action.waitFor(); await before(action,p.locator('.approved-pc-case')); await firstScreen(action);
    await action.click(); await p.waitForURL(/#\/order\//);
  });
  for (const [role,job] of [['master',repair],['tow',tow]]) {
    for(const width of [390,1440]) await page(role,width,async p=>{
      const action=p.locator(width<900?'.work-mobile-primary':'.desk-priority-action');
      await action.waitFor();
      await firstScreen(action);
      if(width<900) {
        const nav=p.getByRole('navigation',{name:'Быстрые рабочие действия'});
        await before(action,nav);
        assert.equal(await nav.locator('.work-mobile-launcher-icon svg').count(),4);
      } else await before(action,p.locator('.approved-pc-case'));
      await action.click();
      await p.waitForURL(base+'/#/order/'+job.id);
    });
  }
  const center=await db.one('select id from service_centers where owner_id=$1 limit 1',[users.service.me.id]);
  const day=new Date(Date.now()+72*3600000).toISOString().slice(0,10);
  await api('POST','/api/services/'+center.id+'/book',users.client.token,
    {vehicleId:car,need:'electric',day,time:'12:00',arrival:'self',comment:'Учебная входящая заявка СТО'});
  await page('service',1440,async p=>{
    const action=p.getByRole('button',{name:'Требуют ответа · 1 →',exact:true});
    await action.waitFor();
    await firstScreen(action);
    await action.click();
    await p.getByText('Учебная входящая заявка СТО',{exact:false}).first().waitFor();
  });
} finally { await browser.close(); await db.close(); }
