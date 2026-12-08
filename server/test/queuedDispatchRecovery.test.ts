import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('persisted priority queue recovers once, preserves capacity and excludes ineligible workers', {timeout:90000},async()=>{
  const t=await setup();
  try{
    const customer=await t.login('+79996733801');
    const workers:{id:string;token:string}[]=[];
    for(const suffix of ['02','03','04','05','06']){
      const worker=await t.login('+799967338'+suffix,'master');
      workers.push(worker);
      ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},worker.token));
      await t.db.query("update performer_profiles set line_status='online' where user_id=$1",[worker.id]);
    }
    const [missed,blocked,far,first,second]=workers;
    await t.app.settings.set('dispatch',{parallel:1,radiusKm:20},null);
    await t.db.query("update performer_profiles set lat=59.94,lng=30.34 where user_id=any($1::uuid[])",[workers.map(w=>w.id)]);
    await t.db.query("update performer_profiles set lat=60.5 where user_id=$1",[far.id]);
    const order=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,zone_id,status,estimate,dispatch_started_at,lat,lng)
      values($1,$1,'consult','spb','searching',$2::jsonb,$3,59.94,30.34) returning id`,
      [customer.id,JSON.stringify({callOut:150000,zoneName:'Санкт-Петербург'}),t.clock.now()]);
    assert.ok(order);
    for(const [rank,worker] of workers.entries()){
      await t.db.query("insert into order_dispatch(order_id,performer_id,rank,status) values($1,$2,$3,$4)",
        [order.id,worker.id,rank,rank===0?'missed':'queued']);
    }
    await t.db.query("update users set status='blocked' where id=$1",[blocked.id]);
    const status=async(id:string)=>(await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2',[order.id,id]))?.status;
    const eventCount=async()=>Number((await t.db.one<{c:number}>(
      "select count(*)::int as c from order_events where order_id=$1 and type='ringing'",[order.id]))?.c??0);
    t.app.auction.start=async()=>{assert.fail('queue recovery must not start a fresh auction');};
    // A failed audit write must roll back the invitation transition.
    await t.db.exec(`create function fixture_fail_ring_event() returns trigger language plpgsql as $fixture$ begin
      if new.type='ringing' then raise exception 'fixture ring event failure'; end if;
      return new; end; $fixture$;
      create trigger fixture_fail_ring_event before insert on order_events for each row execute function fixture_fail_ring_event();`);
    try{
      await assert.rejects(t.app.orders.resumeQueuedDispatch(),/fixture ring event failure/);
      assert.equal(await status(first.id),'queued');
      assert.equal(await eventCount(),0);
    }finally{
      await t.db.exec('drop trigger fixture_fail_ring_event on order_events; drop function fixture_fail_ring_event();');
    }
    await Promise.all(Array.from({length:6},()=>t.app.orders.resumeQueuedDispatch()));
    await Promise.all(Array.from({length:6},()=>t.app.orders.ringNext(order.id)));
    assert.equal(await status(missed.id),'missed');
    assert.equal(await status(blocked.id),'queued');
    assert.equal(await status(far.id),'queued');
    assert.equal(await status(first.id),'ringing');
    assert.equal(await status(second.id),'queued');
    assert.equal(await eventCount(),1);
    assert.equal(t.app.hub.log.filter(x=>x.userId===first.id&&x.event.type==='incoming_call'&&x.event.orderId===order.id).length,1);
    // The next existing queue entry is recovered without a new order.
    await t.db.query("update order_dispatch set status='declined' where order_id=$1 and performer_id=$2",[order.id,first.id]);
    await Promise.all([t.app.orders.resumeQueuedDispatch(),t.app.orders.resumeQueuedDispatch()]);
    assert.equal(await status(second.id),'ringing');
    assert.equal(await eventCount(),2);
    // No eligible entries: recovery must not start a new auction.
    await t.db.query("update order_dispatch set status='missed' where order_id=$1 and performer_id=$2",[order.id,second.id]);
    await t.app.orders.resumeQueuedDispatch();
    assert.equal(await status(blocked.id),'queued');
    assert.equal(await eventCount(),2);
    assert.equal(await status(far.id),'queued');
    // Cancellation with stale queue rows never authorizes recovery.
    await t.db.query("update orders set status='cancelled' where id=$1",[order.id]);
    await t.db.query("update users set status='active' where id=$1",[blocked.id]);
    await t.app.orders.resumeQueuedDispatch();
    assert.equal(await status(blocked.id),'queued');
    assert.equal(await eventCount(),2);
    assert.equal(Number((await t.db.one<{c:number}>('select count(*)::int c from orders where client_id=$1',[customer.id]))?.c),1);
    for(const invalid of [0,101,NaN,1.5])await assert.rejects(t.app.orders.resumeQueuedDispatch(invalid),RangeError);
  }finally{await t.close();}
});
