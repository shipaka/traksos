import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('client, fleet owner and live driver retain active orders outside the archive window', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const client = await t.login('+79996663901');
    const owner = await t.login('+79996663902');
    const driver = await t.login('+79996663903','driver');
    const outsider = await t.login('+79996663904');
    const worker = await t.login('+79996663905','master');
    const vehicle = ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А901АА178'},owner.token));
    const fleet = ok(await t.api('GET','/api/fleet',undefined,owner.token));
    const qr = fleet.cars.find((v:any)=>v.id===vehicle.id)?.qrCode;
    assert.ok(qr);
    ok(await t.api('POST','/api/qr/'+qr+'/join',{},driver.token));
    const fixtures: {current:string;history:string[]}[] = [];
    for(const [payer,creator,vehicleId] of [[client,client,null],[owner,driver,vehicle.id]] as const) {
      const current = await t.db.one<{id:string}>(`
        insert into orders(client_id,created_by,vehicle_id,performer_id,service,zone_id,status,created_at,accepted_at)
        values($1,$2,$3,$4,'electric','spb','accepted','2026-10-01T10:00:00Z','2026-10-01T10:01:00Z')
        returning id`,[payer.id,creator.id,vehicleId,worker.id]);
      assert.ok(current);
      const old = await t.db.query<{id:string}>(`
        insert into orders(client_id,created_by,vehicle_id,performer_id,service,zone_id,status,created_at,completed_at)
        select $1,$2,$3,$4,'electric','spb','completed',
          '2026-10-02T10:00:00Z'::timestamptz+n*interval '1 minute',
          '2026-10-02T11:00:00Z'::timestamptz+n*interval '1 minute'
        from generate_series(1,103) s(n) returning id`,[payer.id,creator.id,vehicleId,worker.id]);
      assert.equal(old.length,103);
      // A much older order finally finished later; it stays inside the
      // hundred terminal rows without evicting any active appointment.
      await t.db.query("update orders set created_at='2026-09-01T10:00:00Z',completed_at='2026-10-12T10:00:00Z' where id=$1",[old[0].id]);
      fixtures.push({current:current.id,history:old.map(x=>x.id)});
    }
    const waiting = await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,zone_id,status,created_at)
      values($1,$2,$3,'electric','spb','awaiting_owner','2026-10-01T09:00:00Z') returning id`,
      [owner.id,driver.id,vehicle.id]);
    assert.ok(waiting);
    const ownerOnly = await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,zone_id,status,created_at)
      values($1,$1,$2,'electric','spb','searching','2026-10-01T08:00:00Z') returning id`,[owner.id,vehicle.id]);
    assert.ok(ownerOnly);
    for(const [viewer, fixture, extras] of [
      [client,fixtures[0],[]],
      [owner,fixtures[1],[waiting.id,ownerOnly.id]],
      [driver,fixtures[1],[waiting.id]]
    ] as const) {
      for(const path of ['/api/orders','/api/orders?as=client']) {
        const rows=ok(await t.api('GET',path,undefined,viewer.token));
        const active=rows.filter((o:any)=>o.status!=='completed');
        const completed=rows.filter((o:any)=>o.status==='completed');
        assert.equal(completed.length,100);
        assert.ok(completed.every((o:any)=>fixture.history.includes(o.id)));
        assert.ok(completed.some((o:any)=>o.id===fixture.history[0]));
        assert.deepEqual(new Set(active.map((o:any)=>o.id)),new Set([fixture.current,...extras]));
        assert.ok(rows.every((o:any)=>o.money && !('commission_pct_override' in o)));
      }
      const accepted=ok(await t.api('GET','/api/orders?status=accepted',undefined,viewer.token));
      assert.deepEqual(accepted.map((o:any)=>o.id),[fixture.current]);
      const completed=ok(await t.api('GET','/api/orders?status=completed',undefined,viewer.token));
      assert.equal(completed.length,100);
      assert.equal((await t.api('GET','/api/orders/'+fixture.current,undefined,viewer.token)).status,200);
    }
    assert.deepEqual(ok(await t.api('GET','/api/orders',undefined,outsider.token)),[]);
    ok(await t.api('POST','/api/fleet/vehicles/'+vehicle.id+'/new-qr',{},owner.token));
    assert.deepEqual(ok(await t.api('GET','/api/orders',undefined,driver.token)),[]);
    const still=ok(await t.api('GET','/api/orders',undefined,owner.token));
    assert.ok(still.some((o:any)=>o.id===waiting.id));
    assert.ok(still.some((o:any)=>o.id===fixtures[1].current));
  } finally { await t.close(); }
});
