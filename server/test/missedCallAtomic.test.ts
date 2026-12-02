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
    await t.db.exec(`create function fixture_fail_missed() returns trigger language plpgsql as $$ begin
      if new.missed_in_row > old.missed_in_row then raise exception 'fixture counter failure'; end if;
      return new; end $$;
      create trigger fixture_fail_missed before update on performer_profiles for each row execute function fixture_fail_missed();`);
    try {
      await assert.rejects(t.app.orders.tick(), /fixture counter failure/);
      assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2',[order.id,master.id]))?.status,'ringing');
      assert.equal((await t.db.one('select missed_in_row from performer_profiles where user_id=$1',[master.id]))?.missed_in_row,0);
    } finally {
      await t.db.exec('drop trigger fixture_fail_missed on performer_profiles; drop function fixture_fail_missed();');
    }
    const counts = await Promise.all([t.app.orders.tick(), t.app.orders.tick()]);
    assert.equal(counts.reduce((a,b)=>a+b,0),1);
    assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2',[order.id,master.id]))?.status,'missed');
    assert.equal((await t.db.one('select missed_in_row from performer_profiles where user_id=$1',[master.id]))?.missed_in_row,1);
  } finally { await t.close(); }
});
