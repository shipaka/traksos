import test from 'node:test';
import assert from 'node:assert/strict';
import {sameRepairRevision,reportIsCurrent,submittedRepairMatches,repairDraftErrors,repairDraftFromRevision,repairTime} from '../../web/src/screens/stoRepairRevisionPresentation20261209.ts';
import {estimateAmounts} from '../../web/src/screens/stoRepairRevisionActions.ts';
const r={version:2,status:'sent',work:10050,parts:5000,workDiscount:50,partsDiscount:0,netWork:10000,netParts:5000,total:15000,reason:'Диагностика',submittedAt:'2026-12-09T10:00:00Z',decidedAt:null};
test('same total is not same revision composition or reason',()=>{
  assert.ok(sameRepairRevision(r,{...r}));
  assert.equal(sameRepairRevision(r,{...r,work:11050,parts:4000,netWork:11000,netParts:4000}),false);
  assert.equal(sameRepairRevision(r,{...r,reason:'Другая причина'}),false);
  assert.ok(submittedRepairMatches(r,{expectedVersion:1,amounts:r,reason:r.reason}));
  assert.equal(submittedRepairMatches({...r,status:'accepted'},{expectedVersion:1,amounts:r,reason:r.reason}),false);
});
test('final consent requires current report with exact ordered works and readiness',()=>{
  const work={readyAt:r.submittedAt,works:['Проверка','Ремонт']};
  const report={...work,matchesCurrentWork:true};
  assert.ok(reportIsCurrent(work,report));
  assert.equal(reportIsCurrent(work,null),false);
  assert.equal(reportIsCurrent(work,{...report,matchesCurrentWork:false}),false);
  assert.equal(reportIsCurrent(work,{...report,works:['Ремонт','Проверка']}),false);
});
test('draft copies exact kopecks without consent or reason and flags discount field',()=>{
  const draft=repairDraftFromRevision(r);
  assert.equal(draft.work,'100,50');
  assert.equal(draft.reason,'');
  assert.deepEqual(estimateAmounts(draft),{work:10050,parts:5000,workDiscount:50,partsDiscount:0});
  assert.ok(repairDraftErrors({...draft,workDiscount:'101'}).workDiscount);
  assert.match(repairTime('2026-12-09T10:00:00Z'),/13:00:00 МСК/);
});
