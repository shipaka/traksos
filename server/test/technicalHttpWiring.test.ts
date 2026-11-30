import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setup } from './helpers.ts';
import { TechnicalHttpMetrics } from '../src/services/technicalHttpMetrics.ts';

test('opt-in API response observer counts actual responses and excludes preflight/non-API traffic',async()=>{
  const t=await setup();
  const { createApp }=await import('../src/app.ts');
  let monotonic=0;
  const metrics=new TechnicalHttpMetrics({bucketMs:1000,windowBuckets:2,minResponses:1,
    durationBoundsMs:[10,50,100,1000]},()=>monotonic);
  const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now,technicalHttpMetrics:metrics});
  const server=http.createServer((req,res)=>void app.handle(req,res));
  try{
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    async function request(path:string,method='GET'){
      const r=await fetch(base+path,{method});await r.arrayBuffer();return r.status;
    }
    monotonic=1000;
    assert.equal(await request('/api/health'),200);
    assert.equal(await request('/api/no-such-route?secret=synthetic'),404);
    assert.equal(await request('/api/health','OPTIONS'),204);
    assert.equal(await request('/non-api'),404);
    // The default, uninstrumented app must not contribute to this collector.
    assert.equal((await t.api('GET','/api/health')).status,200);
    monotonic=2000;
    assert.equal(await request('/api/health'),200);
    monotonic=3000;
    const s=metrics.snapshot();
    assert.equal(s.completeWindow,true);
    assert.equal(s.completed,3);
    assert.equal(s.serverErrors,0);
    assert.equal(s.errorRate,0);
    assert.equal(s.abandoned,0);
    assert.equal(s.p95.state,'observed');
    assert.equal(JSON.stringify(s).includes('synthetic'),false);
  }finally{
    if(server.listening)await new Promise<void>(r=>server.close(()=>r()));
    await t.close();
  }
});
