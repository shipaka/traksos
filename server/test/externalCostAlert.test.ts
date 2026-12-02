import {test} from 'node:test';
import assert from 'node:assert/strict';
import {observeExternalCostAlert} from '../src/domain/externalCostAlert.ts';
import type {ExpenseProjection} from '../src/domain/externalCostEvidence.ts';

function projection(startDay:string,endDay:string,amountMinor:number,accountingKey='org-a'):ExpenseProjection{
  return {status:'complete',accountingKey,window:{serviceKey:'sms',currency:'RUB',startDay,endDay,amountMinor,complete:true,usage:null},
    actual:{chargesMinor:amountMinor,creditsMinor:0,fixedNetMinor:0,variableNetMinor:amountMinor,unclassifiedNetMinor:0},
    estimateCount:0,evidenceRefs:['private-invoice']};
}
const baseline=projection('2026-11-01','2026-11-02',10000);
const current=projection('2026-11-02','2026-11-03',15000);
const policy={minimumIncreaseMinor:1000,increaseBps:2000};
const asOf='2026-11-03';

test('stable alert identity across rescans and corrected amounts; no private references',()=>{
  const a=observeExternalCostAlert(baseline,current,policy,asOf);
  const b=observeExternalCostAlert(baseline,projection('2026-11-02','2026-11-03',18000),policy,asOf);
  assert.equal(a.status,'candidate');
  assert.equal(b.status,'candidate');
  assert.equal(a.id,b.id);
  assert.equal(a.deltaMinor,5000);
  assert.doesNotMatch(JSON.stringify(a),/private-invoice/);
  const other=observeExternalCostAlert(baseline,current,{...policy,increaseBps:1000},asOf);
  assert.equal(other.status,'candidate');
  assert.notEqual(a.id,other.id);
});
test('unknown never closes a previous alert and normal observation is not a resolution',()=>{
  const a=observeExternalCostAlert(baseline,current,policy,asOf);
  assert.equal(a.status,'candidate');
  const normal=observeExternalCostAlert(baseline,projection('2026-11-02','2026-11-03',10000),policy,asOf);
  assert.deepEqual(normal,{status:'no_signal',id:a.id});
  assert.deepEqual(observeExternalCostAlert(baseline,{status:'unknown',reason:'coverage_gap'},policy,asOf),{status:'unknown',reason:'incomplete_data'});
  assert.deepEqual(observeExternalCostAlert(baseline,projection('2026-11-02','2026-11-03',15000,'org-b'),policy,asOf),{status:'unknown',reason:'different_scope'});
});
