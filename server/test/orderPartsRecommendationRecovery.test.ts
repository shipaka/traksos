import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {proposalPayload,reviewPayload,matchesPartsMutation,samePartsRevision,validPartsQuantity,type Mutation} from '../../web/src/screens/orderPartsRecommendationActions.ts';
import type {PartsView} from '../../web/src/screens/orderPartsRecommendationView.ts';
function fixture(){
  const order=randomUUID(),vehicle=randomUUID(),id=randomUUID();
  const draft=[{id:randomUUID(),name:'Фильтр',article:'',quantity:'2',purpose:'Замена'},{id:randomUUID(),name:'Ремень',article:'ABC',quantity:'1',purpose:'Ремонт'}];
  const recommendation=proposalPayload(null,order,vehicle,id,draft);
  const base:PartsView={recommendation,decisions:null};
  return {order,vehicle,id,draft,base};
}
test('PART25-05/08/09: reconcile an ambiguous proposal only by exact payload, never revision alone',()=>{
  const {order,vehicle,id,draft,base}=fixture();
  const body=proposalPayload(base,order,vehicle,id,draft);
  const pending:Mutation={kind:'submit',body};
  assert.equal(matchesPartsMutation(null,pending),false);
  assert.equal(matchesPartsMutation(base,pending),false);
  assert.equal(matchesPartsMutation({recommendation:body,decisions:null},pending),true);
  assert.equal(matchesPartsMutation({recommendation:{...body,rows:[{...body.rows[0],quantity:3},body.rows[1]]},decisions:null},pending),false);
  assert.equal(matchesPartsMutation({recommendation:{...body,id:randomUUID()},decisions:null},pending),false);
  assert.equal(matchesPartsMutation({recommendation:{...body,orderId:randomUUID()},decisions:null},pending),false);
  assert.equal(matchesPartsMutation({recommendation:{...body,revision:body.revision+1},decisions:null},pending),false);
});
test('PART25-01/03/07: exact revision comparison detects a changed decision or changed rows',()=>{
  const {base}=fixture();
  assert.equal(samePartsRevision(base,structuredClone(base)),true);
  assert.equal(samePartsRevision(base,null),false);
  assert.equal(samePartsRevision(null,null),true);
  assert.equal(samePartsRevision(base,{...base,decisions:base.recommendation.rows.map(row=>({id:row.id,decision:'accept'}))}),false);
  assert.equal(samePartsRevision(base,{...base,recommendation:{...base.recommendation,revision:2}}),false);
});
test('PART25-09: exact client decisions match regardless of returned order, not a different revision or choice',()=>{
  const {base,order,vehicle}=fixture();
  const body=reviewPayload(base,Object.fromEntries(base.recommendation.rows.map((row,i)=>[row.id,i?'reject':'accept'])),order,vehicle);
  const pending:Mutation={kind:'decide',body};
  assert.equal(matchesPartsMutation(base,pending),false);
  const resolved={...base,decisions:[...body.rows].reverse()};
  assert.equal(matchesPartsMutation(resolved,pending),true);
  assert.equal(matchesPartsMutation({...resolved,recommendation:{...base.recommendation,revision:2}},pending),false);
  assert.equal(matchesPartsMutation({...resolved,decisions:body.rows.slice(0,1)},pending),false);
  assert.equal(matchesPartsMutation({...resolved,decisions:body.rows.map(row=>({...row,decision:'accept' as const}))},pending),false);
});
test('PART25-04: quantity uses the same integer limits as the strict server projection',()=>{
  for(const good of ['1','2','9999','10000'])assert.equal(validPartsQuantity(good),true);
  for(const bad of ['','0','01','-2','1.5','1,5','1e3','10001',' 2','2 '])assert.equal(validPartsQuantity(bad),false);
});
