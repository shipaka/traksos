import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('performer list retains older accepted jobs independently of the 100-row history window', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const client = await t.login('+79996663801');
    const master = await t.login('+79996663802', 'master');
    const tow = await t.login('+79996663803', 'tow');
    const fixtures = [];
    for (const [worker, service] of [[master, 'electric'], [tow, 'tow']] as const) {
      const active = await t.db.one<{id:string}>(`
        insert into orders(client_id,created_by,performer_id,service,zone_id,status,created_at,accepted_at)
        values($1,$1,$2,$3,'spb','accepted','2026-10-01T10:00:00Z','2026-10-01T10:01:00Z')
        returning id`, [client.id,worker.id,service]);
      assert.ok(active);
      const history = await t.db.query<{id:string}>(`
        insert into orders(client_id,created_by,performer_id,service,zone_id,status,created_at,completed_at)
        select $1,$1,$2,$3,'spb','completed',
          '2026-10-02T10:00:00Z'::timestamptz + n * interval '1 minute',
          '2026-10-02T11:00:00Z'::timestamptz + n * interval '1 minute'
        from generate_series(1,103) as s(n) returning id`, [client.id,worker.id,service]);
      assert.equal(history.length,103);
      fixtures.push({worker,active:active.id});
    }
    const route = '/api/orders?as=performer';
    for (const {worker,active} of fixtures) {
      const rows = ok(await t.api('GET',route,undefined,worker.token));
      assert.equal(rows.length,101);
      assert.equal(rows.filter((o:any)=>o.status==='completed').length,100);
      assert.equal(rows.filter((o:any)=>o.status==='accepted').length,1);
      assert.ok(rows.every((o:any)=>o.performer_id===worker.id));
      assert.equal(rows[100].id,active,'old accepted job remains in the chronological list');
      assert.ok(rows.every((o:any)=>o.money && !('client_fee_pct' in o)));
      const accepted = ok(await t.api('GET',route+'&status=accepted',undefined,worker.token));
      assert.deepEqual(accepted.map((o:any)=>o.id),[active]);
      const completed = ok(await t.api('GET',route+'&status=completed',undefined,worker.token));
      assert.equal(completed.length,100);
      assert.deepEqual(rows.slice(0,100).map((o:any)=>o.id),completed.map((o:any)=>o.id));
      assert.equal((await t.api('GET','/api/orders/'+active,undefined,worker.token)).status,200);
    }
    const clientRows = ok(await t.api('GET','/api/orders',undefined,client.token));
    assert.equal(clientRows.length,100,'client list preserves its existing limit');
  } finally { await t.close(); }
});
