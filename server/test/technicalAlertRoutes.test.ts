import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { TechnicalAlertStore } from '../src/services/technicalAlertStore.ts';

test('technical alert HTTP API is opt-in, admin-only and validates filters', async () => {
  const t = await setup();
  const { createApp } = await import('../src/app.ts');
  const app = createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now,technicalAlertMaxAgeMs:1000});
  const server = http.createServer((req,res)=>void app.handle(req,res));
  try {
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
    const base = 'http://127.0.0.1:'+(server.address() as AddressInfo).port;
    const admin = await t.login('+79990000001');
    const client = await t.login('+79990001112','client');
    const path = '/api/admin/technical-alerts';
    async function get(suffix:string,token?:string) {
      const response=await fetch(base+path+suffix,{headers:token?{authorization:'Bearer '+token}:{}});
      return {status:response.status,body:await response.json()};
    }
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,404);
    assert.equal((await get('')).status,401);
    assert.equal((await get('',client.token)).status,403);
    const id=randomUUID(), at=t.clock.now().getTime();
    await new TechnicalAlertStore(t.db).evaluate(id,'process_cpu_one_core_percent',
      {level:'critical',reason:'critical_sustained',observed:100,observedAtMs:at,threshold:90,sustainedForMs:1000},
      at,{recoveryForMs:2000,recoveryMaxGapMs:1000,reminderEveryMs:5000});
    const list=await get('?metric=process_cpu_one_core_percent&limit=1',admin.token);
    assert.equal(list.status,200);
    assert.equal(list.body.coverage,'registered_series_only');
    assert.equal(list.body.items[0].seriesId,id);
    assert.equal(list.body.items[0].health,'critical');
    for(const suffix of ['?limit=0','?limit=201','?limit=01','?limit=1&limit=2','?metric=wrong','?maxAgeMs=99999','?actorId='+admin.id])
      assert.equal((await get(suffix,admin.token)).status,400,suffix);
    assert.equal((await get('/invalid',admin.token)).status,400);
    assert.equal((await get('/'+randomUUID(),admin.token)).status,404);
    assert.equal((await get('/'+id+'?metric=process_cpu_one_core_percent',admin.token)).status,400);
    const detail=await get('/'+id,admin.token);
    assert.equal(detail.status,200);
    assert.equal(detail.body.notices[0].kind,'opened');
    t.clock.advance(2);
    assert.equal((await get('/'+id,admin.token)).body.series.health,'unknown');
    await t.db.query("UPDATE users SET roles=ARRAY['client']::text[] WHERE id=$1",[admin.id]);
    assert.equal((await get('/'+id,admin.token)).status,403);
  } finally {
    if(server.listening) await new Promise<void>(r=>server.close(()=>r()));
    await t.close();
  }
});
