import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {proposalPayload,reviewPayload,verifyMutationReply,type Mutation} from '../../web/src/screens/orderPartsRecommendationActions.ts';
import type {PartsView} from '../../web/src/screens/orderPartsRecommendationView.ts';

function fixture(){
  const orderId=randomUUID(),vehicleId=randomUUID(),proposalId=randomUUID();
  const draft=[{id:randomUUID(),name:' Фильтр ',article:' ',quantity:'2',purpose:' Замена '},
    {id:randomUUID(),name:'Ремень',article:' ABC ',quantity:'1',purpose:'Ремонт'}];
  const first=proposalPayload(null,orderId,vehicleId,proposalId,draft);
  const current:PartsView={recommendation:first,decisions:null};
  return {orderId,vehicleId,proposalId,draft,first,current};
}
test('master sends a normalized exact next revision, not financial or purchase data',()=>{
  const {orderId,vehicleId,proposalId,draft,first,current}=fixture();
  assert.equal(first.revision,1);
  assert.deepEqual(first.rows[0],{id:draft[0].id,vehicleId,name:'Фильтр',quantity:2,purpose:'Замена'});
  assert.equal(first.rows[1].article,'ABC');
  const next=proposalPayload(current,orderId,vehicleId,proposalId,draft);
  assert.equal(next.revision,2);
  assert.throws(()=>proposalPayload(current,orderId,vehicleId,randomUUID(),draft));
  for(const quantity of ['0','01','1.5','1e3','10001',''])assert.throws(()=>proposalPayload(current,orderId,vehicleId,proposalId,[{...draft[0],quantity}]));
  assert.throws(()=>proposalPayload(current,orderId,vehicleId,proposalId,[]));
  assert.throws(()=>proposalPayload(current,orderId,vehicleId,proposalId,[draft[0],draft[0]]));
});
test('payer must decide every row of exactly the current undecided revision',()=>{
  const {current,first,orderId,vehicleId}=fixture();
  const [a,b]=first.rows;
  const choices={[a.id]:'accept',[b.id]:'reject'};
  const review=reviewPayload(current,choices,orderId,vehicleId);
  assert.equal(review.proposalId,first.id);assert.equal(review.revision,first.revision);
  assert.deepEqual(review.rows,[{id:a.id,decision:'accept'},{id:b.id,decision:'reject'}]);
  for(const invalid of [{[a.id]:'accept'},{...choices,[b.id]:''},{...choices,[randomUUID()]:'accept'}])assert.throws(()=>reviewPayload(current,invalid,orderId,vehicleId));
  assert.throws(()=>reviewPayload({...current,decisions:review.rows},choices,orderId,vehicleId));
});
test('mutation responses must confirm the frozen request, including exact decisions',()=>{
  const {first,current,orderId,vehicleId}=fixture();
  const submit:Mutation={kind:'submit',body:first};
  verifyMutationReply({recommendation:first,replayed:true},submit,orderId,vehicleId);
  assert.throws(()=>verifyMutationReply({recommendation:{...first,revision:2},replayed:false},submit,orderId,vehicleId));
  assert.throws(()=>verifyMutationReply({recommendation:first},submit,orderId,vehicleId));
  const body=reviewPayload(current,Object.fromEntries(first.rows.map((row,i)=>[row.id,i?'reject':'accept'])),orderId,vehicleId);
  const decide:Mutation={kind:'decide',body};
  verifyMutationReply({review:{...body,rows:[...body.rows].reverse()},replayed:true},decide,orderId,vehicleId);
  assert.throws(()=>verifyMutationReply({review:{...body,rows:body.rows.slice(0,1)},replayed:false},decide,orderId,vehicleId));
  assert.throws(()=>verifyMutationReply({review:{...body,revision:2},replayed:false},decide,orderId,vehicleId));
});
