import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeExecutionView,executionCopy} from '../../web/src/screens/sosDistantExecutionView.ts';
const checkedAt='2026-12-03T08:20:00.000Z';
test('readiness view accepts exact state and timestamp only',()=>{
  for(const state of Object.keys(executionCopy))assert.deepEqual(decodeExecutionView({state,checkedAt}),{state,checkedAt});
  for(const raw of [null,{state:'assigned',checkedAt},{state:'ready_for_review',checkedAt,paid:true},
    {state:'ready_for_review',checkedAt:'2026-02-31T08:20:00.000Z'},{state:'ready_for_review',checkedAt:'today'}])
    assert.equal(decodeExecutionView(raw),null);
});
test('successful readiness is not represented as assignment or payment',()=>{
  assert.match(executionCopy.ready_for_review.description,/не назначение/);
  assert.match(executionCopy.payment_review_required.description,/Списание не выполняется/);
});
