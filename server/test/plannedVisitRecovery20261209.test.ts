import test from 'node:test';
import assert from 'node:assert/strict';
import {rawWholeNumber} from '../../web/src/screens/plannedVisitRecovery20261209.ts';
test('raw integer never turns empty, decimal or negative into another value',()=>{
  for(const raw of ['','-2','1,5','1.5','2e3',' 2','9999999999999999999'])assert.equal(rawWholeNumber(raw,1,1440),null);
  assert.equal(rawWholeNumber('0',1,1440),null);
  assert.equal(rawWholeNumber('1',1,1440),1);
  assert.equal(rawWholeNumber('1440',1,1440),1440);
  assert.equal(rawWholeNumber('1441',1,1440),null);
});
