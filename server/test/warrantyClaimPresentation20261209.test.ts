import test from 'node:test';
import assert from 'node:assert/strict';
import {actorCaption,eventMatches,warrantyActions,warrantyDate,warrantyNext} from '../../web/src/screens/warrantyClaimPresentation20261209.ts';
test('warranty decisions have their own 3000 character limit and distinct labels',()=>{
  assert.equal(warrantyActions.decide.max,3000);
  assert.equal(warrantyActions.appeal.min,20);
  assert.equal(warrantyActions.evidence.min,5);
  assert.equal(new Set(Object.values(warrantyActions).map(a=>a.button)).size,4);
});
test('recovery requires matching action, actor, note and choice; counts duplicate receipts',()=>{
  const events=[{actorId:'u',event:'evidence_added',data:{note:'текст'}},{actorId:'v',event:'evidence_added',data:{note:'текст'}},{actorId:'u',event:'decision_recorded',data:{note:'текст',decision:'not_fault'}}];
  assert.equal(eventMatches(events,'u','evidence',' текст '),1);
  assert.equal(eventMatches(events,'u','decide','текст','partial_refund'),0);
  assert.equal(eventMatches(events,'u','decide','текст','not_fault'),1);
  assert.equal(eventMatches([...events,events[0]],'u','evidence','текст'),2);
});
test('actor and date labels do not invent missing information',()=>{
  assert.equal(actorCaption(undefined),'Участник претензии');
  assert.equal(actorCaption('performer'),'Исполнитель');
  assert.equal(warrantyDate('invalid'),'Дата не подтверждена');
  assert.match(warrantyDate('2026-12-09T05:00:00Z'),/08:00.*МСК/);
});
test('decision is not presented as execution, appeal as independent review',()=>{
  assert.match(warrantyNext('decision_recorded',false,false),/отдельно/);
  assert.match(warrantyNext('appealed',true,false),/другим сотрудником/);
});
