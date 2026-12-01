import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeOdometerCapability,decodeOdometerRows,decodeOdometerAck,makeOdometerSubmission,
  odometerPath,odometerScope,parseOdometerValue,parseOdometerLocalTime,odometerLocalTime} from '../../web/src/screens/fleetOdometerView.ts';
const id='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003';
const at='2026-12-01T10:00:00.000Z';
const pending=()=>({id,observed_at:at,submitted_at:at,input_value:1000,input_unit:'km',status:'pending',
  confirmed_km:null,continuity:null,reviewed_at:null,review_note:null});
test('capability exact and driver cannot acquire review UI',()=>{
  assert.deepEqual(decodeOdometerCapability({submit:true,review:false},false),{submit:true,review:false});
  assert.equal(decodeOdometerCapability({submit:true,review:true},false),null);
  assert.equal(decodeOdometerCapability({submit:false,review:true},true),null);
  assert.equal(decodeOdometerCapability({submit:true,review:false,extra:1},true),null);
});
test('scope binds owner vehicle account and roles',()=>{
  assert.equal(odometerPath('../other'),null);
  assert.notEqual(odometerScope(id,owner,vehicle,['driver']),odometerScope(id,id,vehicle,['driver']));
  assert.notEqual(odometerScope(id,owner,vehicle,['driver']),odometerScope(id,owner,vehicle,['client']));
});
test('whole odometer values only; local time validates roundtrip and future',()=>{
  for(const x of ['','01','-1','1.2','1e3','100000001'])assert.equal(parseOdometerValue(x),null);
  assert.equal(parseOdometerValue('0'),0);
  const d=new Date(at),local=odometerLocalTime(d);
  assert.equal(parseOdometerLocalTime(local,d.getTime()),at);
  assert.equal(parseOdometerLocalTime(local,d.getTime()-1),null);
});
test('pending record is not confirmed, rejects impossible and duplicate rows',()=>{
  assert.equal(decodeOdometerRows([pending()])?.[0].confirmed_km,null);
  assert.equal(decodeOdometerRows([{...pending(),confirmed_km:1000}]),null);
  assert.equal(decodeOdometerRows([pending(),pending()]),null);
  assert.equal(decodeOdometerRows([{...pending(),status:'confirmed',confirmed_km:1000}]),null);
  const good={...pending(),status:'confirmed',confirmed_km:1000,continuity:'baseline',reviewed_at:at,review_note:'Проверено'};
  assert.equal(decodeOdometerRows([good])?.[0].confirmed_km,1000);
});
test('submission and decision acknowledgements are bound and strict',()=>{
  const body=makeOdometerSubmission(id,at,'1000','km','data:image/jpeg;base64,'+'A'.repeat(1600));
  assert.equal(body?.requestKey,id);assert.equal(body?.value,1000);
  assert.equal(makeOdometerSubmission(id,at,'1.2','km','x'),null);
  assert.equal(decodeOdometerAck({id,replayed:false,status:'confirmed'},vehicle,'confirmed'),null);
  assert.equal(decodeOdometerAck({id,replayed:false,status:'rejected'},id,'confirmed'),null);
  assert.deepEqual(decodeOdometerAck({id,replayed:true}),{id,replayed:true});
});
