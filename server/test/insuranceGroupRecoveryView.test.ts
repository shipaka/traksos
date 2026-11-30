import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeInsuranceGroupCapability,decodeInsuranceRecoveryPage} from '../../web/src/screens/insuranceGroupRecoveryView.ts';

const row=(i:number)=>({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),
  createdAt:'2026-11-30T12:00:00.000Z',vehicleCount:2});
test('recovery list accepts only minimal bounded pages and valid next cursor',()=>{
  const items=Array.from({length:30},(_,i)=>row(i+1));
  assert.deepEqual(decodeInsuranceRecoveryPage({items,nextCursor:items[29]!.id}),{items,nextCursor:items[29]!.id});
  assert.deepEqual(decodeInsuranceRecoveryPage({items:[],nextCursor:null}),{items:[],nextCursor:null});
  for(const raw of [
    {items:[row(1),row(1)],nextCursor:null},
    {items:[{...row(1),vehicleIds:[row(2).id]}],nextCursor:null},
    {items:[{...row(1),createdAt:'bad'}],nextCursor:null},
    {items:[{...row(1),vehicleCount:0}],nextCursor:null},
    {items:[row(1)],nextCursor:row(1).id},
    {items,nextCursor:row(1).id},
    {items:[...items,row(31)],nextCursor:null},
  ])assert.equal(decodeInsuranceRecoveryPage(raw),null);
  assert.equal(decodeInsuranceRecoveryPage({items:[row(1)],nextCursor:null},row(1).id),null);
});
test('only an exact affirmative capability can unlock the recovery workflow',()=>{
  assert.deepEqual(decodeInsuranceGroupCapability({enabled:true,maxVehicles:5}),{enabled:true,maxVehicles:5});
  for(const raw of [{enabled:false},{enabled:true,maxVehicles:0},{enabled:true,maxVehicles:2.5},
    {enabled:true,maxVehicles:5,ownerId:'unexpected'},null])
    assert.equal(decodeInsuranceGroupCapability(raw),null);
});
