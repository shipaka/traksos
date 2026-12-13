import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isSubmittedPerformerReview,performerReviewLabel,performerOfferPlace} from '../../web/src/screens/performerReviewSearch20261211.ts';

test('only pending physical handoff or dispute belongs to review, not stale archive tags',()=>{
  for(const entry of [{status:'disputed'},{status:'pending_client'},{status:'awaiting_confirmation',unilateral_status:'pending_client'},{status:'awaiting_confirmation',unilateral_status:'disputed'}])assert.equal(isSubmittedPerformerReview(entry),true);
  for(const entry of [{status:'working'},{status:'awaiting_confirmation'},{status:'completed',unilateral_status:'disputed'},{status:'cancelled',unilateral_status:'pending_client'}])assert.equal(isSubmittedPerformerReview(entry),false);
});
test('a dispute does not claim that a response or payment is pending',()=>{
  assert.equal(performerReviewLabel({status:'disputed'}),'Спор рассматривается');
  assert.equal(performerReviewLabel({status:'awaiting_confirmation',unilateral_status:'pending_client'}),'Ожидаем подтверждения клиента');
});
test('visible offer place falls back to a nonblank displayed region',()=>{
  assert.equal(performerOfferPlace({address:'  Дорога 7  ',estimate:{zoneName:'Регион'}}),'Дорога 7');
  assert.equal(performerOfferPlace({address:' ',estimate:{zoneName:'  Регион  '}}),'Регион');
  assert.equal(performerOfferPlace({address:null,estimate:{zoneName:' '}}),'Адрес уточняется');
});
