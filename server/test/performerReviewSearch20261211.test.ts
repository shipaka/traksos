import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isSubmittedPerformerReview,performerReviewLabel,performerReviewHeading,performerOfferPlace} from '../../web/src/screens/performerReviewSearch20261211.ts';

test('QA24H-02-09: submitted disputes and pending client are not physical dispatch',()=>{
  const dispute={status:'awaiting_confirmation',unilateral_status:'disputed'};
  assert.equal(isSubmittedPerformerReview(dispute),true);
  assert.equal(isSubmittedPerformerReview({status:'awaiting_confirmation',unilateral_status:'pending_client'}),true);
  assert.equal(isSubmittedPerformerReview({status:'disputed'}),true);
  assert.equal(isSubmittedPerformerReview({status:'working'}),false);
  assert.equal(isSubmittedPerformerReview({status:'awaiting_confirmation'}),false);
});
test('QA24H-37-03: dispute-only heading does not claim that client response is pending',()=>{
  const dispute={status:'awaiting_confirmation',unilateral_status:'disputed'};
  assert.equal(performerReviewHeading([dispute]),'Сданные работы на проверке · 1');
  assert.equal(performerReviewLabel(dispute),'Спор рассматривается');
  assert.equal(performerReviewLabel({unilateral_status:'pending_client'}),'Ожидаем подтверждения клиента');
});
test('QA24H-37-01: visible offer place uses the same address or zone fallback',()=>{
  assert.equal(performerOfferPlace({address:'Адрес',estimate:{zoneName:'Зона'}}),'Адрес');
  assert.equal(performerOfferPlace({address:'',estimate:{zoneName:'Учебный регион'}}),'Учебный регион');
  assert.equal(performerOfferPlace({}),'Адрес уточняется');
});
