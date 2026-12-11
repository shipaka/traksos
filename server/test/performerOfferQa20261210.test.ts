import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPerformerReview,incomingOfferSearchText,normalizePerformerSearch,performerOfferCardId,performerReadEvent} from '../../web/src/screens/performerOfferQa20261210.ts';

test('QA24H-02-02 restores both authorized reads on reconnect, not unrelated events',()=>{
  assert.equal(performerReadEvent('connection_restored','jobs'),true);
  assert.equal(performerReadEvent('connection_restored','offers'),true);
  assert.equal(performerReadEvent('order','jobs'),true);
  assert.equal(performerReadEvent('auction','offers'),true);
  assert.equal(performerReadEvent('auction','jobs'),false);
  assert.equal(performerReadEvent('balance','offers'),false);
});
test('QA24H-02-05/06 incoming search uses visible number, service, description and destination',()=>{
  const text=incomingOfferSearchText({number:741,order_id:'abc',address:'Москва',description:'КЗ',destination:'СТО 1'},'Эвакуатор');
  for(const q of ['№741','741','ЭВАКУАТОР','КЗ','СТО 1',' Москва '])assert.ok(text.includes(normalizePerformerSearch(q)),q);
  assert.equal(text.includes('чужая заявка'),false);
});
test('QA24H-02-03 result links address one stable action card per distinct order',()=>{
  assert.equal(performerOfferCardId('a/b'),performerOfferCardId('a/b'));
  assert.notEqual(performerOfferCardId('a/b'),performerOfferCardId('a%2Fb'));
});
test('QA24H-02-09 physically submitted work must not count as an active dispatch',()=>{
  assert.equal(isPerformerReview({status:'awaiting_confirmation',unilateral_status:'disputed'}),true);
  assert.equal(isPerformerReview({status:'awaiting_confirmation',unilateral_status:'pending_client'}),true);
  assert.equal(isPerformerReview({status:'disputed'}),true);
  assert.equal(isPerformerReview({status:'working'}),false);
  assert.equal(isPerformerReview({status:'awaiting_confirmation'}),false);
});
