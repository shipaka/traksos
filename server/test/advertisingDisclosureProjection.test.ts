import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectAdvertisingDisclosure} from '../src/domain/advertisingDisclosureProjection.ts';

const id='3b241101-e2bb-4255-8caf-4136c566a962';
const scope={from:'2026-11-23',toExclusive:'2026-11-30',policyId:'fixture-v1',currency:'RUB',timezone:'UTC'};
const policy={minDistinctSubjects:5};
const row={bucket:id,visits:20,registrations:10,submittedOrders:8,paidOrders:6,
  netCommissionKopecks:'-100',adCostKopecks:'400',netCommissionToAdSpend:'-0.2500'};
const subjects={bucket:id,visits:15,registrations:9,submittedOrders:7,paidOrders:5,
  netCommissionKopecks:5,adCostKopecks:5};
const project=(rows:unknown[],coverage:unknown[],p:unknown=policy)=>
  projectAdvertisingDisclosure({...scope,rows},{...scope,rows:coverage},p);

test('adequate independent coverage permits exact internal row without subject counts',()=>{
  assert.deepEqual(project([row],[subjects]),{...scope,rows:[row],coverage:'eligible'});
});

test('small, unknown or missing coverage suppresses whole row and derived ratio',()=>{
  for(const evidence of [[{...subjects,paidOrders:1}],[{...subjects,netCommissionKopecks:null}],[]]){
    assert.deepEqual(project([row],evidence),{...scope,rows:[],coverage:'restricted'});
  }
});

test('unknown metric remains unknown and no contributor count is disclosed',()=>{
  const partial={...row,adCostKopecks:null,netCommissionToAdSpend:null};
  assert.deepEqual(project([partial],[{...subjects,adCostKopecks:null}]),{
    ...scope,rows:[partial],coverage:'eligible'});
});

test('no inferred zero, hidden bucket identifiers, counts or totals',()=>{
  const zero={...row,bucket:'direct',visits:0};
  const sparse={...subjects,bucket:'direct',visits:0};
  assert.deepEqual(project([row,zero],[subjects,sparse]),{
    ...scope,rows:[row],coverage:'restricted'});
  const empty={...row,visits:null,registrations:null,submittedOrders:null,paidOrders:null,
    netCommissionKopecks:null,adCostKopecks:null,netCommissionToAdSpend:null};
  assert.deepEqual(project([empty],[subjects]),{...scope,rows:[],coverage:'restricted'});
});

test('malformed, contradictory, duplicate or foreign evidence and forged ratios fail closed',()=>{
  for(const evidence of [[{...subjects,visits:21}],[subjects,subjects],
    [{...subjects,bucket:'unknown'}],[{...subjects,phone:'private'}],
    [{...subjects,paidOrders:-1}]]){
    assert.throws(()=>project([row],evidence),/Invalid advertising disclosure/);
  }
  assert.throws(()=>project([row,row],[subjects]),/Duplicate advertising disclosure/);
  assert.throws(()=>project([{...row,netCommissionToAdSpend:'100.0000'}],[subjects]),/ratio/);
  assert.throws(()=>projectAdvertisingDisclosure({...scope,rows:[row]},
    {...scope,policyId:'other',rows:[subjects]},policy),/scope/);
  for(const p of [undefined,{}, {minDistinctSubjects:1},{minDistinctSubjects:2.5}]){
    assert.throws(()=>projectAdvertisingDisclosure({...scope,rows:[row]},
      {...scope,rows:[subjects]},p),/Invalid advertising disclosure/);
  }
});
