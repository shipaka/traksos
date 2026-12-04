import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './helpers.ts';
import { TechnicalHttpMetrics } from '../src/services/technicalHttpMetrics.ts';
import { TechnicalHttpHistory } from '../src/services/technicalHttpHistory.ts';
const policy={bucketMs:1000,windowBuckets:2,minResponses:1,durationBoundsMs:[10,100]};

test('closed buckets preserve denominator and explicit empty interval, never export open interval',()=>{
  let now=0;const m=new TechnicalHttpMetrics(policy,()=>now);
  now=1000;m.record(5,200);m.record(500,503);m.record(50,null);
  now=3000;m.record(5,200);
  const b=m.closedBuckets()!;
  assert.equal(b.firstRetainedIndex,1);assert.equal(b.nextIndex,3);
  assert.deepEqual(b.buckets,[
    {index:1,completed:2,serverErrors:1,abandoned:1,invalid:0,histogram:[1,0,1]},
    {index:2,completed:0,serverErrors:0,abandoned:0,invalid:0,histogram:[0,0,0]}
  ]);
  b.buckets[0]!.histogram[0]=99;
  assert.equal(m.closedBuckets()!.buckets[0]!.histogram[0],1);
  now=5000;assert.equal(m.closedBuckets()!.firstRetainedIndex,3);
});
test('clock regression and invalid clock isolate epochs',()=>{
  let now=0;const m=new TechnicalHttpMetrics(policy,()=>now);
  now=3000;const a=m.closedBuckets()!;
  now=1000;assert.equal(m.closedBuckets(),null);
  now=4000;const b=m.closedBuckets()!;
  assert.notEqual(a.epochId,b.epochId);
  now=NaN;assert.equal(m.closedBuckets(),null);
  now=5000;assert.equal(m.closedBuckets(),null);
  now=7000;assert.notEqual(m.closedBuckets()!.epochId,b.epochId);
});
test('durable history deduplicates closed buckets and rejects conflicting replay atomically',async()=>{
  const t=await setup();
  try{
    let now=0;const m=new TechnicalHttpMetrics(policy,()=>now);
    const h=new TechnicalHttpHistory(t.db);
    now=1000;m.record(5,200);m.record(200,503);
    now=3000;const b=m.closedBuckets()!;
    const results=await Promise.all([h.record(b),h.record(b)]);
    assert.equal(results.reduce((s,r)=>s+r.inserted,0),2);
    assert.equal(results.reduce((s,r)=>s+r.duplicates,0),2);
    const r=await h.read(b.epochId,0,4);
    assert.equal(r.buckets[0]!.observation,null);
    assert.equal(r.buckets[1]!.observation?.completed,2);
    assert.equal(r.buckets[2]!.observation?.completed,0);
    assert.equal(r.buckets[3]!.observation,null);
    assert.deepEqual(r.durationBoundsMs,[10,100]);
    const changed=structuredClone(b);
    changed.buckets[0]!.serverErrors=0;
    await assert.rejects(h.record(changed),/conflicting HTTP bucket/);
    await assert.rejects(h.record({...b,bucketMs:2000}),/conflicting HTTP epoch/);
    assert.equal((await h.read(b.epochId,1,1)).buckets[0]!.observation?.serverErrors,1);
    now=4000;assert.deepEqual(await h.record(m.closedBuckets()!),{inserted:1,duplicates:1});
    await assert.rejects(h.read(b.epochId,0,121),RangeError);
  }finally{await t.close();}
});
