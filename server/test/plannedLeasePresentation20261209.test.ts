import test from 'node:test';
import assert from 'node:assert/strict';
import {plannedMinuteError,plannedPriceStillFuture} from '../../web/src/screens/plannedLeasePresentation20261209.ts';
test('travel field requires a positive whole minute',()=>{
  for(const s of ['0','1.5','1441','-1'])assert.ok(plannedMinuteError(s),s);
  for(const s of ['1','1440'])assert.equal(plannedMinuteError(s),'');
});
test('price action rechecks slot and departure at click time',()=>{
  const slot='2026-12-10T10:00:00Z',buffer={prepMinutes:5,travelMinutes:10};
  assert.ok(plannedPriceStillFuture(slot,buffer,Date.parse('2026-12-10T09:44:59Z')));
  assert.equal(plannedPriceStillFuture(slot,buffer,Date.parse('2026-12-10T09:45:00Z')),false);
  assert.equal(plannedPriceStillFuture(slot,undefined,Date.parse(slot)),false);
});
