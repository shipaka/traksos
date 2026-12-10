import test from 'node:test';
import assert from 'node:assert/strict';
import {insuranceVehicleError,findInsuranceReadback,availableInsuranceChoice} from '../../web/src/screens/insuranceApplicationQa20261210.ts';
import {VehicleServiceRequests} from '../src/services/vehicleServiceRequests.ts';
import type {Db} from '../src/db/index.ts';
const vehicle={brand:'Volvo',model:'FH',year:'2020',plate:'A123BC',vin:'ABC12345678901234'};
test('insurance vehicle validates required identifiers and lengths',()=>{
  assert.equal(insuranceVehicleError(vehicle),null);
  for(const [key,value] of [['year','9999'],['vin','!!!!!!!!!!!'],['plate','A'],['brand','X'.repeat(91)],['vin','A'.repeat(18)]])
    assert.equal(insuranceVehicleError({...vehicle,[key]:value})?.key,key);
});
test('invalid insurance vehicle never reaches database transaction',async()=>{
  let called=false;
  const service=new VehicleServiceRequests({tx:async()=>{called=true;throw Error('unexpected');}} as unknown as Db);
  for(const patch of [{year:'9999'},{vin:'!!!!!!!!!!!'},{plate:'A'}])
    await assert.rejects(service.create({id:'owner',roles:['client']} as any,undefined,'insurance','',{agentId:'agent',details:{applicant:{firstName:'A',lastName:'B'},vehicle:{...vehicle,...patch}}}),{status:400});
  assert.equal(called,false);
});
test('readback only accepts unique matching recent requester, partner and draft',()=>{
  const s={vehicleId:'car',agentId:'agent',requester:'user',applicant:{firstName:'A',lastName:'B'},vehicle,comment:'test',startedAt:Date.now()};
  const row={id:'request',kind:'insurance',requested_by:'user',assigned_to:'agent',vehicle_id:'car',created_at:new Date().toISOString(),comment:'test',insurance_details:{applicant:s.applicant,vehicle}};
  assert.equal(findInsuranceReadback([row],s),'request');
  assert.equal(findInsuranceReadback([{...row,assigned_to:'other'}],s),null);
  assert.equal(findInsuranceReadback([row,{...row,id:'second'}],s),null);
  assert.equal(findInsuranceReadback([{...row,created_at:'2000-01-01'}],s),null);
});
test('disappeared insurance selection cannot be submitted',()=>{
  assert.equal(availableInsuranceChoice('a',[{id:'b'}]),'');
  assert.equal(availableInsuranceChoice('a',[{id:'a'}]),'a');
});
