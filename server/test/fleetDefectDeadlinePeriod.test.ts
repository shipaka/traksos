import test from 'node:test';
import assert from 'node:assert/strict';
import {applyDeadlinePeriod,deadlineMoscowDay,deadlinePreset} from '../../web/src/screens/fleetDefectDeadlinePeriod.ts';
const scope={organizationId:'00000000-0000-4000-8000-000000000001',audience:'mechanic' as const};
test('Moscow day changes at 21:00 UTC in December',()=>{
  assert.equal(deadlineMoscowDay(Date.parse('2026-12-02T20:59:59Z')),'2026-12-02');
  assert.equal(deadlineMoscowDay(Date.parse('2026-12-02T21:00:00Z')),'2026-12-03');
});
test('presets include today and cross year boundary without local device timezone',()=>{
  const now=Date.parse('2026-12-29T22:00:00Z');
  assert.deepEqual(deadlinePreset(now,7),{from:'2026-12-30',to:'2027-01-05'});
  assert.equal(deadlinePreset(now,14).to,'2027-01-12');
  assert.equal(deadlinePreset(now,30).to,'2027-01-28');
});
test('valid leap day and 62-day inclusive boundary',()=>{
  assert.ok(applyDeadlinePeriod(scope,{from:'2028-02-29',to:'2028-02-29'}));
  assert.ok(applyDeadlinePeriod(scope,{from:'2026-01-01',to:'2026-03-03'}));
  assert.equal(applyDeadlinePeriod(scope,{from:'2026-01-01',to:'2026-03-04'}),null);
});
test('invalid, reversed, empty and out-of-scope requests rejected',()=>{
  for(const period of [{from:'2026-02-29',to:'2026-03-01'},{from:'2026-12-05',to:'2026-12-03'},
    {from:'',to:'2026-12-03'}])assert.equal(applyDeadlinePeriod(scope,period),null);
  assert.equal(applyDeadlinePeriod({...scope,organizationId:'wrong'},{from:'2026-12-03',to:'2026-12-03'}),null);
});
test('invalid clocks and unsupported preset fail explicitly',()=>{
  for(const now of [NaN,-1,Infinity,8640000000000001])assert.throws(()=>deadlineMoscowDay(now));
  assert.throws(()=>deadlinePreset(0,8 as 7));
});
