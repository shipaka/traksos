import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('GPS history is scoped to an en-route order and rejects impossible jumps', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const admin = await t.login('+79990000001');
    const client = await t.login('+79998886671');
    const worker = await t.login('+79998886672', 'master');
    ok(await t.api('PUT', '/api/performer/profile', {
      kind: 'master', name: 'GPS test specialist', specialties: ['electric'],
      taxStatus: 'self_employed', inn: '780000000557',
    }, worker.token));
    ok(await t.api('POST', `/api/admin/performers/${worker.id}/verify`,
      { decision: 'approved' }, admin.token));
    const initial=await t.db.one('select lat,lng,location_at,last_gps_capture_ms from performer_profiles where user_id=$1',[worker.id]);
    const off=ok(await t.api('POST','/api/performer/location',{lat:59.9343,lng:30.3351,sampledAt:Date.now()},worker.token));
    assert.equal(off.accepted,false,'new GPS contract must not accept off-line samples');
    assert.deepEqual(await t.db.one('select lat,lng,location_at,last_gps_capture_ms from performer_profiles where user_id=$1',[worker.id]),initial);
    ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, worker.token));
    await t.db.query('update performer_profiles set paused=true where user_id=$1',[worker.id]);
    const paused=ok(await t.api('POST','/api/performer/location',{lat:59.9343,lng:30.3351,sampledAt:Date.now()},worker.token));
    assert.equal(paused.accepted,false);
    assert.deepEqual(await t.db.one('select lat,lng,location_at,last_gps_capture_ms from performer_profiles where user_id=$1',[worker.id]),initial);
    await t.db.query('update performer_profiles set paused=false where user_id=$1',[worker.id]);
    // A location while idle is available for dispatch, but never becomes a
    // route-history entry for a future job.
    ok(await t.api('POST', '/api/performer/location',
      { lat: 59.9343, lng: 30.3351 }, worker.token));
    const created = ok(await t.api('POST', '/api/orders',
      { service: 'electric', zoneId: 'spb', paymentMethod: 'cash' }, client.token));
    const id = created.order.id;
    ok(await t.api('POST', `/api/orders/${id}/offers`, {}, worker.token));
    const bids = ok(await t.api('GET', `/api/orders/${id}/offers`, undefined, client.token));
    ok(await t.api('POST', `/api/orders/${id}/offers/${bids.offers[0].id}/choose`, {}, client.token));
    assert.equal((await t.db.query('select id from performer_route_samples where order_id=$1', [id])).length, 0);
    ok(await t.api('POST', `/api/orders/${id}/step`, { action: 'depart' }, worker.token));
    const beforeCapture=await t.db.one<any>('select lat,lng,location_at from performer_profiles where user_id=$1',[worker.id]);
    for(const sampledAt of [Date.now()-120_000,Date.now()+120_000]){
      const denied=ok(await t.api('POST','/api/performer/location',{lat:59.9344,lng:30.3352,sampledAt},worker.token));
      assert.equal(denied.accepted,false);
      assert.deepEqual(await t.db.one('select lat,lng,location_at from performer_profiles where user_id=$1',[worker.id]),beforeCapture);
      assert.equal((await t.db.query('select id from performer_route_samples where order_id=$1',[id])).length,0);
    }
    const captureAt=Date.now();
    const accepted = ok(await t.api('POST', '/api/performer/location',
      { lat: 59.9344, lng: 30.3352,sampledAt:captureAt }, worker.token));
    assert.equal(accepted.accepted,true);
    const received=await t.db.one<any>('select location_at from performer_profiles where user_id=$1',[worker.id]);
    assert.equal(accepted.receivedAt,new Date(received.location_at).toISOString());
    const duplicateReplies=await Promise.all(Array.from({length:6},()=>t.api('POST','/api/performer/location',
      {lat:59.93441,lng:30.33521,sampledAt:captureAt},worker.token)));
    assert.ok(duplicateReplies.every(reply=>ok(reply).accepted===false));
    const afterDuplicates=await t.db.one<any>('select lat,lng,location_at,last_gps_capture_ms from performer_profiles where user_id=$1',[worker.id]);
    assert.equal(Number(afterDuplicates.lat),59.9344);
    assert.equal(Number(afterDuplicates.lng),30.3352);
    assert.equal(new Date(afterDuplicates.location_at).toISOString(),accepted.receivedAt);
    assert.equal(Number(afterDuplicates.last_gps_capture_ms),captureAt);
    // Bursty but plausible updates still refresh the live location without
    // filling the durable GPS audit with near-duplicate samples.
    const burst = ok(await t.api('POST', '/api/performer/location',
      { lat: 59.934401, lng: 30.335201 }, worker.token));
    assert.notEqual(burst.accepted, false);
    const livePosition = await t.db.one<any>(
      'select lat,lng from performer_profiles where user_id=$1', [worker.id]);
    assert.equal(Number(livePosition.lat), 59.934401);
    assert.equal(Number(livePosition.lng), 30.335201);
    // Legacy writes are still accepted but may not reset the watermark.
    const legacyReplay=ok(await t.api('POST','/api/performer/location',
      {lat:59.9344,lng:30.3352,sampledAt:captureAt-1},worker.token));
    assert.equal(legacyReplay.accepted,false);
    const watermark=await t.db.one<any>('select last_gps_capture_ms,lat from performer_profiles where user_id=$1',[worker.id]);
    assert.equal(Number(watermark.last_gps_capture_ms),captureAt);
    assert.equal(Number(watermark.lat),59.934401);
    // Concurrent requests must not bypass the per-performer lock and create
    // multiple durable route samples inside one throttling window.
    const concurrent = await Promise.all(Array.from({ length: 8 }, () =>
      t.api('POST', '/api/performer/location',
        { lat: 59.934401, lng: 30.335201 }, worker.token)));
    assert.ok(concurrent.every(reply => reply.status === 200));
    assert.equal((await t.db.query(
      'select id from performer_route_samples where order_id=$1 and accepted=true', [id])).length, 1);
    const rejected = ok(await t.api('POST', '/api/performer/location',
      { lat: 55.7558, lng: 37.6173 }, worker.token));
    assert.equal(rejected.accepted, false);
    const points = await t.db.query<any>(
      'select lat,lng from performer_route_samples where order_id=$1 order by id', [id]);
    assert.equal(points.length, 1);
    assert.equal(Number(points[0].lat), 59.9344);
    // Route history must never leak to the client, performer, or anonymous users.
    const path = `/api/admin/orders/${id}/route`;
    assert.equal((await t.api('GET', path, undefined, client.token)).status, 403);
    assert.equal((await t.api('GET', path, undefined, worker.token)).status, 403);
    assert.equal((await t.api('GET', path)).status, 401);
    // Rejected telemetry must never appear in the admin's evidence timeline,
    // even if a legacy writer or an import leaves it in the table.
    await t.db.query(
      'insert into performer_route_samples(order_id,performer_id,lat,lng,accepted) values($1,$2,$3,$4,false)',
      [id, worker.id, 59.9350, 30.3360]);
    const adminRoute = ok(await t.api('GET', path, undefined, admin.token));
    assert.equal(adminRoute.orderId, id);
    assert.equal(adminRoute.points.length, 1);
    assert.equal(Number(adminRoute.points[0].lat), 59.9344);
    assert.equal(adminRoute.points[0].performer_id, worker.id);
    assert.equal(adminRoute.points[0].received_at != null, true);
    assert.equal((await t.api('GET', '/api/admin/orders/00000000-0000-0000-0000-000000000000/route',
      undefined, admin.token)).status, 404);
    // Advance the last persisted sample without waiting in real time: after
    // the 10-second cooldown, the next valid update must create a new sample.
    await t.db.query(
      `update performer_route_samples set received_at=now() - interval '11 seconds'
       where order_id=$1 and accepted=true`, [id]);
    const resumed = ok(await t.api('POST', '/api/performer/location',
      { lat: 59.934402, lng: 30.335202 }, worker.token));
    assert.notEqual(resumed.accepted, false);
    assert.equal((await t.db.query(
      'select id from performer_route_samples where order_id=$1 and accepted=true', [id])).length, 2);
    ok(await t.api('POST', `/api/orders/${id}/cancel`, { reason: 'Отмена' }, client.token));
    await t.api('POST', '/api/performer/location', { lat: 59.9345, lng: 30.3353 }, worker.token);
    assert.equal((await t.db.query('select id from performer_route_samples where order_id=$1 and accepted=true', [id])).length, 2);
    // Retention and response bounds are security guarantees, not merely UI limits.
    // Bulk insert avoids simulating 1000 individual GPS HTTP requests.
    await t.db.query(
      `insert into performer_route_samples(order_id,performer_id,lat,lng,received_at,accepted)
       select $1,$2,59.93,30.33,now() - (g || ' seconds')::interval,true
       from generate_series(1,1005) as g`,
      [id, worker.id]);
    await t.db.query(
      `insert into performer_route_samples(order_id,performer_id,lat,lng,received_at,accepted)
       values($1,$2,59.93,30.33,now() - interval '31 days',true)`,
      [id, worker.id]);
    const boundedRoute = ok(await t.api('GET', path, undefined, admin.token));
    assert.equal(boundedRoute.points.length, 1000);
    const times = boundedRoute.points.map((p: { received_at: string }) => Date.parse(p.received_at));
    assert.ok(times.every((time: number) => time >= Date.now() - 30 * 24 * 60 * 60 * 1000 - 5000));
    assert.ok(times.every((time: number, i: number) => i === 0 || time >= times[i - 1]));

  } finally { await t.close(); }
});
