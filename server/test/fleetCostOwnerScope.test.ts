import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fleetCostOwnerScope,fleetCostOwnerVehicles} from '../../web/src/screens/fleetCostOwnerScope.ts';
const a='12345678-1234-4234-8234-123456789abc',b='22345678-1234-4234-8234-123456789abc';
const owner={id:a,roles:['client'],owner_id:null};
test('cost section scope is restricted to current owner and client mode',()=>{
  assert.ok(fleetCostOwnerScope(owner,'client'));
  assert.equal(fleetCostOwnerScope(null,'client'),null);
  assert.equal(fleetCostOwnerScope({...owner,roles:['client','driver']},'client'),null);
  assert.equal(fleetCostOwnerScope({...owner,owner_id:b},'client'),null);
  assert.equal(fleetCostOwnerScope(owner,'admin'),null);
  assert.notEqual(fleetCostOwnerScope({...owner,id:b},'client'),fleetCostOwnerScope(owner,'client'));
  assert.notEqual(fleetCostOwnerScope({...owner,roles:['client','master']},'client'),fleetCostOwnerScope(owner,'client'));
});
test('fleet cost garage projects only validated vehicle identity and label',()=>{
  const car={id:a,brand:'DAF',model:'XF',plate:null,qrCode:'private',driver:{phone:'private'}};
  assert.deepEqual(fleetCostOwnerVehicles([car]),[{id:a,label:'DAF · XF'}]);
  assert.deepEqual(fleetCostOwnerVehicles([]),[]);
  assert.equal(fleetCostOwnerVehicles([car,car]),null);
  assert.equal(fleetCostOwnerVehicles([car,{...car,id:'bad'}]),null);
  assert.equal(fleetCostOwnerVehicles([{...car,brand:null}]),null);
  assert.equal(fleetCostOwnerVehicles([{...car,model:{}}]),null);
  assert.equal(fleetCostOwnerVehicles(null),null);
});
