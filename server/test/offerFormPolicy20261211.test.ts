import {test} from 'node:test';
import assert from 'node:assert/strict';
import {offerReviewPriceLabel, offerCardActions, offerConflictRequiresReadback, offerReadbackMatches} from '../../web/src/screens/offerFormPolicy20261211.ts';

test('QA24H-02-08: a submitted offer can be withdrawn even in compact PC cards, not accepted again', () => {
  for (const compact of [false, true]) {
    assert.deepEqual(offerCardActions(105000, compact, 90000, 120000), {accept:false, edit:true, withdraw:true, skip:false});
    assert.deepEqual(offerCardActions(105000, compact, 105000, 105000), {accept:false, edit:false, withdraw:true, skip:false});
  }
});
test('QA24H-02-08: a new offer retains accept and normal noncompact skip', () => {
  assert.deepEqual(offerCardActions(null, false, 90000, 120000), {accept:true, edit:true, withdraw:false, skip:true});
  assert.deepEqual(offerCardActions(undefined, true, 100000, 100000), {accept:true, edit:false, withdraw:false, skip:false});
});
test('QA24H-02-04: server conflict requires readback, not an automatic write retry', () => {
  for(const code of ['too_late','auction_closed'])assert.equal(offerConflictRequiresReadback(409,code),true);
  for(const code of ['performer_ineligible','performer_reserved','busy','offline','different_conflict'])assert.equal(offerConflictRequiresReadback(409,code),false);
  assert.equal(offerConflictRequiresReadback(409, 'session_changed'), false);
  assert.equal(offerConflictRequiresReadback(409, 'request_aborted'), false);
  assert.equal(offerConflictRequiresReadback(503, 'unavailable'), false);
  assert.equal(offerConflictRequiresReadback(403, 'forbidden'), false);
});

test('same-value offer readback requires one exact authorized row including price and limits', () => {
  const limits={usual:100000,floor:90000,ceil:120000};
  const row={order_id:'a',my_price:105000,limits};
  assert.equal(offerReadbackMatches([row],'a',105000,limits),true);
  for(const rows of [null,[],[row,row],[{...row,order_id:'b'}],[{...row,my_price:110000}],[{...row,limits:{...limits,ceil:130000}}],[{order_id:'a',limits}]])
    assert.equal(offerReadbackMatches(rows,'a',105000,limits),false);
  assert.equal(offerReadbackMatches([{...row,my_price:null}],'a',undefined,limits),true);
});

test('customer and performer use the same service captions and do not infer an unknown service',()=>{
  assert.equal(offerReviewPriceLabel('electric'),'Выезд');
  assert.equal(offerReviewPriceLabel('consult'),'Консультация');
  assert.equal(offerReviewPriceLabel('tow'),'Перевозка');
  for(const key of [undefined,null,'__proto__','unlisted'])assert.equal(offerReviewPriceLabel(key),null);
});
