import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('expired call and missed counter commit together even if counter write fails', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const customer = await t.login('+79996733701');
    const master = await t.login('+79996733702', 'master');
    // Login creates the account, not its performer profile. Use the real profile API.
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},master.token));
    const order = ok(await t.api('POST', '/api/orders', { service: 'consult' }, customer.token)).order;
    assert.ok(await t.db.one('select user_id from performer_profiles where user_id=$1', [master.id]));
    // Synthetic dispatch fixture: isolate the timeout transition from
    // ranking, provider payment and external notification transport.
    await t.db.query("update orders set status='searching',auction_until=null where id=$1", [order.id]);
    await t.db.query("update performer_profiles set line_status='online',missed_in_row=0 where user_id=$1", [master.id]);
    await t.db.query("insert into order_dispatch(order_id,performer_id,rank,status,ring_until) values($1,$2,1,'ringing',$3) on conflict(order_id,performer_id) do update set status='ringing',ring_until=excluded.ring_until",
      [order.id,master.id,new Date(t.clock.now().getTime()-1000)]);
    t.app.orders.ringNext = async () => {};
    await t.db.exec(`create function fixture_fail_missed() returns trigger language plpgsql as $fixture$ begin
      if new.missed_in_row > old.missed_in_row then raise exception 'fixture counter failure'; end if;
      return new; end; $fixture$;
      create trigger fixture_fail_missed before update on performer_profiles for each row execute function fixture_fail_missed();`);
    try {
      await assert.rejects(t.app.orders.tick(), /fixture counter failure/);
      assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2',[order.id,master.id]))?.status,'ringing');
      assert.equal((await t.db.one('select missed_in_row from performer_profiles where user_id=$1',[master.id]))?.missed_in_row,0);
    } finally {
      await t.db.exec('drop trigger fixture_fail_missed on performer_profiles; drop function fixture_fail_missed();');
    }
    await t.app.settings.set('dispatch',{missedToOffline:2},null);
    const counts = await Promise.all([t.app.orders.tick(), t.app.orders.tick()]);
    assert.equal(counts.reduce((a,b)=>a+b,0),1);
    assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2',[order.id,master.id]))?.status,'missed');
    assert.equal((await t.db.one('select missed_in_row from performer_profiles where user_id=$1',[master.id]))?.missed_in_row,1);

    // Another stale invitation must not take an already working master
    // offline even when the missed-call threshold is reached.
    await t.db.query("update performer_profiles set line_status='on_job' where user_id=$1",[master.id]);
    await t.db.query("update order_dispatch set status='ringing',ring_until=$3 where order_id=$1 and performer_id=$2",
      [order.id,master.id,new Date(t.clock.now().getTime()-1000)]);
    const before=t.app.hub.log.filter(l=>l.userId===master.id&&l.event.type==='line_status'&&l.event.lineStatus==='offline').length;
    assert.equal(await t.app.orders.tick(),1);
    const working=await t.db.one('select line_status,missed_in_row from performer_profiles where user_id=$1',[master.id]);
    assert.equal(working?.line_status,'on_job');
    assert.equal(working?.missed_in_row,2);
    assert.equal(t.app.hub.log.filter(l=>l.userId===master.id&&l.event.type==='line_status'&&l.event.lineStatus==='offline').length,before);
    // Conversely an actual online performer crossing the threshold is
    // removed once, including cancellation of remaining live invitations.
    await t.db.query("update performer_profiles set line_status='online',missed_in_row=1 where user_id=$1",[master.id]);
    await t.db.query("update order_dispatch set status='ringing',ring_until=$3 where order_id=$1 and performer_id=$2",
      [order.id,master.id,new Date(t.clock.now().getTime()-1000)]);
    const other=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,zone_id,status,estimate)
      values($1,$1,'consult','spb','searching',$2::jsonb) returning id`,[customer.id,JSON.stringify({callOut:150000})]);
    assert.ok(other);
    await t.db.query("insert into order_dispatch(order_id,performer_id,rank,status,ring_until) values($1,$2,1,'ringing',$3)",
      [other.id,master.id,new Date(t.clock.now().getTime()+60000)]);
    const last=await Promise.all([t.app.orders.tick(),t.app.orders.tick()]);
    assert.equal(last.reduce((a,b)=>a+b,0),1);
    const offline=await t.db.one('select line_status,missed_in_row from performer_profiles where user_id=$1',[master.id]);
    assert.equal(offline?.line_status,'offline');
    assert.equal(offline?.missed_in_row,2);
    assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2',[other.id,master.id]))?.status,'cancelled');
    assert.equal(t.app.hub.log.filter(l=>l.userId===master.id&&l.event.type==='line_status'&&l.event.lineStatus==='offline').length,before+1);
  } finally { await t.close(); }
});
