import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import type { AuthUser } from '../src/http/router.ts';

test('persisted live invitations are recovered without replaying expired or cancelled calls', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const customer=await t.login('+79996733731');
    const master=await t.login('+79996733732','master');
    const other=await t.login('+79996733733','master');
    const now=t.clock.now();
    const later=new Date(now.getTime()+60_000);
    const earlier=new Date(now.getTime()-60_000);
    async function fixture(status:string,dispatch:string,until:Date,auction:Date|null,performer=master.id,auto=true){
      const row=await t.db.one<{id:string}>(
        "insert into orders(client_id,created_by,service,zone_id,status,dispatch_started_at,auction_until,auto_pick,estimate) values($1,$1,'consult','spb',$2,$3,$4,$5,$6::jsonb) returning id",
        [customer.id,status,now,auction,auto,JSON.stringify({callOut:150000})]);
      assert.ok(row);
      await t.db.query("insert into order_dispatch(order_id,performer_id,rank,status,ring_until,sent_at) values($1,$2,1,$3,$4,$5)",[row.id,performer,dispatch,until,now]);
      return row.id;
    }
    const live=await fixture('searching','ringing',later,null);
    await fixture('searching','ringing',earlier,null);
    await fixture('cancelled','ringing',later,null);
    await fixture('searching','ringing',later,later);
    await fixture('searching','ringing',later,null,other.id);
    const bidding=await fixture('searching','bidding',later,later);
    await fixture('searching','bidding',earlier,earlier);
    await fixture('searching','bidding',later,null);
    await fixture('cancelled','bidding',later,later);
    const ordinary=await fixture('searching','bidding',earlier,earlier,master.id,false);
    const actor={id:master.id,roles:['master'],status:'active'} as AuthUser;
    const calls=await t.app.orders.incoming(actor);
    assert.deepEqual(calls.map(r=>r.order_id),[live]);
    const auctions=await t.app.auction.open(actor);
    assert.deepEqual(new Set(auctions.map(r=>r.order_id)),new Set([bidding,ordinary]));
    assert.deepEqual((await t.app.orders.incoming(actor)).map(r=>r.order_id),[live]);
    await t.db.query("update users set status='blocked' where id=$1",[master.id]);
    assert.deepEqual(await t.app.orders.incoming(actor),[]);
    assert.deepEqual(await t.app.auction.open(actor),[]);
    await t.db.query("update users set status='active' where id=$1",[master.id]);
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[master.id]);
    assert.deepEqual(await t.app.orders.incoming(actor),[]);
    assert.deepEqual(await t.app.auction.open(actor),[]);
    await t.db.query("update users set roles=array['master']::text[],deleted_at=now() where id=$1",[master.id]);
    assert.deepEqual(await t.app.orders.incoming(actor),[]);
    assert.deepEqual(await t.app.auction.open(actor),[]);
    assert.equal((await t.db.one("select count(*)::int as c from order_dispatch where order_id=$1",[live]))?.c,1);
  }finally{await t.close();}
});
