import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('performer list retains older accepted jobs independently of the 100-row history window', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const client = await t.login('+79996663801');
    const master = await t.login('+79996663802', 'master');
    const tow = await t.login('+79996663803', 'tow');
    const fixtures: {worker: typeof master; active: string}[] = [];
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
      const pageRoute='/api/performer/orders/page';
      const activePage=ok(await t.api('GET',pageRoute,undefined,worker.token));
      assert.deepEqual(activePage.items.map((o:any)=>o.id),[active]);
      assert.equal(activePage.hasNext,false);
      const pages:any[]=[];
      for(let page=1;page<=4;page++){
        const result=ok(await t.api('GET',pageRoute+'?view=history&page='+page,undefined,worker.token));
        assert.equal(result.page,page);
        assert.equal(result.pageSize,30);
        assert.equal(result.hasNext,page<4);
        assert.equal(result.items.length,page<4?30:13);
        pages.push(...result.items);
      }
      assert.equal(new Set(pages.map(o=>o.id)).size,103);
      assert.ok(pages.every(o=>o.status==='completed'&&o.performer_id===worker.id));
      assert.deepEqual(pages.slice(0,100).map(o=>o.id),completed.map((o:any)=>o.id));
      const oldest=pages[102];
      const search=ok(await t.api('GET',pageRoute+'?view=history&q='+oldest.number,undefined,worker.token));
      assert.deepEqual(search.items.map((o:any)=>o.id),[oldest.id]);
      assert.equal(search.hasNext,false);
      const foreign=fixtures.find(x=>x.worker.id!==worker.id);
      assert.ok(foreign);
      const foreignRow=await t.db.one<{number:number}>('select number from orders where id=$1',[foreign.active]);
      assert.ok(foreignRow);
      const hidden=ok(await t.api('GET',pageRoute+'?q='+foreignRow.number,undefined,worker.token));
      assert.deepEqual(hidden.items,[]);
      for(const query of ['page=0','page=100001','page=1&page=2','view=bad','q=-1','q=2147483648','performerId='+foreign.worker.id])
        assert.equal((await t.api('GET',pageRoute+'?'+query,undefined,worker.token)).status,400);

    }
    assert.equal((await t.api('GET','/api/performer/orders/page',undefined,client.token)).status,403);
    const clientRows = ok(await t.api('GET','/api/orders',undefined,client.token));
    // #825 deliberately limits only terminal history, not active client work.
    assert.equal(clientRows.length,102,'client retains both active orders plus 100 history rows');
    assert.equal(clientRows.filter((o:any)=>o.status==='completed').length,100);
    assert.deepEqual(clientRows.filter((o:any)=>o.status==='accepted').map((o:any)=>o.id).sort(),fixtures.map(f=>f.active).sort(),'client retains both older assigned orders');
    assert.ok(clientRows.every((o:any)=>['accepted','completed'].includes(o.status)));
  } finally { await t.close(); }
});
