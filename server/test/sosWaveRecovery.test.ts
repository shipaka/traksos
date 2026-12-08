import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('a committed SOS expansion resumes once after an interruption before the next wave starts', {timeout:60000}, async()=>{
  const stages=[{radiusKm:2,maxRoadEtaMinutes:45,waitSeconds:10},{radiusKm:25,maxRoadEtaMinutes:100,waitSeconds:10}];
  const t=await setup({verifiedRoadEta:async()=>60});
  try {
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996733721');
    const master=await t.login('+79996733722','master');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric'],prepMinutes:12},master.token));
    ok(await t.api('POST',`/api/admin/performers/${master.id}/verify`,{decision:'approved'},admin.token));
    ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},master.token));
    ok(await t.api('POST','/api/performer/location',{lat:60.055,lng:30.34},master.token));
    ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:false,sosProgressive:{enabled:true,stages}},admin.token));
    const order=ok(await t.api('POST','/api/orders',{service:'electric',isSos:true,regionId:'spb',zoneId:'spb',lat:59.94,lng:30.34,brand:'Scania',paymentMethod:'cash'},client.token)).order;
    t.clock.advance(11);
    const before=await t.db.one('select sos_dispatch_stage,auction_until from orders where id=$1',[order.id]);
    await t.db.exec(`create function fixture_fail_expansion() returns trigger language plpgsql as $fixture$ begin
      if new.type='search_expanded' then raise exception 'fixture expansion failure'; end if;
      return new; end; $fixture$;
      create trigger fixture_fail_expansion before insert on order_events for each row execute function fixture_fail_expansion();`);
    try {
      await assert.rejects(t.app.auction.tick(),/fixture expansion failure/);
      assert.deepEqual(await t.db.one('select sos_dispatch_stage,auction_until from orders where id=$1',[order.id]),before);
    } finally {
      await t.db.exec('drop trigger fixture_fail_expansion on order_events; drop function fixture_fail_expansion();');
    }
    const start=t.app.auction.start;
    t.app.auction.start=async()=>{throw new Error('injected interruption after expansion commit');};
    try { await assert.rejects(t.app.auction.tick(),/injected interruption/); }
    finally { t.app.auction.start=start; }
    const pending=await t.db.one('select status,sos_dispatch_stage,auction_until from orders where id=$1',[order.id]);
    assert.equal(pending?.status,'searching');
    assert.equal(Number(pending?.sos_dispatch_stage),1);
    assert.equal(pending?.auction_until,null);
    const events=()=>t.db.query("select id from order_events where order_id=$1 and type='search_expanded'",[order.id]);
    assert.equal((await events()).length,1);
    // Changed timing cannot silently restart an already committed wave.
    const changed=[stages[0],{...stages[1],waitSeconds:20}];
    ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:false,sosProgressive:{enabled:true,stages:changed}},admin.token));
    await t.app.auction.resumeExpandedWaves();
    assert.equal((await t.db.one('select auction_until from orders where id=$1',[order.id]))?.auction_until,null);
    assert.equal((await t.db.query('select id from order_dispatch where order_id=$1',[order.id])).length,0);
    // A changed earlier wave is also a different policy, even when the
    // pending wave itself is byte-identical.
    const changedEarlier=[{...stages[0],waitSeconds:20},stages[1]];
    ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:false,sosProgressive:{enabled:true,stages:changedEarlier}},admin.token));
    await t.app.auction.resumeExpandedWaves();
    assert.equal((await t.db.one('select auction_until from orders where id=$1',[order.id]))?.auction_until,null);
    assert.equal((await events()).length,1);
    ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:false,sosProgressive:{enabled:true,stages}},admin.token));
    await Promise.all([t.app.auction.resumeExpandedWaves(),t.app.auction.resumeExpandedWaves()]);
    await t.app.auction.resumeExpandedWaves();
    const resumed=await t.db.one('select status,auction_until from orders where id=$1',[order.id]);
    assert.equal(resumed?.status,'searching');
    assert.ok(resumed?.auction_until);
    const invitations=await t.db.query('select performer_id,status from order_dispatch where order_id=$1',[order.id]);
    assert.equal(invitations.length,1);
    assert.equal(invitations[0].performer_id,master.id);
    assert.equal(invitations[0].status,'bidding');
    assert.equal((await events()).length,1);
    assert.equal((await t.db.one('select count(*)::int as c from orders where client_id=$1',[client.id]))?.c,1);
  }finally{await t.close();}
});
