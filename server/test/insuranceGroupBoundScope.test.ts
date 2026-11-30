import {test} from 'node:test';
import assert from 'node:assert/strict';
import {insuranceGroupOwnerScope,confirmedGroupCapability} from '../../web/src/screens/insuranceGroupBoundScope.ts';
const id='00000000-0000-4000-8000-000000000001',car='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const garage=[{id:car,label:'Тягач',fields:{brand:'Scania'}}];
test('group capability requires an explicit current owner scope and exact server acknowledgement',()=>{
  const scope=insuranceGroupOwnerScope(id,'s1',['client'],garage)!;
  assert.ok(scope);
  assert.deepEqual(confirmedGroupCapability({enabled:true,maxVehicles:10},scope,scope),{enabled:true,maxVehicles:10});
  for(const raw of [null,{enabled:false},{enabled:true,maxVehicles:0},{enabled:true,maxVehicles:10,extra:true}])
    assert.equal(confirmedGroupCapability(raw,scope,scope),null);
  assert.equal(insuranceGroupOwnerScope(id,'s1',['client','driver'],garage),null);
  assert.equal(insuranceGroupOwnerScope(id,'s1',['insurer'],garage),null);
  assert.equal(insuranceGroupOwnerScope(id,'s1',['client'],[...garage,...garage]),null);
});
test('late capability response cannot cross session or owner',()=>{
  const scope=insuranceGroupOwnerScope(id,'s1',['client'],garage)!;
  const raw={enabled:true,maxVehicles:10};
  assert.equal(confirmedGroupCapability(raw,scope,insuranceGroupOwnerScope(id,'s2',['client'],garage)),null);
  assert.equal(confirmedGroupCapability(raw,scope,insuranceGroupOwnerScope(other,'s1',['client'],garage)),null);
  assert.equal(confirmedGroupCapability(raw,scope,null),null);
});
