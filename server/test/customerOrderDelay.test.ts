import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, ok } from './helpers.ts';
import { readCustomerOrderDelay } from '../src/services/customerOrderDelay.ts';
import { customerDelayNotice } from '../../web/src/orderDelayView.ts';

test('customer delay copy accepts only active, matching phase and safe reason codes', () => {
  const unknown = { trigger: 'performer_reported', advisory: { phase: 'arrival', state: 'unknown', reasons: [] } };
  const n = customerDelayNotice(unknown, 'en_route', 'electric');
  assert.ok(n?.details.includes('Исполнитель сообщил о задержке.'));
  assert.ok(n?.details.includes('Подтверждённая причина ожидания пока неизвестна'));
  assert.equal(customerDelayNotice(unknown, 'searching', 'electric'), null);
  assert.equal(customerDelayNotice(unknown, 'accepted', 'consult'), null);
  assert.equal(customerDelayNotice(unknown, 'arrived', 'electric'), null);
  const hostile = { trigger: 'control_interval', advisory: { phase: 'search', state: 'confirmed', reasons: ['private order 123'] } };
  assert.ok(!JSON.stringify(customerDelayNotice(hostile, 'searching', 'electric')).includes('private order'));
});

test('PG: current performer report, live scope, retry fence and existing SLA', async () => {
  const t = await setup({ orderDelayAdvisoryEnabled: true });
  try {
    const owner = await t.login('+79991118871');
    const master = await t.login('+79991118872','master');
    const stranger = await t.login('+79991118873');
    const driver = await t.login('+79991118874');
    await t.db.query("update users set roles=array['driver']::text[],owner_id=$2 where id=$1",[driver.id,owner.id]);
    const vehicle = (await t.db.one<{id:string}>(
      "insert into vehicles(owner_id,driver_id,brand) values($1,$2,'MAN') returning id",[owner.id,driver.id]))!.id;
    const now=t.clock.now(), then=new Date(now.getTime()-60_000);
    const id=(await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,vehicle_id,performer_id,service,zone_id,status,created_at,accepted_at)" +
      " values($1,$2,$3,$4,'electric','spb','accepted',$5,$5) returning id",
      [owner.id,driver.id,vehicle,master.id,then]))!.id;
    const path='/api/orders/'+id;
    assert.equal(ok(await t.api('GET',path,undefined,owner.token)).delayNotice,undefined);
    await t.db.query("insert into order_events(order_id,actor_id,type,data,created_at) values($1,$2,'late',$3,$4)",
      [id,master.id,JSON.stringify({minutes:15}),now]);
    const expected={trigger:'performer_reported',advisory:{phase:'arrival',state:'unknown',reasons:[]}};
    assert.deepEqual(ok(await t.api('GET',path,undefined,owner.token)).delayNotice,expected);
    assert.deepEqual(ok(await t.api('GET',path,undefined,driver.token)).delayNotice,expected);
    assert.equal(ok(await t.api('GET',path,undefined,master.token)).delayNotice,undefined);
    assert.equal((await t.api('GET',path,undefined,stranger.token)).status,403);
    await t.db.query('update vehicles set driver_id=null where id=$1',[vehicle]);
    assert.equal((await t.api('GET',path,undefined,driver.token)).status,403);
    const before = (await t.db.one<any>('select * from orders where id=$1',[id]))!;
    const ownerUser = (await t.db.one<any>('select * from users where id=$1',[owner.id]))!;
    await t.db.query("insert into order_events(order_id,type,data,created_at) values($1,'performer_dropped','{}',$2)",[id,now]);
    await t.db.query("update orders set status='searching',performer_id=null,accepted_at=null,dispatch_started_at=$2 where id=$1",[id,now]);
    assert.equal(await readCustomerOrderDelay(t.db,ownerUser,before,now),null);
    const current=(await t.db.one<any>('select * from orders where id=$1',[id]))!;
    assert.equal(await readCustomerOrderDelay(t.db,ownerUser,current,now),null);
    const overdue=new Date(now.getTime()+16*60_000);
    assert.deepEqual(await readCustomerOrderDelay(t.db,ownerUser,current,overdue),
      {trigger:'control_interval',advisory:{phase:'search',state:'unknown',reasons:[]}});
    await t.db.query("update orders set status='accepted',performer_id=$2,accepted_at=$3 where id=$1",[id,master.id,now]);
    const newAssignment=(await t.db.one<any>('select * from orders where id=$1',[id]))!;
    assert.equal(await readCustomerOrderDelay(t.db,ownerUser,newAssignment,now),null);
  } finally { await t.close(); }
});

test('PG: opt-in disabled by default even if a real late report exists', async () => {
  const t = await setup();
  try {
    const owner=await t.login('+79991118881');
    const master=await t.login('+79991118882','master');
    const now=t.clock.now();
    const id=(await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,performer_id,service,zone_id,status,created_at,accepted_at)" +
      " values($1,$1,$2,'electric','spb','accepted',$3,$3) returning id",[owner.id,master.id,now]))!.id;
    await t.db.query("insert into order_events(order_id,actor_id,type,data,created_at) values($1,$2,'late',$3,$4)",
      [id,master.id,JSON.stringify({minutes:15}),now]);
    assert.equal(ok(await t.api('GET','/api/orders/'+id,undefined,owner.token)).delayNotice,undefined);
  } finally { await t.close(); }
});

test('PG: a confirmed empty progressive wave is scoped, redacted and expires', async () => {
  const t=await setup({orderDelayAdvisoryEnabled:true});
  try {
    const owner=await t.login('+79991118891');
    const master=await t.login('+79991118892','master');
    const now=t.clock.now(), start=new Date(now.getTime()-2000), until=new Date(now.getTime()+30000);
    const id=(await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,service,zone_id,status,is_sos,estimate,created_at,dispatch_started_at,auction_until,sos_dispatch_stage)" +
      " values($1,$1,'electric','spb','searching',true,$2,$3,$3,$4,1) returning id",
      [owner.id,JSON.stringify({callOut:10000}),start,until]))!.id;
    const evidence={candidates:0,wave:2,delayConstraint:{
      attemptStartedAtMs:start.getTime(),observedAtMs:now.getTime()-1000,
      untilMs:until.getTime(),wave:2,reasons:['distance']}};
    await t.db.query("insert into order_events(order_id,type,data,created_at) values($1,'auction_started',$2,$3)",
      [id,JSON.stringify(evidence),now]);
    const path='/api/orders/'+id;
    const detail=ok(await t.api('GET',path,undefined,owner.token));
    assert.deepEqual(detail.delayNotice,{trigger:'search_constraints',advisory:{phase:'search',state:'confirmed',reasons:['distance']},validForMs:30000});
    assert.ok(!JSON.stringify(detail.events).includes('delayConstraint'));
    const snapshot=(await t.db.one<any>('select * from orders where id=$1',[id]))!;
    const ownerUser=(await t.db.one<any>('select * from users where id=$1',[owner.id]))!;
    assert.equal(await readCustomerOrderDelay(t.db,ownerUser,snapshot,until),null);
    await t.db.query("insert into order_dispatch(order_id,performer_id,rank,status) values($1,$2,100,'bidding')",[id,master.id]);
    assert.equal(await readCustomerOrderDelay(t.db,ownerUser,snapshot,now),null);
    await t.db.query("delete from order_dispatch where order_id=$1",[id]);
    await t.db.query("update orders set sos_dispatch_stage=2 where id=$1",[id]);
    assert.equal(await readCustomerOrderDelay(t.db,ownerUser,snapshot,now),null);
  } finally {await t.close();}
});
