import {test} from 'node:test';
import assert from 'node:assert/strict';
import {passportCapabilityEnabled,passportCapabilityPath,passportCapabilityScope} from '../../web/src/screens/vehicleMaintenancePassportCapabilityView.ts';

const owner='00000000-0000-4000-8000-000000000001';
const vehicle='00000000-0000-4000-8000-000000000002';
const other='00000000-0000-4000-8000-000000000003';
test('only exact enabled response admits passport',()=>{
  assert.equal(passportCapabilityEnabled({enabled:true}),true);
  for(const raw of [null,undefined,true,[],{}, {enabled:false},{enabled:1},
    {enabled:'true'},{enabled:true,vehicleId:other},Object.create({enabled:true})]){
    assert.equal(passportCapabilityEnabled(raw),false);
  }
});
test('capability path and scope reject malformed and changed identities',()=>{
  assert.equal(passportCapabilityPath(vehicle),'/api/vehicles/'+vehicle+'/maintenance-passport/capability');
  assert.equal(passportCapabilityPath('../other'),null);
  const scope=passportCapabilityScope('session-1',owner,vehicle);
  assert.ok(scope);
  assert.notEqual(scope,passportCapabilityScope('session-2',owner,vehicle));
  assert.notEqual(scope,passportCapabilityScope('session-1',other,vehicle));
  assert.notEqual(scope,passportCapabilityScope('session-1',owner,other));
  assert.equal(passportCapabilityScope('',owner,vehicle),null);
  assert.equal(passportCapabilityScope('session-1','bad',vehicle),null);
});
