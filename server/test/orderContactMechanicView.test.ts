import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectMechanicView} from '../src/services/orderContactMechanicService.ts';
import type {MechanicProof} from '../src/services/orderContactMechanicAuthority.ts';
import type {ContactAssignment} from '../src/domain/orderContactPurpose.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),first=id(2),second=id(3),scope={orderId:id(4),clientId:owner,vehicleId:id(5),scopeEpoch:'mechanic-v1:'+'a'.repeat(64)};
const proof:MechanicProof={actorId:owner,viewer:'owner',organizationId:id(6),scope,activeOrder:true,
  candidates:[{contactId:first,membershipId:id(7),scopeId:id(8),name:'Первый'},{contactId:second,membershipId:id(9),scopeId:id(10),name:'Второй'}]};
const pending:ContactAssignment={...scope,assignmentId:id(11),contactId:first,role:'mechanic',revision:1,expiresAt:2000,state:'pending',consent:null};
const h=(...assignments:ContactAssignment[])=>({rows:[],assignments});
test('empty controls owner only; never expose membership or scope IDs to browser',()=>{
  const v=projectMechanicView(proof,h(),1000);
  assert.equal(v?.canPropose,true);assert.deepEqual(v?.candidates,[{contactId:first,name:'Первый'},{contactId:second,name:'Второй'}]);
  assert.equal(projectMechanicView({...proof,viewer:'mechanic',actorId:first},h(),1000),null);
  assert.equal(projectMechanicView({...proof,activeOrder:false},h(),1000),null);
});
test('pending slot is visible only to owner or addressed mechanic, with role-specific controls',()=>{
  assert.deepEqual(projectMechanicView(proof,h(pending),1000)?.candidates,[{contactId:first,name:'Первый'}]);
  const v=projectMechanicView({...proof,viewer:'mechanic',actorId:first},h(pending),1000);
  assert.equal(v?.canAccept,true);assert.equal(v?.canRevoke,true);assert.deepEqual(v?.candidates,[]);
  assert.equal(projectMechanicView({...proof,viewer:'mechanic',actorId:second},h(pending),1000),null);
});
test('ambiguous, stale or foreign mechanic slot denied; unrelated driver role ignored',()=>{
  assert.equal(projectMechanicView(proof,h(pending,{...pending,assignmentId:id(12),contactId:second}),1000),null);
  assert.equal(projectMechanicView({...proof,candidates:[proof.candidates[1]]},h(pending),1000),null);
  const v=projectMechanicView(proof,h({...pending,role:'driver'}),1000);
  assert.equal(v?.state,'empty');
});
test('expired assignment can be revoked, not accepted; revoked slot never revives',()=>{
  const v=projectMechanicView({...proof,viewer:'mechanic',actorId:first},h(pending),2000);
  assert.equal(v?.state,'expired');assert.equal(v?.canAccept,false);assert.equal(v?.canRevoke,true);
  assert.equal(projectMechanicView(proof,h({...pending,state:'revoked',revision:2}),2000)?.state,'empty');
});
