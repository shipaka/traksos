import test from 'node:test';
import assert from 'node:assert/strict';
import {projectOrderCohort,type CohortOrder} from '../src/domain/opsOrderCohort.ts';
import {buildOpsReviewAdvice,validateOpsAdvicePolicy} from '../src/domain/opsReviewAdvice.ts';
const base:CohortOrder={id:'a',service:'tow',region:'lo',zone:'gat',hour:22,night:true,status:'no_performer',
  hadAbsence:true,acceptedAfterAbsence:false,currentReason:'not_connected',dispatchStarted:true,currentlyWaiting:false};
const row=(id:string,p:Partial<CohortOrder>={}):CohortOrder=>({...base,id,...p});
const policy={version:'test',minOrders:3,minCases:2,minShareBps:2500};
function report(rows:CohortOrder[]){return buildOpsReviewAdvice(projectOrderCohort(rows,false),policy);}
test('different recorded reasons yield separate review actions, never automatic staffing or pricing',()=>{
  const r=report([base,row('b'),row('c',{currentReason:'temporarily_unavailable'}),row('d',{currentReason:'temporarily_unavailable'}),
    row('e',{currentReason:'no_response'}),row('f',{currentReason:'no_response'})]);
  assert.equal(r.status,'review_only');if(r.status!=='review_only')throw Error('missing advice');
  assert.deepEqual(new Set(r.items.map(i=>i.kind)),new Set(['partner_review','shift_review','response_review']));
  assert.ok(r.items.every(i=>i.orders===6&&i.cases===2&&i.shareBps===3333&&i.night));
  assert.equal(r.regionalShortageConfirmed,false);assert.equal(r.headcount,null);assert.equal(r.automaticCommission,false);
  assert.equal(r.commissionScopeSupported,false);
});
test('day/night and zone stay separate; unknown geography not assigned to a known area',()=>{
  const r=report([base,row('b'),row('c',{night:false}),row('d',{night:false}),
    row('e',{region:null}),row('f',{region:null}),row('g',{region:null})]);
  if(r.status!=='review_only')throw Error('missing advice');
  assert.equal(r.items.length,0);assert.equal(r.unknownScopeOrders,3);assert.equal(r.smallSampleGroups,2);
});
test('past absence after successful retry is not counted as current recruitment signal',()=>{
  const r=report([base,row('b',{status:'completed',acceptedAfterAbsence:true}),
    row('c',{status:'completed',acceptedAfterAbsence:true})]);
  if(r.status!=='review_only')throw Error('missing advice');
  assert.equal(r.items.length,0);
});
test('unknown reason triggers evidence collection only; thresholds inclusive and exact',()=>{
  const rows=[base,row('b',{currentReason:'unknown'}),row('c',{currentReason:'unknown'}),row('d',{status:'completed'})];
  const r=buildOpsReviewAdvice(projectOrderCohort(rows,false),{...policy,minShareBps:5000});
  assert.equal(r.items.length,1);assert.equal(r.items[0].kind,'evidence_review');
  assert.equal(buildOpsReviewAdvice(projectOrderCohort(rows,false),{...policy,minShareBps:5001}).items.length,0);
});
test('no approved policy or truncated source returns no recommendations',()=>{
  assert.equal(buildOpsReviewAdvice(projectOrderCohort([base],false)).status,'disabled');
  assert.equal(buildOpsReviewAdvice(projectOrderCohort([],true),policy).status,'unavailable');
  assert.throws(()=>validateOpsAdvicePolicy({...policy,minCases:0}));
  assert.throws(()=>validateOpsAdvicePolicy({...policy,minShareBps:10001}));
});
