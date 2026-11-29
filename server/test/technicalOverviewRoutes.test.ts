import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setup } from './helpers.ts';
import { createApp } from '../src/app.ts';

test('technical overview HTTP endpoint is opt-in, admin only and read only',async()=>{
  const t=await setup();
  const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now,
    technicalOverview:{maxAlertAgeMs:1000,alertLimit:10,activeProviderOperations:[]}});
  const server=http.createServer((req,res)=>void app.handle(req,res));
  try{
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    const admin=await t.login('+79990000001');
    const client=await t.login('+79990001112','client');
    const path='/api/admin/technical-overview';
    async function request(suffix='',token?:string,method='GET'){
      const response=await fetch(base+path+suffix,{method,headers:token?{authorization:'Bearer '+token}:{}});
      return {status:response.status,body:await response.json()};
    }
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,404);
    assert.equal((await request()).status,401);
    assert.equal((await request('',client.token)).status,403);
    const r=await request('',admin.token);
    assert.equal(r.status,200);
    assert.equal(r.body.coverage,'partial_sources_only');
    assert.equal(r.body.overallHealth,'unknown');
    assert.equal(r.body.http.state,'not_configured');
    assert.equal(r.body.providers.length,5);
    assert.equal(r.body.otherSources.queues,'unknown');
    for(const suffix of ['?limit=1','?maxAgeMs=10000','?source=sms_send','?limit=1&limit=2'])
      assert.equal((await request(suffix,admin.token)).status,400);
    assert.equal((await request('',admin.token,'POST')).status,404);
    await t.db.query("UPDATE users SET roles=ARRAY['client']::text[] WHERE id=$1",[admin.id]);
    assert.equal((await request('',admin.token)).status,403);
  }finally{
    if(server.listening)await new Promise<void>(r=>server.close(()=>r()));
    await t.close();
  }
});
