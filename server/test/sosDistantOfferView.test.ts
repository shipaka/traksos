import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeDistantOffers,decodeDistantReceipt,formatDistantPrice} from '../../web/src/screens/sosDistantOfferView.ts';

const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const o={offerId:id(1),orderId:id(2),customerId:id(3),performerId:id(4),
  revision:1,searchGeneration:'12',service:'electric',pricingSnapshotId:id(5),
  callOutTotalKopecks:210099,currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',
  expiresAt:'2026-12-03T09:00:00.000Z',arrivalFrom:'2026-12-04T08:00:00.000Z',
  arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:null};
const now=Date.parse('2026-12-03T08:20:00.000Z');
const decode=(offers:unknown[],acceptedIntent=false,at=now)=>decodeDistantOffers({offers,acceptedIntent},o.orderId,o.customerId,at);
test('strict DTO and exact account/order binding',()=>{
  assert.deepEqual(decode([o]),{offers:[o],acceptedIntent:false});
  for(const row of [{...o,customerId:id(9)},{...o,orderId:id(9)},
    {...o,currency:'USD'},{...o,callOutTotalKopecks:1.2},{...o,arrivalFrom:o.arrivalTo},
    {...o,service:'consult'},{...o,phone:'private'}])assert.equal(decode([row]),null);
  assert.equal(decode([o,o]),null);
  assert.equal(decode([o,{...o,offerId:id(8),searchGeneration:'13'}]),null);
  assert.equal(decode([o],true),null);
});
test('expiry and receipt do not imply dispatch or payment',()=>{
  assert.deepEqual(decode([o],false,Date.parse(o.expiresAt)),{offers:[],acceptedIntent:false});
  assert.deepEqual(decode([],true),{offers:[],acceptedIntent:true});
  const receipt={kind:'accepted_intent',decidedAt:o.offeredAt,replayed:false};
  assert.deepEqual(decodeDistantReceipt(receipt,'accept'),receipt);
  assert.equal(decodeDistantReceipt(receipt,'decline'),null);
  assert.equal(decodeDistantReceipt({...receipt,assigned:true},'accept'),null);
  assert.match(formatDistantPrice(210099),/2\s?100,99 ₽/);
  assert.equal(formatDistantPrice(-1),'—');
});
