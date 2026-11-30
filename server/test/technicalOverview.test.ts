import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './helpers.ts';
import type { AuthUser } from '../src/http/router.ts';
import { TechnicalOverview } from '../src/services/technicalOverview.ts';
import { TechnicalHttpMetrics } from '../src/services/technicalHttpMetrics.ts';
import { TechnicalProviderMetrics } from '../src/services/technicalProviderMetrics.ts';

const actor=(id:string,roles=['admin']):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
const denied=(e:unknown)=>(e as {status?:number}).status===403;
test('technical overview separates measured local cohorts from unconfigured sources and never reports overall healthy',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    let clock=0;
    const http=new TechnicalHttpMetrics({bucketMs:1000,windowBuckets:2,minResponses:1,durationBoundsMs:[10,100]},()=>clock);
    const providers=new TechnicalProviderMetrics({bucketMs:1000,windowBuckets:2,minCalls:1,durationBoundsMs:[10,100]},()=>clock);
    clock=1000;
    http.record(5,503);
    providers.begin('sms_send')('completed');
    clock=3000;
    const overview=new TechnicalOverview(t.db,{maxAlertAgeMs:1000,alertLimit:10,http,providers,activeProviderOperations:['sms_send']});
    const r=await overview.read(actor(admin.id),3000);
    assert.equal(r.overallHealth,'unknown');
    assert.equal(r.coverage,'partial_sources_only');
    assert.equal(r.http.value?.errorRate,1);
    assert.equal(r.httpHistoryWriter.state,'not_configured');
    assert.equal(r.providers.find(p=>p.operation==='sms_send')?.value?.calls,1);
    assert.equal(r.providers.find(p=>p.operation==='payment_lookup')?.state,'not_configured');
    assert.equal(r.otherSources.queues,'unknown');
    assert.equal(r.alerts.items.length,0);
  }finally{await t.close();}
});
test('live ACL precedes local reads; failing configured source is unknown',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79990001112','client');
    let reads=0;
    const overview=new TechnicalOverview(t.db,{maxAlertAgeMs:1000,alertLimit:10,activeProviderOperations:[],
      http:{snapshot(){reads++;throw new Error('synthetic private failure');}}});
    await assert.rejects(overview.read(actor(client.id),1000),denied);
    assert.equal(reads,0);
    const r=await overview.read(actor(admin.id),1000);
    assert.deepEqual(r.http,{state:'unknown',value:null});
    assert.equal(reads,1);
    assert.equal(JSON.stringify(r).includes('synthetic private failure'),false);
    assert.throws(()=>new TechnicalOverview(t.db,{maxAlertAgeMs:1000,alertLimit:10,activeProviderOperations:['sms_send']}),RangeError);
  }finally{await t.close();}
});
