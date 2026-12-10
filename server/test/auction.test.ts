import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';
import { sortOffers, offerLimits } from '../src/domain/offers.ts';
import { defaultSettings as S } from '../src/domain/defaults.ts';

test('«Рекомендуем»: дешёвый новичок не обгоняет проверенного мастера, «Дешевле» — наоборот', () => {
  const lim = offerLimits(150_000, 0.85, 1.3);
  assert.deepEqual(lim, { usual: 150_000, floor: 130_000, ceil: 195_000 });
  const rows = [
    { id: 'cheap-newbie', price: 130_000, eta_minutes: 25, rating: null, rating_count: 0, completed: 0, brand_level: 'good' as const, distance_km: 10 },
    { id: 'pro', price: 165_000, eta_minutes: 30, rating: 4.9, rating_count: 40, completed: 60, brand_level: 'excellent' as const, distance_km: 14 },
    { id: 'weak-cheap', price: 130_000, eta_minutes: 20, rating: 3.4, rating_count: 12, completed: 15, brand_level: 'good' as const, distance_km: 6 },
  ];
  const w = S.dispatch.weights;
  assert.deepEqual(sortOffers(rows, 'recommended', lim, w).map((r) => r.id), ['pro', 'cheap-newbie', 'weak-cheap']);
  assert.deepEqual(sortOffers(rows, 'price', lim, w).map((r) => r.id), ['cheap-newbie', 'weak-cheap', 'pro']);
  assert.deepEqual(sortOffers(rows, 'eta', lim, w).map((r) => r.id), ['weak-cheap', 'cheap-newbie', 'pro']);
});

let t: T;
let admin: any, client: any, father: any, m1: any, m2: any, tow: any;

before(async () => {
  t = await setup();
  admin = await t.login('+79990000001');
  client = await t.login('+79991110000');
  father = await t.login('+79992220000', 'master');
  m1 = await t.login('+79993330001', 'master');
  m2 = await t.login('+79993330002', 'master');
  tow = await t.login('+79994440000', 'tow');
  const mk = async (u: any, body: any, lat: number) => {
    ok(await t.api('PUT', '/api/performer/profile', { name: body.name, kind: body.kind ?? 'master', specialties: ['electric'], ...body }, u.token));
    ok(await t.api('POST', `/api/admin/performers/${u.id}/verify`, { decision: 'approved' }, admin.token));
    ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, u.token));
    ok(await t.api('POST', '/api/performer/location', { lat, lng: 30.3 }, u.token));
  };
  await mk(father, { name: 'Отец' }, 59.9);
  await mk(m1, { name: 'Сергей' }, 59.95);
  await mk(m2, { name: 'Олег' }, 60.0);
  await mk(tow, { name: 'Эвакуатор Пётр', kind: 'tow', prepMinutes: 15 }, 59.9);
  ok(await t.api('POST', `/api/admin/performers/${father.id}/priority`, { isPriority: true }, admin.token));
});
after(() => t.close());

const kinds = (userId: string, type: string) => t.app.hub.log.filter((l) => l.userId === userId && l.event.type === type).map((l) => l.event.orderId);

test('SOS: таймер поиска не назначает мастера, клиент может выбрать после окна', async () => {
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', isSos: true, zoneId: 'spb', lat: 59.9, lng: 30.3 }, client.token)).order;
  assert.deepEqual(kinds(father.id, 'incoming_call').at(-1), o.id);
  t.clock.advance(31);
  await t.app.orders.tick(); // отец пропустил — общие торги
  assert.deepEqual(kinds(m1.id, 'auction').at(-1), o.id);
  assert.deepEqual(kinds(m2.id, 'auction').at(-1), o.id);
  const v = ok(await t.api('GET', `/api/orders/${o.id}`, undefined, client.token));
  assert.equal(v.auction, true);
  assert.equal(v.autoPick, false);
  assert.equal((await t.db.one<{auto_pick:boolean}>('select auto_pick from orders where id=$1',[o.id]))?.auto_pick,false);

  ok(await t.api('POST', `/api/orders/${o.id}/offers`, { price: 130_000 }, m2.token));
  ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, m1.token));
  const list = ok(await t.api('GET', `/api/orders/${o.id}/offers?sort=price`, undefined, client.token));
  assert.equal(list.offers.length, 2);
  assert.equal(list.offers[0].diffPct, -13);
  // Исполнитель видит только свой отклик
  assert.equal(ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, m1.token)).offers.length, 1);

  t.clock.advance(60);
  assert.equal(await t.app.auction.tick(), 0, 'до 90 секунд ждём выбора клиента');
  // A stale row from the previous release cannot reactivate automatic choice.
  await t.db.query('update orders set auto_pick=true where id=$1',[o.id]);
  t.clock.advance(31);
  assert.equal(await t.app.auction.tick(), 0);
  const after = ok(await t.api('GET', `/api/orders/${o.id}`, undefined, client.token));
  assert.equal(after.status, 'searching');
  assert.equal(after.autoPick,false,'legacy order details advertise manual choice');
  assert.equal(after.performer,null);
  assert.ok(!after.events.some((e: any) => e.type === 'offer_autopicked'));
  const current=ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, client.token));
  assert.equal(current.autoPick,false,'legacy offer list advertises manual choice');
  assert.equal(current.offers.length,2);
  assert.equal(ok(await t.api('GET','/api/performer/auctions',undefined,m1.token))
    .some((row:any)=>row.order_id===o.id&&row.auto_pick===false),true,'active offer is still accessible');
  await assert.rejects(t.app.auction.choose(null,o.id,list.offers[0].id),{code:'sos_client_choice_required'});
  // The timer is not a fabricated validity limit on these offers.
  ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, m1.token));
  const freshOffers=ok(await t.api('GET',`/api/orders/${o.id}/offers`,undefined,client.token));
  const reviewedRow=freshOffers.offers.find((offer:any)=>offer.id===list.offers[0].id);
  const reviewed={price:reviewedRow.price,hourPrice:reviewedRow.hour_price??null,etaMinutes:reviewedRow.eta_minutes,extras:{prepay:reviewedRow.extras?.prepay??null,weekendPct:reviewedRow.extras?.weekendPct??null,nightPct:reviewedRow.extras?.nightPct??null,waitRate:reviewedRow.extras?.waitRate??null}};
  await t.db.query("update performer_profiles set extras=coalesce(extras,'{}'::jsonb)||jsonb_build_object('nightPct',$2::int) where user_id=$1",[m2.id,reviewed.extras.nightPct===30?35:30]);
  const changed=await t.api('POST',`/api/orders/${o.id}/offers/${reviewedRow.id}/choose`,{reviewed},client.token);
  assert.equal(changed.status,409);assert.equal(changed.body.error,'offer_terms_changed');
  assert.equal((await t.db.one<{status:string}>('select status from orders where id=$1',[o.id]))?.status,'searching');
  const chosen=ok(await t.api('POST',`/api/orders/${o.id}/offers/${list.offers[0].id}/choose`,{},client.token));
  assert.equal(chosen.status,'accepted');
  assert.equal(chosen.performer.id,m2.id);
  assert.ok(chosen.events.some((e:any)=>e.type==='offer_chosen'));
  ok(await t.api('POST', `/api/orders/${o.id}/cancel`, { reason: 'Ошибся с заявкой' }, client.token));
});

test('обычная заявка: без откликов за 10 минут — «никто не взял»; с откликами ждём выбора', async () => {
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, father.token));
  const a = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb' }, client.token)).order;
  ok(await t.api('POST', `/api/orders/${a.id}/decline`, {}, father.token));
  const b = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb' }, client.token)).order;
  ok(await t.api('POST', `/api/orders/${b.id}/decline`, {}, father.token));
  ok(await t.api('POST', `/api/orders/${b.id}/offers`, {}, m1.token));
  t.clock.advance(11 * 60);
  await t.app.auction.tick();
  assert.equal(ok(await t.api('GET', `/api/orders/${a.id}`, undefined, client.token)).status, 'no_performer');
  assert.equal(ok(await t.api('GET', `/api/orders/${b.id}`, undefined, client.token)).status, 'searching');
  // Клиент выбирает позже — отклик ещё в силе
  const list = ok(await t.api('GET', `/api/orders/${b.id}/offers`, undefined, client.token));
  const chosen = ok(await t.api('POST', `/api/orders/${b.id}/offers/${list.offers[0].id}/choose`, {}, client.token));
  assert.equal(chosen.performer.id, m1.id);
  // Проигравших предупреждаем, второй раз выбрать нельзя
  assert.equal((await t.api('POST', `/api/orders/${b.id}/offers/${list.offers[0].id}/choose`, {}, client.token)).status, 409);
  ok(await t.api('POST', `/api/orders/${b.id}/cancel`, { reason: 'Ошибся с заявкой' }, client.token));
});

test('переключатель «Сначала нам» выключен — заявка сразу на торги, вместе со всеми', async () => {
  ok(await t.api('PUT', '/api/admin/settings/dispatch', { priorityFirst: false }, admin.token));
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, father.token));
  const before = kinds(father.id, 'incoming_call').length;
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb' }, client.token)).order;
  assert.equal(kinds(father.id, 'incoming_call').length, before, 'отдельного звонка «нам» нет');
  assert.deepEqual(kinds(father.id, 'auction').at(-1), o.id, 'но откликнуться можно наравне со всеми');
  assert.deepEqual(kinds(m1.id, 'auction').at(-1), o.id);
  ok(await t.api('POST', `/api/orders/${o.id}/cancel`, { reason: 'Ошибся с заявкой' }, client.token));
  ok(await t.api('PUT', '/api/admin/settings/dispatch', { priorityFirst: true }, admin.token));
});

test('bidding-only поиск: без откликов причина no_response; пустой retry не наследует старые приглашения', async () => {
  ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:false},admin.token));
  for(const u of [father,m1,m2])
    ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},u.token));
  try {
    const originalCalls=kinds(father.id,'incoming_call').length;
    const o=ok(await t.api('POST','/api/orders',{
      service:'electric',zoneId:'spb',
    },client.token)).order;
    assert.equal(kinds(father.id,'incoming_call').length,originalCalls,
      'bidding-only dispatch has no direct ringing invitation');
    const started=ok(await t.api('GET',`/api/orders/${o.id}`,undefined,client.token));
    const bidsStarted=started.events.filter((e:any)=>e.type==='auction_started');
    assert.ok(bidsStarted.some((e:any)=>Number(e.data?.candidates)>0),
      'server recorded actual bidding invitations; not an empty auction');
    t.clock.advance(11*60);
    await t.app.auction.tick();
    const failed=ok(await t.api('GET',`/api/orders/${o.id}`,undefined,client.token));
    assert.equal(failed.status,'no_performer');
    assert.equal(failed.absenceReason,'no_response',
      'bidding invitations without bids are a confirmed no-response, even without ringing');
    for(const u of [father,m1,m2])
      ok(await t.api('POST','/api/performer/line',{lineStatus:'offline'},u.token));
    const retried=ok(await t.api('POST',`/api/orders/${o.id}/retry`,{},client.token));
    assert.equal(retried.status,'no_performer');
    assert.equal(retried.absenceReason,'unknown',
      'a new empty attempt must not reuse immutable invitations before its retry event');
    const attempts=retried.events.filter((e:any)=>e.type==='auction_started');
    assert.ok(attempts.some((e:any)=>Number(e.data?.candidates)===0));
  } finally {
    ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:true},admin.token));
    for(const u of [father,m1,m2])
      ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},u.token));
  }
});

test('real offer → withdraw → expiry is not misreported as nobody responded; retries have separate evidence', async () => {
  ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:false},admin.token));
  for(const u of [father,m1,m2])
    ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},u.token));
  try {
    const order=ok(await t.api('POST','/api/orders',{
      service:'electric',zoneId:'spb',verifiedOnly:true,
    },client.token)).order;
    const id=order.id;
    for(const performer of [m1,m2]){
      const offer=await t.api('POST',`/api/orders/${id}/offers`,{},performer.token);
      assert.equal(offer.status,200,'real offer must enter the normal auction');
      assert.equal((await t.api('DELETE',`/api/orders/${id}/offers`,undefined,performer.token)).status,200);
      const visible=ok(await t.api('GET',`/api/orders/${id}/offers`,undefined,client.token));
      assert.ok(!visible.offers.some((x:any)=>x.status==='active'),
        'withdrawn bids are not active options');
      t.clock.advance(11*60);
      await t.app.auction.tick();
      const failed=ok(await t.api('GET',`/api/orders/${id}`,undefined,client.token));
      assert.equal(failed.status,'no_performer');
      assert.equal(failed.absenceReason,'offers_withdrawn',
        'real historical offer was made; never tell client nobody replied');
      const terminal=failed.events.filter((x:any)=>x.type==='no_performer');
      assert.equal(terminal.at(-1)?.data?.absenceReason,'offers_withdrawn');
      const offerEvents=failed.events.filter((x:any)=>x.type==='offer');
      assert.ok(offerEvents.length>=1);
      if(performer===m1){
        const retried=ok(await t.api('POST',`/api/orders/${id}/retry`,{},client.token));
        assert.equal(retried.status,'searching',
          'valid real candidates should be invited again on retry');
      }
    }
    // Last cycle: there were real invitations but NO new offer; a bid made
    // before the last retry cannot leak into this attempt's classification.
    const third=ok(await t.api('POST',`/api/orders/${id}/retry`,{},client.token));
    assert.equal(third.status,'searching');
    t.clock.advance(11*60);
    await t.app.auction.tick();
    const noNewOffer=ok(await t.api('GET',`/api/orders/${id}`,undefined,client.token));
    assert.equal(noNewOffer.status,'no_performer');
    assert.equal(noNewOffer.absenceReason,'no_response',
      'historical withdrawn offers cannot turn a later no-offer attempt into withdrawn');
  }finally{
    ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:true},admin.token));
  }
});

test('эвакуатор: торги с подачей «сборы + дорога», куда везти и что везём', async () => {
  const o = ok(await t.api('POST', '/api/orders', {
    service: 'tow', zoneId: 'kad30', address: 'Ленинградская область, КАД, 72-й км', destination: 'Шушары-Трак', cargo: 'coupling', loaded: 'loaded', driverOnSite: true,
  }, client.token)).order;
  assert.equal(o.destination, 'Шушары-Трак');
  assert.deepEqual(kinds(tow.id, 'auction').at(-1), o.id);
  assert.equal(kinds(m1.id, 'auction').includes(o.id), false, 'мастерам эвакуатор не приходит');
  const f = ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, tow.token));
  assert.ok(f.eta_minutes >= 15, 'подача включает 15 минут на сборы');
  assert.equal(f.hour_price, null);
  const list = ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, client.token));
  const v = ok(await t.api('POST', `/api/orders/${o.id}/offers/${list.offers[0].id}/choose`, {}, client.token));
  assert.equal(v.money.callOut, o.estimate.callOut);
});
