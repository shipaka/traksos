import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeGrantPreview,decodeGrantInbox,decodeGrantAction,grantKey} from '../../web/src/screens/sosDistantPerformerView.ts';
const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const offer={orderId:id(1),offerId:id(100),revision:1,service:'electric',callOutTotalKopecks:210000,
  currency:'RUB',arrivalFrom:'2026-12-04T08:00:00.000Z',arrivalTo:'2026-12-04T10:00:00.000Z',
  expiresAt:'2026-12-03T09:00:00.000Z',roadEtaMinutes:null,compensation:{grossCallOutKopecks:200000,performerCommissionKopecks:10000,performerNetCallOutKopecks:190000},digest:'a'.repeat(64)};
const item={offer,state:'pending',customerDecision:null,mayWithdraw:false};
test('preview strict projection, exact scope and integer amount',()=>{
  const v=decodeGrantPreview(offer);
  assert.ok(v);
  assert.deepEqual(grantKey(v),{orderId:offer.orderId,offerId:offer.offerId,revision:1});
  for(const raw of [{...offer,customerId:id(5)},{...offer,callOutTotalKopecks:-1},
    {...offer,currency:'USD'},{...offer,digest:'bad'},{...offer,arrivalTo:offer.arrivalFrom}])
    assert.equal(decodeGrantPreview(raw),null);
  assert.equal(decodeGrantPreview(offer,{...grantKey(v),revision:2}),null);
});
test('strict inbox sequence, cursor and independent decision history',()=>{
  assert.ok(decodeGrantInbox({items:[item],next:null},null));
  assert.equal(decodeGrantInbox({items:[item,item],next:null},null),null);
  assert.equal(decodeGrantInbox({items:[item],next:{offerId:id(100),revision:1}},null),null);
  assert.equal(decodeGrantInbox({items:[item],next:null},{offerId:id(100),revision:1}),null);
  assert.equal(decodeGrantInbox({items:[{...item,state:'accepted_intent'}],next:null},null),null);
  assert.ok(decodeGrantInbox({items:[{...item,state:'withdrawn',customerDecision:'accept'}],next:null},null));
  const items=Array.from({length:30},(_,i)=>({...item,offer:{...offer,offerId:id(100-i)}}));
  assert.ok(decodeGrantInbox({items,next:{offerId:id(71),revision:1}},null));
  assert.equal(decodeGrantInbox({items,next:{offerId:id(72),revision:1}},null),null);
});
test('compensation must reconcile; missing historical evidence cannot produce a confirmation digest',()=>{
  assert.equal(decodeGrantPreview({...offer,compensation:{...offer.compensation,performerNetCallOutKopecks:1}}),null);
  assert.equal(decodeGrantPreview({...offer,compensation:null}),null);
  assert.equal(decodeGrantPreview({...offer,digest:null}),null);
  assert.ok(decodeGrantPreview({...offer,compensation:null,digest:null}));
});
test('receipts are not assignment or payout acknowledgements',()=>{
  assert.equal(decodeGrantAction({kind:'published',replayed:false},'confirm'),true);
  assert.equal(decodeGrantAction({kind:'withdrawn',replayed:true},'withdraw'),true);
  assert.equal(decodeGrantAction({kind:'published',replayed:false,assigned:true},'confirm'),false);
  assert.equal(decodeGrantAction({kind:'withdrawn',replayed:true},'confirm'),false);
});
