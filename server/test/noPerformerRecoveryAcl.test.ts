import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('restart drain never stores a terminal search notice for a deleted recipient', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const active = await t.login('+79996733711');
    const deleted = await t.login('+79996733712');
    const ids: { orderId: string; userId: string; eventId: string }[] = [];
    for (const user of [active, deleted]) {
      const order = ok(await t.api('POST', '/api/orders', { service: 'consult' }, user.token)).order;
      await t.db.query("update orders set status='no_performer' where id=$1", [order.id]);
      const event = await t.db.one<{id:string}>(
        "insert into order_events(order_id,actor_id,type,data) values($1,null,'no_performer','{}'::jsonb) returning id::text as id", [order.id]);
      assert.ok(event);
      await t.db.query("insert into order_no_performer_alerts(event_id,user_id,order_id) values($1::bigint,$2,$3)", [event.id,user.id,order.id]);
      ids.push({ orderId:order.id,userId:user.id,eventId:event.id });
    }
    await t.db.query('update users set deleted_at=now() where id=$1', [deleted.id]);
    await Promise.all([t.app.auction.flushPendingNoPerformerAlerts(),t.app.auction.flushPendingNoPerformerAlerts()]);
    await t.app.auction.flushPendingNoPerformerAlerts();
    for (const entry of ids) {
      const alert=await t.db.one<{outcome:string;handled_at:Date|null}>(
        'select outcome,handled_at from order_no_performer_alerts where event_id=$1::bigint and user_id=$2', [entry.eventId,entry.userId]);
      assert.equal(alert?.outcome,entry.userId===active.id?'stored':'obsolete');
      assert.ok(alert?.handled_at);
      const stored=await t.db.one<{count:number}>(
        "select count(*)::int as count from notifications where user_id=$1 and data->>'terminalEventId'=$2", [entry.userId,entry.eventId]);
      assert.equal(stored?.count,entry.userId===active.id?1:0);
      assert.equal((await t.db.one('select status from orders where id=$1',[entry.orderId]))?.status,'no_performer');
    }
  } finally { await t.close(); }
});
