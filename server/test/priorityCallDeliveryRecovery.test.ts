import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('priority delivery recovers never-attempted invitations without replaying ambiguous attempts', {timeout:90000},async()=>{
  const t=await setup();
  try{
    const client=await t.login('+79995773401');
    const worker=await t.login('+79995773402','master');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},worker.token));
    await t.db.query("update performer_profiles set line_status='online',missed_in_row=0 where user_id=$1",[worker.id]);
    const fixture=async(pending:boolean,until:Date,status='searching')=>{
      const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,zone_id,status,estimate,dispatch_started_at)
        values($1,$1,'consult','spb',$2,$3::jsonb,$4) returning id`,
        [client.id,status,JSON.stringify({callOut:150000,zoneName:'Санкт-Петербург'}),t.clock.now()]);
      assert.ok(o);
      const d=await t.db.one<{id:string}>(`insert into order_dispatch(order_id,performer_id,rank,status,ring_until,sent_at,priority_notify_pending)
        values($1,$2,1,'ringing',$3,$4,$5) returning id`,[o.id,worker.id,until,t.clock.now(),pending]);
      assert.ok(d);
      return {orderId:o.id,id:d.id};
    };
    const future=new Date(t.clock.now().getTime()+15000);
    const live=await fixture(true,future);
    const old=await fixture(false,future);
    const cancelled=await fixture(true,future,'cancelled');
    const expired=await fixture(true,new Date(t.clock.now().getTime()-1000));
    const marker=async(id:string)=>(await t.db.one<{priority_notify_pending:boolean}>('select priority_notify_pending from order_dispatch where id=$1',[id]))?.priority_notify_pending;
    const events=(id:string)=>t.app.hub.log.filter(x=>x.userId===worker.id&&x.event.type==='incoming_call'&&x.event.orderId===id).length;
    await Promise.all(Array.from({length:6},()=>t.app.orders.flushPendingPriorityCalls()));
    assert.equal(await marker(live.id),false);
    assert.equal(events(live.orderId),1);
    assert.equal(events(old.orderId)+events(cancelled.orderId)+events(expired.orderId),0);
    assert.equal(await marker(expired.id),true);
    const unknown=await fixture(true,future);
    const original=t.app.notifier.notify.bind(t.app.notifier);
    t.app.notifier.notify=async(...args:Parameters<typeof original>)=>{if(args[1].orderId===unknown.orderId)throw Error('fixture ambiguous transport');return original(...args);};
    try{await assert.rejects(t.app.orders.flushPendingPriorityCalls(),/fixture ambiguous transport/);}
    finally{t.app.notifier.notify=original;}
    assert.equal(await marker(unknown.id),false);
    await t.app.orders.flushPendingPriorityCalls();
    assert.equal(events(unknown.orderId),0);
    const blocked=await fixture(true,future);
    await t.db.query("update users set status='blocked' where id=$1",[worker.id]);
    await t.app.orders.flushPendingPriorityCalls();
    assert.equal(await marker(blocked.id),true);
    assert.equal(events(blocked.orderId),0);
    await t.db.query("update users set status='active' where id=$1",[worker.id]);
    const occupied=await fixture(true,future);
    const active=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,zone_id,status,performer_id,estimate)
      values($1,$1,'electric','spb','working',$2,$3::jsonb) returning id`,
      [client.id,worker.id,JSON.stringify({callOut:150000})]);
    assert.ok(active);
    await t.app.orders.flushPendingPriorityCalls();
    assert.equal(await marker(occupied.id),true);
    assert.equal(events(occupied.orderId),0,'active work prevents a new recovered call');
    await t.db.query("update orders set status='cancelled' where id=$1",[active.id]);
    await t.app.orders.flushPendingPriorityCalls();
    assert.equal(await marker(occupied.id),false);
    assert.equal(events(occupied.orderId),1);
    t.app.orders.ringNext=async()=>{};
    await t.app.orders.tick();
    const profile=await t.db.one<{missed_in_row:number}>('select missed_in_row from performer_profiles where user_id=$1',[worker.id]);
    assert.equal(profile?.missed_in_row,0,'never-attempted expired call must not penalize performer');
    assert.equal((await t.db.one('select status from order_dispatch where id=$1',[expired.id]))?.status,'missed');
    for(const invalid of [0,101,NaN,1.5])await assert.rejects(t.app.orders.flushPendingPriorityCalls(invalid),RangeError);
  }finally{await t.close();}
});
