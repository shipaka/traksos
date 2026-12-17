import test from 'node:test';
import assert from 'node:assert/strict';
import {validPartnerMapReturn} from '../../web/src/screens/partnerMapReturn20261210.ts';
const input={view:{lat:60,lng:30,zoom:8},query:'СТО',id:'station-id',fromList:true};
test('map return intent stores only presentation fields',()=>{
  assert.deepEqual(validPartnerMapReturn({...input,name:'revoked',view:{...input.view,privateField:'ignored'}}),input);
});
test('malformed navigation state cannot restore a map selection',()=>{
  for(const value of [null,{}, {...input,id:''},{...input,query:'x'.repeat(201)},{...input,view:{...input.view,zoom:99}},{...input,view:{...input.view,lat:Infinity}},{...input,fromList:'yes'}])
    assert.equal(validPartnerMapReturn(value),null);
});

test('return intent preserves only allowlisted specialty filters',()=>{
  assert.deepEqual(validPartnerMapReturn({...input,need:'truck_wash'}),{...input,need:'truck_wash'});
  assert.deepEqual(validPartnerMapReturn({...input,need:'private'}),input);
  assert.deepEqual(validPartnerMapReturn({...input,need:''}),input);
});
