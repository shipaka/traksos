import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { TechnicalHttpMetrics, type HttpMetricPolicy } from '../src/services/technicalHttpMetrics.ts';

const policy:HttpMetricPolicy={bucketMs:1000,windowBuckets:2,minResponses:10,durationBoundsMs:[10,50,100,1000]};
function harness(){
  let at=0;
  const metrics=new TechnicalHttpMetrics(policy,()=>at);
  return {metrics,set:(v:number)=>{at=v;}};
}
test('bounded histogram reports percentile bucket upper bounds and 5xx fraction',()=>{
  const h=harness();h.set(1000);
  for(let i=0;i<95;i++)h.metrics.record(8, i<5?503:200);
  h.set(2000);
  for(let i=0;i<3;i++)h.metrics.record(45,200);
  for(let i=0;i<2;i++)h.metrics.record(1500,200);
  h.metrics.record(120,null);
  h.set(3000);
  const s=h.metrics.snapshot();
  assert.equal(s.completeWindow,true);
  assert.equal(s.completed,100);
  assert.equal(s.serverErrors,5);
  assert.equal(s.abandoned,1);
  assert.equal(s.errorRate,0.05);
  assert.deepEqual(s.p95,{upperBoundMs:10,state:'observed'});
  assert.deepEqual(s.p99,{upperBoundMs:null,state:'overflow'});
  assert.equal(s.windowMs,2000);
});
test('partial startup and no traffic are not healthy measurements; current bucket excluded',()=>{
  const h=harness();
  h.metrics.record(1,200);
  h.set(1000);h.metrics.record(1,200);
  assert.equal(h.metrics.snapshot().completeWindow,false);
  h.set(3000);h.metrics.record(1,503);
  const s=h.metrics.snapshot();
  assert.equal(s.completed,1);
  assert.equal(s.serverErrors,0);
  assert.equal(s.errorRate,null);
  assert.deepEqual(s.p95,{upperBoundMs:null,state:'insufficient'});
  h.set(6000);
  const empty=h.metrics.snapshot();
  assert.equal(empty.completeWindow,true);
  assert.equal(empty.completed,0);
  assert.equal(empty.errorRate,null);
  assert.equal(empty.p99.state,'insufficient');
});
test('response observer distinguishes finish from abandoned close and counts exactly once',()=>{
  const h=harness();
  const response=()=>Object.assign(new EventEmitter(),{statusCode:200,writableFinished:false});
  h.set(1000);
  const a=response();
  h.metrics.observeResponse(a);
  h.set(1010);a.statusCode=502;a.writableFinished=true;a.emit('finish');a.emit('close');
  const b=response();h.metrics.observeResponse(b);
  h.set(1020);b.emit('close');b.emit('finish');
  const c=response();h.metrics.observeResponse(c);
  h.set(1030);c.writableFinished=true;c.emit('close');c.emit('finish');
  h.set(3000);
  const s=h.metrics.snapshot();
  assert.equal(s.completed,2);assert.equal(s.serverErrors,1);assert.equal(s.abandoned,1);
  assert.equal(a.listenerCount('finish'),0);assert.equal(a.listenerCount('close'),0);
});
test('invalid samples and clock regression cannot produce valid measurements',()=>{
  const h=harness();h.set(1000);
  for(let i=0;i<10;i++)h.metrics.record(5,200);
  h.metrics.record(-1,200);
  h.set(3000);
  assert.equal(h.metrics.snapshot().invalid,1);
  assert.equal(h.metrics.snapshot().errorRate,null);
  assert.equal(h.metrics.snapshot().p95.state,'invalid');
  h.set(2000);
  assert.equal(h.metrics.snapshot().completeWindow,false);
  h.set(5000);
  assert.equal(h.metrics.snapshot().completed,0);
  assert.equal(h.metrics.snapshot().errorRate,null);
});
test('bounded policy rejects invalid windows and histogram configuration',()=>{
  for(const p of [{...policy,windowBuckets:121},{...policy,durationBoundsMs:[10,10]},{...policy,minResponses:0},{...policy,bucketMs:0}])
    assert.throws(()=>new TechnicalHttpMetrics(p),RangeError);
});

test('repeated response registration before and after completion never doubles counts',()=>{
  const h=harness();h.set(1000);
  const a=Object.assign(new EventEmitter(),{statusCode:503,writableFinished:false});
  h.metrics.observeResponse(a);h.metrics.observeResponse(a);
  assert.equal(a.listenerCount('finish'),1);assert.equal(a.listenerCount('close'),1);
  h.set(1050);a.writableFinished=true;a.emit('finish');a.emit('close');
  h.metrics.observeResponse(a);
  assert.equal(a.listenerCount('finish'),0);assert.equal(a.listenerCount('close'),0);
  a.emit('finish');
  const b=Object.assign(new EventEmitter(),{statusCode:200,writableFinished:false});
  h.metrics.observeResponse(b);h.metrics.observeResponse(b);
  h.set(1100);b.emit('close');b.emit('finish');
  h.set(3000);
  const s=h.metrics.snapshot();
  assert.equal(s.completed,1);assert.equal(s.serverErrors,1);assert.equal(s.abandoned,1);
});
test('response completion samples clock once and attributes duration to that same bucket',()=>{
  let at=0, reads=0;
  const metrics=new TechnicalHttpMetrics(policy,()=>{reads++;return at++;});
  at=1000;
  const response=Object.assign(new EventEmitter(),{statusCode:200,writableFinished:true});
  metrics.observeResponse(response);
  at=1999;
  const before=reads;
  response.emit('finish');
  assert.equal(reads-before,1);
  at=2000;
  const batch=metrics.closedBuckets();
  assert.ok(batch);
  assert.equal(batch.buckets.length,1);
  assert.equal(batch.buckets[0]!.index,1);
  assert.equal(batch.buckets[0]!.completed,1);
  assert.deepEqual(batch.buckets[0]!.histogram,[0,0,0,1,0]);
});
