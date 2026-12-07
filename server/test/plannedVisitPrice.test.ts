import test from 'node:test';
import assert from 'node:assert/strict';
import {bufferedVisit,visitPrice} from '../src/domain/plannedVisitPrice.ts';
const start='2099-12-07T08:00:00.000Z',end='2099-12-07T10:00:00.000Z';
const buffers={prepMinutes:20,travelMinutes:40,afterMinutes:30};
const limits={floor:85000,ceil:130000};
test('expanded slot includes prep, route and post-work reserve',()=>{
  assert.deepEqual(bufferedVisit(start,end,buffers,20,0),{startsAt:'2099-12-07T07:00:00.000Z',endsAt:'2099-12-07T10:30:00.000Z',...buffers});
  const poisoned={...buffers,startsAt:start,endsAt:end};
  assert.equal(bufferedVisit(start,end,poisoned,20,0).startsAt,'2099-12-07T07:00:00.000Z');
});
test('reject missing buffer, prep below profile and past buffered start',()=>{
  assert.throws(()=>bufferedVisit(start,end,{...buffers,travelMinutes:0},20,0));
  assert.throws(()=>bufferedVisit(start,end,{...buffers,afterMinutes:0},20,0));
  assert.throws(()=>bufferedVisit(start,end,buffers,21,0));
  assert.throws(()=>bufferedVisit(start,end,buffers,20,Date.parse('2099-12-07T07:00:00Z')));
});
test('reject non-integer buffers and extended intervals over 48 hours',()=>{
  assert.throws(()=>bufferedVisit(start,end,{...buffers,prepMinutes:20.5},20,0));
  assert.throws(()=>bufferedVisit(start,'2099-12-09T08:00:00.000Z',buffers,20,0));
});
test('use integer kopecks, corridor and fee cap without folding hourly work into callout',()=>{
  assert.deepEqual(visitPrice(100000,200000,5000,limits),{callOut:100000,hour:200000,clientFee:5000,callOutWithFee:105000});
  assert.equal(visitPrice(130000,null,6500,limits).hour,null);
  assert.throws(()=>visitPrice(84999,200000,5000,limits));
  assert.throws(()=>visitPrice(130001,200000,5000,limits));
  assert.throws(()=>visitPrice(100000,200000,500001,limits));
  assert.throws(()=>visitPrice(100000,-1,5000,limits));
  assert.throws(()=>visitPrice(100000.1,200000,5000,limits));
});
