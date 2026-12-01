import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeWait,forecastIso} from '../../web/src/screens/stoPartsWaitView.ts';
const id='00000000-0000-4000-8000-000000000001',at='2026-12-01T10:00:00.000Z';
const base={bookingId:id,observedAt:at,currentIntervalId:id,currentState:'recorded',coverage:'recorded_only',truncated:false};
const row={id,startedAt:at,endedAt:null,exitStatus:null,observedDurationMs:0,details:{reason:'delivery',forecastAt:null,recordedAt:at}};
test('customer receives redacted recorded interval only',()=>{
  assert.equal(decodeWait({...base,items:[row]},id,'customer').items[0].details?.reason,'delivery');
  assert.throws(()=>decodeWait({...base,items:[{...row,details:{...row.details,recordedBy:id}}]},id,'customer'));
  assert.throws(()=>decodeWait({...base,items:[row]},'other','customer'));
});
test('rejects inconsistent current state and duration',()=>{
  assert.throws(()=>decodeWait({...base,items:[]},id,'customer'));
  assert.throws(()=>decodeWait({...base,items:[{...row,observedDurationMs:1}]},id,'customer'));
  assert.equal(decodeWait({...base,currentState:'unknown',currentIntervalId:null,items:[]},id,'customer').state,'unknown');
});
test('explicit Moscow forecast conversion, no phone timezone',()=>{
  assert.equal(forecastIso('2026-12-02T09:00'),'2026-12-02T06:00:00.000Z');
  assert.equal(forecastIso(''),null);
  assert.throws(()=>forecastIso('2026-02-31T12:00'));
});
