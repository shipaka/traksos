import test from 'node:test';
import assert from 'node:assert/strict';
import {stageEvidence,clientConfirmed,adminResolved,validAdminReason,needsCompletionTimestamp} from '../../web/src/screens/orderStageEvidence20261209.ts';
const e=(type:string,min=0)=>({type,created_at:new Date(Date.UTC(2026,11,9,0,min)).toISOString()});
test('29-07: missing events do not turn terminal status into seven completed stages',()=>{
  assert.equal(stageEvidence([e('created')]).size,0);
  assert.deepEqual([...stageEvidence([e('created'),e('accepted',1),e('completed',2)]).keys()],['accepted','completed']);
});
test('29-10: new dispatch cycle cannot inherit old acceptance or departure',()=>{
  const result=stageEvidence([e('depart',2),e('accepted',1),e('performer_dropped',3),e('dispatch_started',4)]);
  assert.deepEqual([...result.keys()],['searching']);
  assert.deepEqual([...stageEvidence([e('accepted'),e('retry',2)]).keys()],['searching']);
});
test('29-08: dedupe closure only with equal timestamp; preserve distinct confirmation and completion',()=>{
  assert.equal(needsCompletionTimestamp(e('completed',2).created_at,[e('amount_confirmed',1)]),true);
  assert.equal(needsCompletionTimestamp(e('completed',1).created_at,[e('amount_confirmed',1)]),false);
  assert.equal(needsCompletionTimestamp('invalid',[]),false);
});
test('29-18: no cash collection claim without actual customer approval',()=>{
  assert.equal(clientConfirmed('awaiting_confirmation',[e('amount_proposed')]),false);
  assert.equal(clientConfirmed('completed',[e('completed')]),false);
  assert.equal(clientConfirmed('completed',[e('amount_confirmed')]),true);
  assert.equal(clientConfirmed('completed',[e('amount_confirmed'),e('amount_disputed',1)]),false);
  assert.equal(clientConfirmed('completed',[e('amount_confirmed'),e('retry',1)]),false);
});
test('29-03: blank cancellation explanation is invalid',()=>{
  for(const input of ['','   ',' a ','\n\t'])assert.equal(validAdminReason(input),false);
  assert.equal(validAdminReason('  Причина  '),true);
});

test('An administrative decision is neither customer confirmation nor proof of money received',()=>{
  assert.equal(adminResolved('completed',[e('resolved_complete')]),true);
  assert.equal(clientConfirmed('completed',[e('resolved_complete')]),false);
  assert.equal(clientConfirmed('completed',[e('amount_confirmed'),e('resolved_complete',1)]),false);
  assert.equal(adminResolved('completed',[e('resolved_complete'),e('amount_confirmed',1)]),false);
  assert.equal(adminResolved('cancelled',[e('resolved_complete')]),false);
});
