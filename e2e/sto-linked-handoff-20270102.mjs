// Run from the repository root after npm run build. Use a disposable loopback PostgreSQL:
// STO_TEST_PORT=5432 node --import tsx e2e/sto-linked-handoff-20270102.mjs
// No caller-supplied database is reset. Only our own freshly created database is removed.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import pg from 'pg';
import {chromium} from 'playwright';
import {staticHandler} from '../server/src/http/static.ts';

const port=Number(process.env.STO_TEST_PORT);
assert.ok(Number.isInteger(port)&&port>0&&port<65536,'Set STO_TEST_PORT for a disposable local PostgreSQL instance');
const name='test_sto_'+randomBytes(12).toString('hex');
const cluster='postgres://postgres@127.0.0.1:'+port+'/';
Object.assign(process.env,{NODE_ENV:'test',TEST_DATABASE_URL:cluster+name,DATABASE_URL:cluster+name,
  APP_SECRET:randomBytes(32).toString('hex'),SMS_PROVIDER:'log',PUSH_PROVIDER:'log',PAYMENT_PROVIDER:'mock'});
const root=new pg.Client(cluster+'postgres');
const shots=process.env.QA_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
let created=false,t,server,browser;
const summary='Пропадает питание стартера. Проверить силовой кабель и клеммы под нагрузкой.';
const errors=[];
const shot=async(page,label)=>{
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),label+' overflow');
  if(shots)await page.screenshot({path:shots+'/'+label+'.png',animations:'disabled'});
};
await root.connect();
try{
  await root.query('create database '+name);
  created=true;
  const {setup,ok,TEST_DB}=await import('../server/test/helpers.ts');
  assert.equal(TEST_DB,cluster+name);
  t=await setup();
  t.clock.set(new Date().toISOString());
  const serve=staticHandler('web/dist');
  server=createServer((req,res)=>void(req.url.startsWith('/api/')?t.app.handle(req,res):serve(req,res)));
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const admin=await t.login('+79990000001');
  const owner=await t.login('+79996701001');
  const master=await t.login('+79996701002','master');
  const station=await t.login('+79996701003','service');
  const api=async(user,method,path,body)=>ok(await t.api(method,path,body,user.token));
  const post=(user,path,body={})=>api(user,'POST',path,body);
  await api(master,'PUT','/api/performer/profile',{kind:'master',name:'Учебный мастер',
    specialties:['electric'],taxStatus:'self_employed',inn:'780000000001'});
  await post(admin,'/api/admin/performers/'+master.id+'/verify',{decision:'approved'});
  await post(master,'/api/performer/line',{lineStatus:'online'});
  const {center}=await api(station,'PUT','/api/base',{name:'Учебная СТО',address:'Санкт-Петербург, учебный проезд',
    brands:['DAF'],staff:{electric:'own'},accepts:['quick'],lat:59.8,lng:30.38});
  await post(admin,'/api/admin/services/'+center.id+'/verify',{decision:'approved'});
  const vehicle=await post(owner,'/api/vehicles',{brand:'DAF',model:'XF',year:2016,plate:'А110КМ178'});
  const {order}=await post(owner,'/api/orders',{service:'electric',zoneId:'spb',vehicleId:vehicle.id,
    description:'На стоянке не работает стартер'});
  const path='/api/orders/'+order.id;
  await post(master,path+'/offers');
  const {offers}=await api(owner,'GET',path+'/offers');
  await post(owner,path+'/offers/'+offers[0].id+'/choose');
  for(const action of ['depart','arrive'])await post(master,path+'/step',{action});
  const payments=await t.db.query('select id from payments order by id');
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM,args:['--disable-dev-shm-usage']});
  const pageFor=async(user,mode,width)=>{
    const ctx=await browser.newContext({locale:'ru-RU',viewport:{width,height:width<600?844:900},
      serviceWorkers:'block',reducedMotion:'reduce'});
    await ctx.addInitScript(({token,mode})=>{
      localStorage.setItem('traksos.token',token);
      localStorage.setItem('traksos.mode',mode);
      localStorage.setItem('traksos.cookie','1');
    },{token:user.token,mode});
    await ctx.routeWebSocket('**/*',()=>{});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    const p=await ctx.newPage();
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(15000);
    return p;
  };
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  const worker=await pageFor(master,'performer',390);
  await worker.goto(base+'/#/order/'+order.id);
  const rec=worker.getByRole('region',{name:'Продолжение обращения'});
  await rec.getByLabel('Кого предложить клиенту').selectOption('sto');
  await rec.locator('textarea').fill(summary);
  await button(rec,'Предложить продолжение клиенту').click();
  await rec.getByText('Ожидает решения').waitFor();
  console.log('PASS proposal from the assigned master');
  const client=await pageFor(owner,'client',390);
  await client.goto(base+'/#/order/'+order.id);
  await client.getByText(summary,{exact:true}).waitFor();
  await button(client,'Согласовать поиск').click();
  const pick=client.getByRole('link',{name:'Выбрать СТО и оформить запись'});
  await pick.waitFor();
  assert.equal((await api(owner,'GET','/api/bookings')).length,0);
  await pick.scrollIntoViewIfNeeded();
  await shot(client,'01-approved');
  await pick.click();
  await button(client,'Электрика').click();
  await client.locator('a[href^="#/services/'+center.id+'?"]').click();
  await client.getByRole('link',{name:'Записаться',exact:true}).click();
  const handoff=client.getByText(summary,{exact:true});
  await handoff.waitFor();
  await handoff.scrollIntoViewIfNeeded();
  await shot(client,'02-form');
  await button(client,'Завтра').click();
  const send=button(client,'Отправить запрос');
  let writes=0,receipts=0,bookingId;
  const committed=Promise.withResolvers();
  client.on('request',req=>{
    if(req.method()==='POST'&&/\/book(?:-attempt)?$/.test(req.url()))writes++;
    if(req.method()==='GET'&&req.url().endsWith('/book-receipt'))receipts++;
  });
  // Drop only the response after the real backend has committed the request.
  await client.route(base+'/api/services/'+center.id+'/book-attempt',async r=>{
    try {
      const result=await r.fetch();
      assert.equal(result.status(),200);
      bookingId=(await result.json()).id;
      await r.abort('failed');
      committed.resolve();
    }catch(error){committed.reject(error);}
  });
  await Promise.all([send.click(),Promise.race([committed.promise,client.waitForTimeout(15000).then(()=>{
    throw new Error('Booking did not reach the protected endpoint');
  })])]);
  await button(client,'Проверить отправку').waitFor();
  assert.ok(bookingId);
  await shot(client,'03-retry');
  await button(client,'Проверить отправку').click();
  await client.waitForURL(base+'/#/booking/'+bookingId);
  await handoff.waitFor();
  await client.getByText('Из заявки №'+order.number+' · Учебный мастер',{exact:true}).waitFor();
  await handoff.scrollIntoViewIfNeeded();
  await shot(client,'04-receipt');
  assert.equal(writes,1);
  assert.equal(receipts,1);
  const bookings=await api(owner,'GET','/api/bookings');
  assert.equal(bookings.length,1);
  assert.equal(bookings[0].id,bookingId);
  assert.equal(bookings[0].caseRootId,order.id);
  assert.equal(bookings[0].fromOrder,false);
  assert.equal(bookings[0].vehicle.brand,'DAF');
  console.log('PASS one linked booking after connection loss and receipt lookup');
  const service=await pageFor(station,'service',1440);
  await service.goto(base+'/#/base/inbox');
  const note=service.getByText(summary,{exact:true});
  await note.waitFor();
  assert.equal(await service.getByText(/Из заявки №|Учебный мастер/).count(),0);
  await note.scrollIntoViewIfNeeded();
  await shot(service,'05-station');
  const detail=await api(station,'GET','/api/bookings/'+bookingId);
  assert.deepEqual(detail.handoff,{summary});
  assert.equal(detail.caseRootId,undefined);
  assert.equal(detail.fromOrderId,undefined);
  await button(service,'Готовы принять').click();
  await service.getByPlaceholder('например, 15:00').fill('13:40');
  const reply=service.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/'+bookingId+'/respond'));
  await button(service,'Отправить клиенту').click();
  assert.equal((await reply).status(),200);
  await client.reload();
  await handoff.waitFor();
  const accepted=await api(owner,'GET','/api/bookings/'+bookingId);
  assert.equal(accepted.status,'expected');
  assert.equal(accepted.acceptTime,'13:40');
  await client.getByText(/13:40/).first().waitFor();
  await shot(client,'06-expected');
  assert.deepEqual(await t.db.query('select id from payments order by id'),payments);
  assert.deepEqual(errors,[]);
  console.log('PASS station received the technical summary, replied and the client saw the agreed time. No new payments.');
}finally{
  await browser?.close();
  server?.close();
  await t?.close();
  if(created)await root.query('drop database '+name);
  await root.end();
}
