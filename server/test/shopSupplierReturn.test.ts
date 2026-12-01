import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planSupplierReturn,supplierReturnLine,type SupplierReturnContext} from '../src/domain/shopSupplierReturn.ts';
import type {ReceivingEvent} from '../src/domain/shopReceivingReconciliation.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const c:SupplierReturnContext={orderId:id(1),clientId:id(2),actorId:id(3),legalScope:'period-1',authorityRevision:'acl-1',
  receiptLineId:id(4),sourceEventId:id(5),sourceEventHash:'a'.repeat(64),sourceAttestationId:id(6),
  returnEventId:id(7),returnEventHash:'b'.repeat(64),receivingVersion:2,observedQuantity:10,priorSupplierReturns:2,requestedQuantity:3};
const outside={...c,verified:true,custody:'never_stocked',outsideStockAvailable:6};
const stocked={...c,verified:true,custody:'stocked',organizationId:id(8),skuId:id(9),stockReceiptRef:id(10),stockEventId:id(11),
  stockVersion:5,stockInitialized:true,stockOnHand:20,stockReserved:15,stockQuarantine:2,
  lineFree:3,lineReserved:2,lineIssued:2,lineQuarantine:1,lineUnavailable:0,procurement:'linked'};
test('only independent never-stocked proof allows an observation without stock movement',()=>{
  const plan=planSupplierReturn(c,outside);
  assert.equal(plan.status,'outside_stock');assert.equal(plan.maximum,6);assert.equal(plan.remaining,8);
  assert.equal(plan.canRecordWithoutStockMovement,true);
  assert.equal(plan.financialEffect,'none');
  assert.equal(planSupplierReturn(c,{...outside,outsideStockAvailable:2}).status,'insufficient');
  assert.equal(planSupplierReturn(c,{...outside,outsideStockAvailable:9}).status,'unknown');
});
test('stocked quantity ceiling accounts for exact line custody and aggregate reservations',()=>{
  const plan=planSupplierReturn(c,stocked);
  assert.equal(plan.maximum,3);assert.equal(plan.status,'requires_stock_movement');
  assert.equal(plan.requiresProcurementReview,true);assert.equal(plan.canRecordWithoutStockMovement,false);
  const tight=planSupplierReturn(c,{...stocked,stockOnHand:17});
  // lineFree+lineReserved still fits on hand; only two aggregate units free.
  assert.equal(tight.maximum,2);assert.equal(tight.status,'insufficient');
  assert.equal(planSupplierReturn(c,{...stocked,lineFree:4}).status,'unknown');
  assert.equal(planSupplierReturn(c,{...stocked,stockInitialized:false}).status,'unknown');
  assert.equal(planSupplierReturn(c,{...stocked,procurement:'unknown'}).status,'unknown');
});
test('missing or stale scope, observation, request and previous returns all fail closed',()=>{
  assert.equal(planSupplierReturn(c,null).maximum,null);
  for(const delta of [{orderId:id(99)},{receiptLineId:id(99)},{sourceEventHash:'c'.repeat(64)},
    {returnEventHash:'c'.repeat(64)},{authorityRevision:'other'},{receivingVersion:3},{priorSupplierReturns:1},{requestedQuantity:1},{verified:false}])
    assert.equal(planSupplierReturn(c,{...outside,...delta}).canRecordWithoutStockMovement,false);
});
test('other receipt lines do not reduce this line remaining; excessive returns rejected',()=>{
  const batch:ReceivingEvent={kind:'batch',orderId:c.orderId,eventId:c.sourceEventId,actorId:c.actorId,
    sequence:1,observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[],lines:[
      {lineId:c.receiptLineId,orderProductId:id(12),brand:'A',article:'1',quantity:10,condition:'intact',decision:'accepted',evidenceRefs:[]},
      {lineId:id(13),orderProductId:id(12),brand:'A',article:'1',quantity:8,condition:'intact',decision:'accepted',evidenceRefs:[]}]};
  const ret:Extract<ReceivingEvent,{kind:'return'}>={kind:'return',orderId:c.orderId,eventId:id(14),actorId:c.actorId,
    sequence:2,observedAt:'2026-12-01T11:00:00Z',evidenceRefs:[id(15)],receiptLineId:c.receiptLineId,quantity:2};
  const other={...ret,eventId:id(16),sequence:3,receiptLineId:id(13),quantity:5};
  const next={...ret,eventId:c.returnEventId,sequence:4,quantity:3};
  assert.deepEqual(supplierReturnLine([batch,ret,other],next),{source:batch,observedQuantity:10,priorSupplierReturns:2});
  assert.throws(()=>supplierReturnLine([batch,ret,other],{...next,quantity:9}));
});
