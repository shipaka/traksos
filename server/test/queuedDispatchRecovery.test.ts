import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('restart recovery continues persisted queued calls once, not a new search', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const customer = await t.login('+79996733801');
    const order = ok(await t.api('POST', '/api/orders', { service: 'consult' }, customer.token)).order;
    const missed = await t.login('+79996733802', 'master');
    const queued = await t.login('+79996733803', 'master');
    const now = t.clock.now();
    await t.db.query("update orders set status='searching',auction_until=null,dispatch_started_at=$2 where id=$1", [order.id, now]);
    await t.db.query('delete from order_dispatch where order_id=$1', [order.id]);
    await t.db.query("insert into order_dispatch(order_id,performer_id,rank,status,ring_until) values($1,$2,1,'missed',$4),($1,$3,2,'queued',null)",
      [order.id, missed.id, queued.id, new Date(now.getTime()-1000)]);
    const originalAuction = t.app.auction.start;
    t.app.auction.start = async () => { assert.fail('queued recovery must not start auction'); };
    try {
      const before = await t.db.one<{ count: number }>("select count(*)::int as count from order_events where order_id=$1 and type='ringing'", [order.id]);
      await Promise.all([t.app.orders.resumeQueuedDispatch(), t.app.orders.resumeQueuedDispatch()]);
      await t.app.orders.resumeQueuedDispatch();
      assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2', [order.id, missed.id]))?.status, 'missed');
      assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2', [order.id, queued.id]))?.status, 'ringing');
      assert.equal((await t.db.one<{ count: number }>("select count(*)::int as count from order_events where order_id=$1 and type='ringing'", [order.id]))?.count, (before?.count ?? 0) + 1);
      assert.equal((await t.db.one("select status from orders where id=$1", [order.id]))?.status, 'searching');
      assert.equal((await t.db.one("select count(*)::int as count from orders where client_id=$1", [customer.id]))?.count, 1);
      // A cancelled order must not restart, even if stale queue rows remain.
      await t.db.query("update orders set status='cancelled' where id=$1", [order.id]);
      await t.db.query("update order_dispatch set status='queued' where order_id=$1 and performer_id=$2", [order.id, queued.id]);
      await t.app.orders.resumeQueuedDispatch();
      assert.equal((await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2', [order.id, queued.id]))?.status, 'queued');
    } finally { t.app.auction.start = originalAuction; }
  } finally { await t.close(); }
});
