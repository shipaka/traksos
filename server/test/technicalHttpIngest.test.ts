import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TechnicalHttpMetrics, type ClosedHttpBatch } from '../src/services/technicalHttpMetrics.ts';
import { TechnicalHttpIngest } from '../src/services/technicalHttpIngest.ts';

const timing={intervalMs:1000,reportingTimeoutMs:1000};
function fixture(){
  let now=0;
  const source=new TechnicalHttpMetrics({bucketMs:1000,windowBuckets:2,minResponses:1,durationBoundsMs:[10,100]},()=>now);
  return {source,set:(v:number)=>{now=v;}};
}
const ack=(b:ClosedHttpBatch)=>({inserted:b.buckets.length,duplicates:0});
test('confirmed cursor prevents repeated writes and reports expired intervals without synthetic zeros',async()=>{
  const f=fixture(),writes:ClosedHttpBatch[]=[];
  const ingest=new TechnicalHttpIngest(f.source,{async record(b){writes.push(b);return ack(b);}},timing);
  assert.equal((await ingest.runOnce()).state,'idle');
  f.set(1000);f.source.record(5,200);f.set(3000);
  assert.equal((await ingest.runOnce()).nextConfirmedIndex,3);
  assert.equal((await ingest.runOnce()).state,'idle');
  assert.equal(writes.length,1);
  f.set(7000);
  const r=await ingest.runOnce();
  assert.equal(r.state,'saved');assert.equal(r.missingIntervals,2);
  assert.deepEqual(writes[1]!.buckets.map(b=>b.index),[5,6]);
  assert.equal(r.nextConfirmedIndex,7);
});
test('ambiguous write retries the identical closed batch despite collector retention advancing',async()=>{
  const f=fixture(),writes:ClosedHttpBatch[]=[];
  let first=true;
  const ingest=new TechnicalHttpIngest(f.source,{async record(b){
    writes.push(b);if(first){first=false;throw new Error('ambiguous commit');}
    return {inserted:0,duplicates:b.buckets.length};
  }},timing);
  f.set(3000);
  assert.equal((await ingest.runOnce()).state,'unavailable');
  assert.equal(ingest.status().pending,true);
  f.set(9000);
  assert.equal((await ingest.runOnce()).nextConfirmedIndex,3);
  assert.deepEqual(writes[0],writes[1]);
  assert.equal((await ingest.runOnce()).missingIntervals,4);
  assert.equal(ingest.status().pending,false);
});
test('reporting timeout retains single actual SQL operation until it settles',async()=>{
  const f=fixture();f.set(3000);
  let release!:(r:{inserted:number;duplicates:number})=>void;
  let calls=0;
  const ingest=new TechnicalHttpIngest(f.source,{record(){
    calls++;return new Promise(r=>{release=r;});
  }},{...timing,reportingTimeoutMs:10});
  assert.equal((await ingest.runOnce()).state,'timeout');
  assert.equal(ingest.status().inFlight,true);
  assert.equal((await ingest.runOnce()).state,'busy');assert.equal(calls,1);
  const stopped=ingest.stop();
  release({inserted:2,duplicates:0});await stopped;
  assert.equal(ingest.status().lastResult?.state,'saved');
  assert.equal(ingest.status().pending,false);
  assert.equal((await ingest.runOnce()).state,'idle');
});
test('epoch change does not compare unrelated monotonic indices',async()=>{
  const f=fixture();
  const ingest=new TechnicalHttpIngest(f.source,{async record(b){return ack(b);}},timing);
  f.set(10000);const a=await ingest.runOnce();
  f.set(1000);assert.equal((await ingest.runOnce()).state,'clock_unavailable');
  f.set(4000);const b=await ingest.runOnce();
  assert.equal(b.epochChanged,true);assert.notEqual(b.epochId,a.epochId);assert.equal(b.missingIntervals,0);
});
test('invalid acknowledgement cannot advance cursor and start/stop cancels scheduled work',async()=>{
  const f=fixture();f.set(3000);
  let calls=0;
  const ingest=new TechnicalHttpIngest(f.source,{async record(){calls++;return {inserted:0,duplicates:0};}},timing);
  assert.equal((await ingest.runOnce()).state,'unavailable');
  assert.equal(ingest.status().pending,true);
  assert.equal(ingest.start(),true);assert.equal(ingest.start(),false);
  await ingest.stop();
  assert.equal(ingest.status().running,false);assert.equal(calls,1);
  assert.throws(()=>new TechnicalHttpIngest(f.source,{async record(b){return ack(b);}},{...timing,intervalMs:0}),RangeError);
});
