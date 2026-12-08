import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('auction notification recovery retains original deadline and does not replay uncertain sends', {timeout:90000},async()=>{
  const t=await setup();
  try{
    const client=await t.login('+79995773501');
    const worker=await t.login('+79995773502','master');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},worker.token));
    await t.db.query("update performer_profiles set line_status='online' where user_id=$1",[worker.id]);
    const now=t.clock.now(),deadline=new Date(now.getTime()+60000),short=new Date(now.getTime()+15000);
    const fixture=async(pending:Date|null,status='searching',auctionUntil=deadline,dispatchUntil=auctionUntil)=>{
      const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,zone_id,status,estimate,dispatch_started_at,auction_until,auto_pick)
        values($1,$1,'consult','spb',$2,$3::jsonb,$4,$5,false) returning id`,
        [client.id,status,JSON.stringify({callOut:150000,zoneName:'Санкт-Петербург'}),now,auctionUntil]);
      assert.ok(o);
      const d=await t.db.one<{id:string}>(`insert into order_dispatch(order_id,performer_id,rank,status,ring_until,sent_at,auction_notify_until)
        values($1,$2,1,'bidding',$3,$4,$5) returning id`,[o.id,worker.id,dispatchUntil,now,pending]);
      assert.ok(d);
      return {orderId:o.id,id:d.id};
    };
    const live=await fixture(short),legacy=await fixture(null),cancelled=await fixture(short,'cancelled');
    const expired=await fixture(new Date(now.getTime()-1000));
    const stale=await fixture(short,'searching',deadline,new Date(deadline.getTime()-1000));
    const marker=async(id:string)=>(await t.db.one<{auction_notify_until:Date|null}>('select auction_notify_until from order_dispatch where id=$1',[id]))?.auction_notify_until;
    const events=(id:string)=>t.app.hub.log.filter(x=>x.userId===worker.id&&x.event.type==='auction'&&x.event.orderId===id);
    const calls: {ringUntil:string;ttlSeconds:number|undefined}[]=[];
    const original=t.app.notifier.notify.bind(t.app.notifier);
    t.app.notifier.notify=async(...args:Parameters<typeof original>)=>{
      if(args[1].orderId===live.orderId)calls.push({ringUntil:args[2].data.ringUntil,ttlSeconds:args[2].ttlSeconds});
      return original(...args);
    };
    try{
      t.clock.advance(5);
      await Promise.all(Array.from({length:6},()=>t.app.auction.flushPendingAuctionCalls()));
      assert.equal(await marker(live.id),null);
      assert.equal(events(live.orderId).length,1);
      assert.deepEqual(calls,[{ringUntil:short.toISOString(),ttlSeconds:10}]);
      for(const row of [legacy,cancelled,expired,stale])assert.equal(events(row.orderId).length,0);
      assert.ok(await marker(expired.id));
      const unknown=await fixture(short);
      t.app.notifier.notify=async(...args:Parameters<typeof original>)=>{if(args[1].orderId===unknown.orderId)throw Error('fixture ambiguous auction transport');return original(...args);};
      await assert.rejects(t.app.auction.flushPendingAuctionCalls(),/fixture ambiguous auction transport/);
      assert.equal(await marker(unknown.id),null);
      await t.app.auction.flushPendingAuctionCalls();
      assert.equal(events(unknown.orderId).length,0);
      const blocked=await fixture(short);
      await t.db.query("update users set status='blocked' where id=$1",[worker.id]);
      await t.app.auction.flushPendingAuctionCalls();
      assert.ok(await marker(blocked.id));
      assert.equal(events(blocked.orderId).length,0);
      await t.db.query("update users set status='active' where id=$1",[worker.id]);
      t.clock.advance(11);
      await t.app.auction.flushPendingAuctionCalls();
      assert.equal(events(blocked.orderId).length,0);
      assert.equal((await t.db.one('select status from order_dispatch where id=$1',[blocked.id]))?.status,'bidding','short call expiry does not end ordinary bidding');
      for(const invalid of [0,101,NaN,1.5])await assert.rejects(t.app.auction.flushPendingAuctionCalls(invalid),RangeError);
    }finally{t.app.notifier.notify=original;}
  }finally{await t.close();}
});
