import test from 'node:test';
import assert from 'node:assert/strict';
import {rawWholeNumber,plannedSlotOpen} from '../../web/src/screens/plannedVisitRecovery20261209.ts';
test('raw integer never turns empty, decimal or negative into another value',()=>{
  for(const raw of ['','-2','1,5','1.5','2e3',' 2','9999999999999999999'])assert.equal(rawWholeNumber(raw,1,1440),null);
  assert.equal(rawWholeNumber('0',1,1440),null);
  assert.equal(rawWholeNumber('1',1,1440),1);
  assert.equal(rawWholeNumber('1440',1,1440),1440);
  assert.equal(rawWholeNumber('1441',1,1440),null);
});
test('fresh clock prevents dispatch once slot or preparation boundary is reached',()=>{
  const start='2026-12-10T09:00:00Z',t=Date.parse(start);
  assert.equal(plannedSlotOpen(start,t-1),true);
  assert.equal(plannedSlotOpen(start,t),false);
  assert.equal(plannedSlotOpen(start,t+1),false);
  assert.equal(plannedSlotOpen(start,t-60000,1),false);
  assert.equal(plannedSlotOpen(start,t-60001,1),true);
  assert.equal(plannedSlotOpen(start,t-60001,NaN),false);
});
