import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';

// Рембаза: карточка, проверка, запись клиента, ответ, статусы, «Машина готова → счёт», сверка, история машины.

let t: T;
let admin: { token: string; id: string };
let client: { token: string; id: string };
let base: { token: string; id: string };
let master: { token: string; id: string };
let vehicleId: string;
let centerId: string;
const today = () => new Date(t.clock.now().getTime() + 3 * 3600_000).toISOString().slice(0, 10);

before(async () => {
  t = await setup();
  admin = await t.login('+79990000001');
  client = await t.login('+79991112233');
  base = await t.login('+79995556677', 'service');
  master = await t.login('+79992223344', 'master');
  ok(await t.api('PUT', '/api/performer/profile', { kind: 'master', name: 'Иван', specialties: ['electric'], taxStatus: 'self_employed', inn: '780000000001' }, master.token));
  ok(await t.api('POST', `/api/admin/performers/${master.id}/verify`, { decision: 'approved' }, admin.token));
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, master.token));
  vehicleId = ok(await t.api('POST', '/api/vehicles', { brand: 'DAF', model: 'XF', year: 2016, plate: 'а482км178' }, client.token)).id;
});
after(() => t.close());

test('карточка сервиса: виден клиентам только после проверки', async () => {
  assert.equal((await t.api('PUT', '/api/base', { name: 'Ш' }, base.token)).status, 400);
  const c = ok(await t.api('PUT', '/api/base', {
    name: 'Шушары-Трак', address: 'Шушары, Московское ш., 50', lat: 59.8, lng: 30.38, brands: ['DAF', 'Scania'],
    staff: { electric: 'own', gearbox: 'invite', tires: 'none' }, conditions: ['parking', 'pit'], accepts: ['quick', 'long'],
  }, base.token));
  centerId = c.center.id;
  assert.equal(c.center.verification, 'pending');
  assert.equal(ok(await t.api('GET', '/api/services', undefined, client.token)).length, 0);
  ok(await t.api('POST', `/api/admin/services/${centerId}/verify`, { decision: 'approved' }, admin.token));
  const l = ok(await t.api('GET', '/api/services?lat=59.9&lng=30.3&brand=DAF', undefined, client.token));
  assert.equal(l.length, 1);
  assert.equal(l[0].knowsBrand, true);
  assert.ok(l[0].distanceKm > 5 && l[0].distanceKm < 20);
  assert.equal(ok(await t.api('GET', '/api/services?need=tires', undefined, client.token)).length, 0, 'шиномонтажа нет — не показываем');
  assert.equal(ok(await t.api('GET','/api/services?need=hydraulics',undefined,client.token)).length,0,'неизвестная специализация не совпадает');
  assert.equal(ok(await t.api('GET','/api/services?need=electric',undefined,client.token)).length,1,'своя работа');
  assert.equal(ok(await t.api('GET','/api/services?need=gearbox',undefined,client.token)).length,1,'приглашённый специалист');
  const closed = ok(await t.api('PUT', '/api/base', { closedDays: [today()] }, base.token));
  assert.equal(closed.center.closedToday, true);
  assert.equal((await t.api('POST', `/api/services/${centerId}/book`, { need: 'electric', day: today(), arrival: 'self' }, client.token)).status, 400, 'в закрытый день не записать');
  ok(await t.api('PUT', '/api/base', { closedDays: [] }, base.token));
});

test('public center detail exposes bounded closed dates without relaxing booking validation',async()=>{
  const day=(offset:number)=>new Date(t.clock.now().getTime()+3*3600_000+offset*86400_000).toISOString().slice(0,10);
  const tomorrow=day(1);
  ok(await t.api('PUT','/api/base',{closedDays:[day(-1),tomorrow,tomorrow,day(30),day(31)]},base.token));
  try{
    const c=ok(await t.api('GET','/api/services/'+centerId,undefined,client.token));
    assert.deepEqual(c.bookingClosedDays,[tomorrow,day(30)]);
    assert.equal(c.closedToday,false);
    assert.equal(c.closed_days,undefined);
    const list=ok(await t.api('GET','/api/services',undefined,client.token));
    assert.equal(list.find((s:any)=>s.id===centerId)?.bookingClosedDays,undefined);
    for(const date of [tomorrow,day(31)]){
      const res=await t.api('POST','/api/services/'+centerId+'/book',{vehicleId,need:'electric',day:date,arrival:'self'},client.token);
      assert.equal(res.status,400);
      assert.equal(res.body.error,'closed');
    }
  }finally{ok(await t.api('PUT','/api/base',{closedDays:[]},base.token));}
});

test('запись в СТО не сохраняет невозможное или неоднозначное время', async () => {
  const path='/api/services/'+centerId+'/book';
  const baseForm={vehicleId,need:'electric',day:today(),arrival:'self'};
  const before=ok(await t.api('GET','/api/bookings',undefined,client.token)).length;
  for(const time of ['25:61','24:00','12:60','7:05','14.00','утром']){
    const result=await t.api('POST',path,{...baseForm,time},client.token);
    assert.equal(result.status,400,time);
    assert.equal(result.body.error,'bad_time',time);
  }
  assert.equal(ok(await t.api('GET','/api/bookings',undefined,client.token)).length,before);
});

test('запись → уточнить → готовы принять → ремонт → готова → счёт → сверка и отзыв → история машины', async () => {
  const b = ok(await t.api('POST', `/api/services/${centerId}/book`, { vehicleId, need: 'electric', day: today(), time: ' 14:00 ', arrival: 'self', comment: 'Не горит свет прицепа' }, client.token));
  assert.equal(b.status, 'new');
  assert.equal(b.whenTime,'14:00');
  assert.equal(b.vehicle.plate, 'А482КМ178');
  const cab = ok(await t.api('GET', '/api/base', undefined, base.token));
  assert.equal(cab.groups.requests.length, 1);
  assert.equal((await t.api('POST', `/api/base/bookings/${b.id}/respond`, { action: 'accept' }, client.token)).status, 403, 'клиент не отвечает за сервис');

  ok(await t.api('POST', `/api/base/bookings/${b.id}/respond`, { action: 'clarify', q: 'Нужно подробнее о поломке' }, base.token));
  const mine = ok(await t.api('GET', '/api/bookings', undefined, client.token));
  assert.equal(mine[0].clarifyQ, 'Нужно подробнее о поломке');
  assert.equal(ok(await t.api('POST', `/api/bookings/${b.id}/answer`, { text: 'Габариты слева, после мойки' }, client.token)).status, 'new');

  const answered=ok(await t.api('GET',`/api/bookings/${b.id}`,undefined,client.token));
  assert.equal(answered.clarifyQ,'Нужно подробнее о поломке');
  assert.equal(answered.clientAnswer,'Габариты слева, после мойки');
  ok(await t.api('POST', `/api/base/bookings/${b.id}/respond`, { action: 'accept', time: '15:00' }, base.token));
  const visit=ok(await t.api('GET',`/api/bookings/${b.id}`,undefined,client.token));
  assert.equal(visit.acceptTime,'15:00');
  assert.equal(Number(visit.center.lat),59.8);
  assert.equal(Number(visit.center.lng),30.38);
  assert.equal((await t.api('POST', `/api/base/bookings/${b.id}/ready`, { works: ['Электрика'] }, base.token)).status, 409, 'готова — только после приезда');
  ok(await t.api('POST', `/api/base/bookings/${b.id}/status`, { status: 'arrived' }, base.token));
  ok(await t.api('POST', `/api/base/bookings/${b.id}/status`, { status: 'waiting_part' }, base.token));
  ok(await t.api('POST', `/api/base/bookings/${b.id}/note`, { text: 'Заказали разъём, будет в четверг' }, base.token));
  assert.equal(ok(await t.api('GET', `/api/bookings/${b.id}`, undefined, client.token)).notes.length, 0, 'заметки скрыты, пока сервис не откроет');
  ok(await t.api('POST', `/api/base/bookings/${b.id}/note`, { notesPublic: true }, base.token));
  const seen = ok(await t.api('GET', `/api/bookings/${b.id}`, undefined, client.token));
  assert.equal(seen.notes.length, 1);
  assert.equal(seen.statusName, 'Ждём запчасть');
  assert.equal(seen.commission, undefined, 'комиссию сервиса клиент не видит');
  assert.equal((await t.api('POST', `/api/bookings/${b.id}/cancel`, {}, client.token)).status, 409, 'машина в ремонте — отмена только через сервис');

  const card = ok(await t.api('GET', `/api/base/bookings/${b.id}/company`, undefined, base.token));
  assert.equal(card.park, 1);
  ok(await t.api('POST', `/api/base/bookings/${b.id}/ready`, { works: ['Электрика', 'Диагностика'] }, base.token));
  const inv = ok(await t.api('POST', `/api/base/bookings/${b.id}/invoice`, { amount: 1_200_000 }, base.token));
  // 5% от 12 000 ₽ = 600 ₽; потолок 5 000 ₽ — не достигнут
  assert.equal(inv.commission, 60_000);
  assert.equal(inv.payout, 1_140_000);
  assert.equal(inv.discount, 0, 'пришёл сам — без скидки');
  const clientBill = ok(await t.api('GET', `/api/bookings/${b.id}`, undefined, client.token));
  assert.equal(clientBill.clientFee, 60_000);
  assert.equal(clientBill.toPay, 1_260_000);
  assert.equal(inv.clientFee, undefined, 'СТО не получает данные клиентского сервисного сбора');
  assert.equal(inv.toPay, undefined, 'СТО не получает итог клиентского счёта');
  ok(await t.api('POST', `/api/bookings/${b.id}/confirm`, { agree: true, stars: 5, text: 'Быстро нашли место' }, client.token));

  const h = ok(await t.api('GET', `/api/vehicles/${vehicleId}/history`, undefined, client.token));
  const item = h.items.find((x: any) => x.kind === 'service');
  assert.equal(item.problem, 'Ремонт на рембазе');
  assert.match(item.performer_name, /Шушары-Трак/);
  assert.equal(item.status, 'completed');
  const c = ok(await t.api('GET', `/api/services/${centerId}`, undefined, client.token));
  assert.equal(c.rating, 5);
  assert.equal(c.reviews[0].text, 'Быстро нашли место');
});

test('по совету мастера: скидка клиенту из комиссии; «не согласен» — спор', async () => {
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', vehicleId, description: 'Стучит КПП' }, client.token)).order;
  ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, master.token));
  const l = ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, client.token));
  ok(await t.api('POST', `/api/orders/${o.id}/offers/${l.offers[0].id}/choose`, {}, client.token));
  assert.equal((await t.api('POST', `/api/orders/${o.id}/recommend-service`, { centerId }, master.token)).status, 409);
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'depart' }, master.token));
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'arrive' }, master.token));
  const v = ok(await t.api('POST', `/api/orders/${o.id}/recommend-service`, { centerId }, master.token));
  assert.equal(v.recommendedCenter.name, 'Шушары-Трак');

  const b = ok(await t.api('POST', `/api/services/${centerId}/book`, { vehicleId, need: 'gearbox', day: today(), arrival: 'tow', fromOrderId: o.id }, client.token));
  assert.equal(b.fromOrder, true);
  ok(await t.api('POST', `/api/base/bookings/${b.id}/respond`, { action: 'accept' }, base.token));
  ok(await t.api('POST', `/api/base/bookings/${b.id}/status`, { status: 'in_work' }, base.token));
  ok(await t.api('POST', `/api/base/bookings/${b.id}/ready`, { works: ['КПП'] }, base.token));
  const inv = ok(await t.api('POST', `/api/base/bookings/${b.id}/invoice`, { amount: 5_000_000 }, base.token));
  assert.equal(inv.discount, 50_000, 'скидка 1% от 50 000 ₽');
  assert.equal(inv.payout, 4_750_000, 'выручка сервиса — минус комиссия 5%, скидка клиенту из комиссии');
  assert.equal(inv.clientFee, undefined);
  assert.equal(ok(await t.api('GET', `/api/bookings/${b.id}`, undefined, client.token)).toPay, 5_200_000);
  assert.equal((await t.api('POST', `/api/bookings/${b.id}/confirm`, { agree: false }, client.token)).status, 400);
  assert.equal(ok(await t.api('POST', `/api/bookings/${b.id}/confirm`, { agree: false, why: 'Синхронизатор не меняли' }, client.token)).status, 'disputed');
  const tickets = ok(await t.api('GET', '/api/admin/support', undefined, admin.token));
  assert.ok(JSON.stringify(tickets).includes('Синхронизатор не меняли'));
});

test('комиссия рембазы: 5%, но не больше 5 000 ₽ за счёт', async () => {
  const fees = await t.app.settings.get('fees');
  assert.equal(fees.serviceCommissionPct, 5);
  assert.equal(Math.min(Math.round(30_000_000 * fees.serviceCommissionPct / 100), fees.serviceCommissionMax), 500_000, 'с 300 000 ₽ — 5 000 ₽, а не 15 000');
});

test('финансы рембазы: к выплате после сверки клиента, выплачено — после отметки админа', async () => {
  const m0 = ok(await t.api('GET', '/api/base/money', undefined, base.token));
  assert.ok(m0.summary.unpaid > 0, 'сверка работ не равна получению денег');
  assert.ok(m0.items.every((x: any) => x.payout === x.amount - x.commission));
  assert.equal(m0.summary.toPay, 0, 'до подтверждения оплаты новых счетов нет суммы к выплате');
  const due = ok(await t.api('GET', '/api/admin/service-payouts', undefined, admin.token));
  assert.ok(due.length >= 1);
  assert.equal((await t.api('POST', `/api/admin/bookings/${due[0].id}/paid`, {}, base.token)).status, 403, 'выплату отмечает только админ');
  assert.equal(due[0].payout_ready, false, 'нет подтверждения поступления оплаты клиента');
  assert.equal((await t.api('POST', `/api/admin/bookings/${due[0].id}/paid`, {}, admin.token)).status, 409,
    'не отправлять выплату по неоплаченному счёту');
  const total = due[0].amount + due[0].client_fee - due[0].discount;
  ok(await t.api('POST', `/api/admin/bookings/${due[0].id}/payment-events`, {
    kind:'receipt',amount:total,method:'invoice',reference:'TEST-BANK-'+due[0].number,
  }, admin.token));
  ok(await t.api('POST', `/api/admin/bookings/${due[0].id}/paid`, {reference:'TEST-PAYOUT-'+due[0].number}, admin.token));
  const m1 = ok(await t.api('GET', '/api/base/money', undefined, base.token));
  assert.equal(m1.summary.paid, due[0].payout);
  assert.equal(m1.summary.toPay, 0);
  assert.equal(m1.summary.unpaid, m0.summary.unpaid - due[0].payout);
  assert.equal((await t.api('GET', '/api/base/money', undefined, client.token)).status, 403);
});


test('СТО как этап SOS после эвакуации: связь есть, скидка по совету мастера не начисляется', async () => {
  const tow = ok(await t.api('POST', '/api/orders', {
    service: 'tow', isSos: true, zoneId: 'spb', vehicleId,
    description: 'Грузовик не на ходу, после эвакуации нужен ремонт',
    destination: 'Грузовой сервис в Санкт-Петербурге', cargo: 'tractor',
  }, client.token)).order;
  // Isolate the workshop continuation contract after delivery. The tow stage
  // has its own bill; workshop pricing must never be merged into the tow bid.
  await t.db.query(`update orders set status='completed', completed_at=now() where id=$1`, [tow.id]);
  // Intentionally omit vehicleId: the booking must still use the exact truck
  // from the completed tow, even if the customer skips the garage selector.
  const bookingBody = { need: 'electric', day: today(), arrival: 'tow', caseOrderId: tow.id };
  const b = ok(await t.api('POST', `/api/services/${centerId}/book`, bookingBody, client.token));
  assert.equal(b.vehicleId, vehicleId);
  assert.equal(b.vehicle.brand, 'DAF');
  assert.equal(b.caseRootId, tow.id);
  assert.equal(b.fromOrder, false, 'case continuation is NOT a master referral');
  assert.equal((await t.api('POST', `/api/services/${centerId}/book`, bookingBody, client.token)).body.error, 'continuation_exists');
  ok(await t.api('POST', `/api/base/bookings/${b.id}/respond`, { action: 'accept' }, base.token));
  ok(await t.api('POST', `/api/base/bookings/${b.id}/status`, { status: 'arrived' }, base.token));
  ok(await t.api('POST', `/api/base/bookings/${b.id}/ready`, { works: ['Электрика'] }, base.token));
  const inv = ok(await t.api('POST', `/api/base/bookings/${b.id}/invoice`, { amount: 2_000_000 }, base.token));
  assert.equal(inv.discount, 0, 'no referral discount without a recommendation');
  ok(await t.api('POST', `/api/bookings/${b.id}/confirm`, { agree: true, stars: 5 }, client.token));
  const view = ok(await t.api('GET', `/api/orders/${tow.id}`, undefined, client.token));
  assert.equal(view.caseSummary.multiStage, true);
  assert.equal(view.caseSummary.serviceBookings.length, 1);
  assert.equal(view.caseSummary.serviceBookings[0].confirmedTotal, 2_100_000);
  assert.equal(view.caseSummary.confirmedTotal, view.money.total + 2_100_000);
});

test('CAL-04: one ordinary booking and notification across concurrent retries with the same attempt',async()=>{
 const body={vehicleId,need:'electric',day:today(),time:'16:05',arrival:'self',comment:'Учебная заявка без дубля'};
 const key='1fb196b3-931f-46a1-b23c-d1a369ed16a1';
 const legacyPath='/api/services/'+centerId+'/book';
 const path=legacyPath+'-attempt';
 const req=async(method:string,path:string,token:string,key:string,input?:any)=>{
  const response=await fetch(t.base+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json','idempotency-key':key},body:input?JSON.stringify(input):undefined});
  return {status:response.status,body:await response.json()};
 };
 const before=ok(await t.api('GET','/api/bookings',undefined,client.token)).length;
 const inboxBefore=await t.db.one<{n:number}>('select count(*)::int as n from notifications where user_id=$1',[base.id]);
 assert.equal((await req('POST',legacyPath,client.token,key,body)).status,400);
 assert.equal((await t.api('POST',path,body,client.token)).status,400);
 assert.equal(ok(await t.api('GET','/api/bookings',undefined,client.token)).length,before);
 const [first,second]=await Promise.all([req('POST',path,client.token,key,body),req('POST',path,client.token,key,body)]);
 const firstBooking=ok(first);
 assert.equal(ok(second).id,firstBooking.id);
 assert.equal(ok(await t.api('GET','/api/bookings',undefined,client.token)).length,before+1);
 const inboxAfter=await t.db.one<{n:number}>('select count(*)::int as n from notifications where user_id=$1',[base.id]);
 assert.equal(inboxAfter!.n,inboxBefore!.n+1);
 const receipt=legacyPath+'-receipt';
 assert.equal(ok(await req('GET',receipt,client.token,key)).booking.id,firstBooking.id);
 const conflict=await req('POST',path,client.token,key,{...body,comment:'Намерение изменилось'});
 assert.equal(conflict.status,409);assert.equal(conflict.body.error,'booking_attempt_changed');
 const other=await t.login('+79991120021');
 assert.equal(ok(await req('GET',receipt,other.token,key)).booking,null);
 assert.notEqual(ok(await req('POST',path,client.token,'022b0efb-aa96-4ec1-9af7-eb7b07c0cd83',body)).id,firstBooking.id);
 const driver=await t.login('+79993330021');
 await t.db.query("update users set roles=array['driver']::text[],owner_id=$2 where id=$1",[driver.id,client.id]);
 await t.db.query('update vehicles set driver_id=$2 where id=$1',[vehicleId,driver.id]);
 try{
  const driverKey='fd8ec004-87cc-4988-af49-685984393fdc';
  const driven=ok(await req('POST',path,driver.token,driverKey,body));
  assert.equal(ok(await req('POST',path,driver.token,driverKey,body)).id,driven.id);
  await t.db.query('update vehicles set driver_id=null where id=$1',[vehicleId]);
  assert.equal((await req('GET',receipt,driver.token,driverKey)).status,403);
  assert.equal((await req('POST',path,driver.token,driverKey,body)).status,403);
 }finally{await t.db.query('update vehicles set driver_id=null where id=$1',[vehicleId]);}
});
