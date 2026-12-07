import test from 'node:test';
import assert from 'node:assert/strict';
import { formFrom, observationFrom, makeWrite, uncertainWrite, sheetRoot } from '../../web/src/screens/fleetDefectSheetModel.ts';
const input={observedAt:'2026-11-30T12:00:35Z',outcome:'defects_recorded' as const,
  defects:[{id:'d',component:'Пневмосистема',description:'Утечка',photoIds:['p']}],odometerKm:0};
test('form retains exact historical observation timestamp and zero mileage',()=>{
  const form=formFrom(input);
  const result=observationFrom(form,Date.parse('2026-12-01T10:00:00Z'));
  assert.deepEqual(result,input);
  form.defects[0].photoIds.push('second');
  assert.deepEqual(input.defects[0].photoIds,['p']);
});
test('form distinguishes incomplete, clean and defective observations',()=>{
  const form=formFrom(input), now=Date.parse('2026-12-01T10:00:00Z');
  assert.throws(()=>observationFrom({...form,outcome:'no_defects_observed'},now));
  assert.throws(()=>observationFrom({...form,defects:[]},now));
  assert.throws(()=>observationFrom({...form,odometer:'-1'},now));
  assert.throws(()=>observationFrom({...form,observedLocal:'2026-02-31T12:00'},now));
  assert.equal(observationFrom({...form,defects:[],outcome:'incomplete'},now).outcome,'incomplete');
});
test('retry request contains fixed body and encoded path; only uncertain failures are retried',()=>{
  const body={observation:{...input,note:'original'}};
  const request=makeWrite('POST',sheetRoot('a/b'),'stable-request',body);
  body.observation.note='edited';
  assert.equal(JSON.parse(request.body).observation.note,'original');
  assert.equal(JSON.parse(request.body).requestId,'stable-request');
  assert.ok(request.path.includes('a%2Fb'));
  assert.equal(uncertainWrite(0),true);
  assert.equal(uncertainWrite(503),true);
  assert.equal(uncertainWrite(409),false);
  assert.equal(uncertainWrite(403),false);
});
