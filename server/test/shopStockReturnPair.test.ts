import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchStockReturnPair} from '../src/domain/shopStockReturnPair.ts';
import type {SupplierReturnContext} from '../src/domain/shopSupplierReturn.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const context:SupplierReturnContext={orderId:id(1),clientId:id(2),actorId:id(3),legalScope:'period-1',
  authorityRevision:'acl-1',receiptLineId:id(4),sourceEventId:id(5),sourceEventHash:'a'.repeat(64),
  sourceAttestationId:id(6),returnEventId:id(7),returnEventHash:'b'.repeat(64),receivingVersion:2,
  observedQuantity:10,priorSupplierReturns:2,requestedQuantity:3};
const scope={organizationId:id(8),skuId:id(9)};
const custody={...context,...scope,verified:true,custody:'stocked',stockReceiptRef:id(10),stockEventId:id(11),
  stockVersion:5,stockInitialized:true,stockOnHand:20,stockReserved:15,stockQuarantine:2,
  lineFree:3,lineReserved:2,lineIssued:2,lineQuarantine:1,lineUnavailable:0,procurement:'not_linked'};
const command={eventId:id(12),expectedVersion:5,action:{kind:'supplier_returned',stockReceiptEventId:id(11),
  returnRef:id(13),quantity:3,reason:'Возврат поставщику'}};
const binding={verified:true,...scope,actorId:context.actorId,orderId:context.orderId,clientId:context.clientId,
  legalScope:context.legalScope,authorityRevision:context.authorityRevision,receiptLineId:context.receiptLineId,
  sourceEventId:context.sourceEventId,sourceEventHash:context.sourceEventHash,sourceAttestationId:context.sourceAttestationId,
  stockReceiptRef:id(10),stockReceiptEventId:id(11),stockReturnEventId:id(12),returnRef:id(13),
  receivingReturnEventId:context.returnEventId,receivingReturnEventHash:context.returnEventHash,
  receivingVersion:2,stockVersion:5,quantity:3,stockReason:command.action.reason,procurement:'not_linked'};
test('exact independently supplied pair is eligible for atomic preflight only',()=>{
  assert.deepEqual(matchStockReturnPair(context,custody,scope,command,binding),binding);
});
test('linked procurement, unknown or insufficient line custody never passes',()=>{
  for(const p of [{...custody,procurement:'linked'},{...custody,procurement:'unknown'},
    {...custody,stockOnHand:17},{...custody,stockInitialized:false},null])
    assert.equal(matchStockReturnPair(context,p,scope,command,binding),null);
});
test('independent source, event, version, actor and allocation mismatches deny',()=>{
  for(const delta of [{sourceEventHash:'c'.repeat(64)},{sourceAttestationId:id(99)},{receiptLineId:id(99)},
    {receivingReturnEventHash:'c'.repeat(64)},{receivingVersion:3},{stockVersion:4},
    {stockReceiptRef:id(99)},{stockReturnEventId:id(99)},{returnRef:id(99)},
    {authorityRevision:'acl-2'},{actorId:id(99)},{quantity:2},{verified:false},{extra:true}])
    assert.equal(matchStockReturnPair(context,custody,scope,command,{...binding,...delta}),null);
});
test('command cannot substitute receipt, SKU, quantity, or movement identity',()=>{
  for(const delta of [{stockReceiptEventId:id(99)},{quantity:2},{returnRef:id(99)},{reason:'Подмена причины'},{reason:' '+command.action.reason}])
    assert.equal(matchStockReturnPair(context,custody,scope,{...command,action:{...command.action,...delta}},binding),null);
  assert.equal(matchStockReturnPair(context,custody,{...scope,skuId:id(99)},command,binding),null);
  assert.equal(matchStockReturnPair(context,custody,scope,{...command,expectedVersion:4},binding),null);
  assert.equal(matchStockReturnPair(context,custody,scope,{...command,eventId:id(11)},binding),null);
});
test('outside-stock observation does not authorize stock movement',()=>{
  assert.equal(matchStockReturnPair(context,{...context,verified:true,custody:'never_stocked',outsideStockAvailable:3},scope,command,binding),null);
});
