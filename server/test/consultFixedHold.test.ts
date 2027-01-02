import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { SettingsService } from '../src/services/settings.ts';

test('резерв консультации совпадает с тарифом, откликом и чеком, включая повтор после смены цены', async () => {
  const t = await setup();
  try {
    const customer = await t.login('+79998884441');
    const worker = await t.login('+79998884442', 'master');
    const admin = await t.login('+79990000001');
    await t.app.settings.set('payments', { online: true, sendReceipts: true }, null);
    // Администратор меняет тариф в другом экземпляре приложения, с отдельным кэшем.
    const editor = new SettingsService(t.db);
    const setPrice = async (price:number) => {
      const consult = (await editor.get('pricing')).consult;
      await editor.set('pricing', { consult: { ...consult, price } }, null);
    };
    ok(await t.api('PUT','/api/performer/profile',{
      kind:'master',name:'Мастер',specialties:['electric'],brands:{},taxStatus:'self_employed',inn:'780000000001',
    },worker.token));
    ok(await t.api('POST','/api/admin/performers/'+worker.id+'/verify',{decision:'approved'},admin.token));
    ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},worker.token));
    const create = async (expectedConsultPrice:number, key='fixed-consult-replay-1') => {
      const response = await fetch(t.base+'/api/orders',{
        method:'POST', headers:{ 'content-type':'application/json', authorization:'Bearer '+customer.token,
          'idempotency-key':key },
        body:JSON.stringify({service:'consult',paymentMethod:'online',description:'Стартер щёлкает',expectedConsultPrice}),
      });
      return { status:response.status, body:await response.json() };
    };
    const shown = (await t.app.settings.get('pricing')).consult.price;
    for (const invalid of [0, -1, 70_000.5, Number.MAX_SAFE_INTEGER+1])
      assert.equal((await create(invalid)).status,400);
    // 810 ₽ не кратны шагу торга 50 ₽.
    await setPrice(81_000);
    const stale = await create(shown);
    assert.equal(stale.status,409);
    assert.equal(stale.body.error,'consult_price_changed');
    const updated=ok(await t.api('GET','/api/pricing?refresh=consult',undefined,customer.token));
    assert.equal(updated.consult.price,81_000);
    assert.equal((await t.db.query('select id from orders where client_id=$1',[customer.id])).length,0);
    assert.equal((await t.db.query('select id from payments')).length,0);
    assert.equal(t.payments.payments.size,0);
    const first = ok(await create(81_000)).order;
    assert.deepEqual(first.limits,{usual:81_000,floor:81_000,ceil:81_000});
    await setPrice(70_000);
    const replay = ok(await create(81_000)).order;
    assert.equal(replay.id,first.id);
    assert.deepEqual(replay.limits,first.limits);
    assert.equal((await create(70_000)).body.error,'idempotency_conflict');
    assert.equal((await create(81_000,'fixed-consult-new-key')).body.error,'consult_price_changed');
    assert.equal((await t.db.query('select id from orders where client_id=$1',[customer.id])).length,1);
    assert.equal(t.payments.payments.size,1);
    const card = ok(await t.api('GET','/api/admin/users/'+customer.id,undefined,admin.token));
    assert.equal(card.payments.length,1);
    assert.equal(card.payments[0].order_id,first.id);
    assert.equal(card.payments[0].service,'consult');
    assert.equal(card.payments[0].total,81_000);
    const intents = await t.db.query<any>(
      "select p.amount,p.client_fee,p.total,p.provider_payment_id,i.request from payments p join payment_create_intents i on i.payment_id=p.id where p.order_id=$1",
      [first.id]);
    assert.equal(intents.length,1);
    const pay = intents[0];
    assert.deepEqual([pay.amount,pay.client_fee,pay.total,pay.request.total,pay.request.capture],[81_000,0,81_000,81_000,false]);
    assert.match(pay.request.description,/консультация по телефону/);
    assert.equal(pay.request.receipt.items.length,1);
    assert.equal(pay.request.receipt.items[0].description,'Консультация по телефону');
    assert.equal(pay.request.receipt.items[0].amount.value,'810.00');
    ok(await t.api('POST','/api/dev/mock-pay/'+pay.provider_payment_id));
    const offerPath = '/api/orders/'+first.id+'/offers';
    assert.equal((await t.api('POST',offerPath,{price:80_000},worker.token)).body.error,'price_out_of_corridor');
    ok(await t.api('POST',offerPath,{},worker.token));
    const {offers} = ok(await t.api('GET',offerPath,undefined,customer.token));
    assert.equal(offers[0].price,81_000);
  } finally { await t.close(); }
});

test('выезд сохраняет потолок торга и отдельный сбор клиента',async()=>{
  const t=await setup();
  try {
    const client=await t.login('+79998884443');
    await t.app.settings.set('payments',{online:true,sendReceipts:true},null);
    const {order}=ok(await t.api('POST','/api/orders',{service:'electric',zoneId:'spb',paymentMethod:'online'},client.token));
    const pay=await t.db.one<any>('select p.amount,p.client_fee,p.total,i.request from payments p join payment_create_intents i on i.payment_id=p.id where p.order_id=$1',[order.id]);
    assert.ok(order.limits.ceil>order.estimate.callOut);
    assert.equal(pay.amount,order.limits.ceil);
    assert.ok(pay.client_fee>0);
    assert.equal(pay.total,pay.amount+pay.client_fee);
    assert.equal(pay.request.receipt.items[0].description,'Выезд мастера');
  } finally { await t.close(); }
});
