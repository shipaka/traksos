import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileShopReceiving} from '../src/domain/shopReceivingReconciliation.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),productId=id(2);
const order={orderId,items:[{productId,name:'Filter',brand:'A',article:'123',qty:5,price:100,inStock:false,leadDays:2}]};
const common=(sequence:number)=>({eventId:id(100+sequence),orderId,sequence,actorId:id(3),observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[id(4)]});
const line=(n:number,quantity:number)=>({lineId:id(n),orderProductId:productId,brand:'A',article:'123',quantity,condition:'intact',decision:'accepted',evidenceRefs:[]});
const batch=(sequence:number,lines:unknown[])=>({...common(sequence),kind:'batch',lines});
const close=(sequence:number)=>({...common(sequence),kind:'delivery_closed'});
const ret=(sequence:number,receiptLineId:string,quantity:number)=>({...common(sequence),kind:'return',receiptLineId,quantity});
test('partial delivery is not a confirmed shortage; second batch completes',()=>{
  const first=reconcileShopReceiving(order,[batch(1,[line(10,2)])]);
  assert.equal(first.lines[0].outstanding,3);
  assert.equal(first.lines[0].deliveryShortage,null);
  assert.equal(first.hasOpenDiscrepancy,false);
  const complete=reconcileShopReceiving(order,[batch(1,[line(10,2)]),batch(2,[line(11,3)]),close(3)]);
  assert.equal(complete.lines[0].acceptedNet,5);
  assert.equal(complete.lines[0].deliveryShortage,0);
  assert.equal(complete.financialOrStockEffect,'none');
});
test('substitution, damage and unknown condition are explicit and cannot satisfy an order',()=>{
  const alternative={...line(10,2),brand:'B',decision:'held'};
  const damage={...line(11,1),condition:'damaged',decision:'rejected'};
  const unknown={...line(12,1),condition:'unknown',decision:'held'};
  const r=reconcileShopReceiving(order,[batch(1,[alternative,damage,unknown]),close(2)]);
  assert.equal(r.lines[0].differentIdentity,2);
  assert.equal(r.lines[0].damaged,1);
  assert.equal(r.lines[0].unknownCondition,1);
  assert.equal(r.lines[0].acceptedNet,0);
  assert.equal(r.lines[0].deliveryShortage,5);
  assert.equal(r.hasOpenDiscrepancy,true);
  for(const row of [alternative,damage,unknown])assert.throws(()=>reconcileShopReceiving(order,[batch(1,[{...row,decision:'accepted'}])]),/unverified_acceptance/);
});
test('legacy missing article is not reconstructed from mutable current catalog',()=>{
  const legacy={...order,items:[{...order.items[0],article:undefined,brand:undefined}]};
  const r=reconcileShopReceiving(legacy,[batch(1,[{...line(10,2),decision:'held'}])]);
  assert.equal(r.lines[0].unknownIdentity,2);
  assert.throws(()=>reconcileShopReceiving(legacy,[batch(1,[line(10,2)])]),/unverified_acceptance/);
});
test('returns apply to exact observed lines and cannot exceed observed quantity',()=>{
  const events=[batch(1,[line(10,5)]),close(2),ret(3,id(10),2)];
  const r=reconcileShopReceiving(order,events);
  assert.equal(r.lines[0].acceptedReturned,2);
  assert.equal(r.lines[0].acceptedNet,3);
  assert.equal(r.lines[0].deliveryShortage,2);
  assert.throws(()=>reconcileShopReceiving(order,[...events,ret(4,id(10),4)]),/invalid_return/);
  assert.throws(()=>reconcileShopReceiving(order,[ret(1,id(10),1)]),/invalid_return/);
});
test('unallocated extras never count as accepted or imply stock',()=>{
  const extra={...line(10,2),orderProductId:null,decision:'held'};
  const r=reconcileShopReceiving(order,[batch(1,[extra]),ret(2,id(10),1)]);
  assert.deepEqual(r.unallocated,{observed:2,returned:1,remaining:1});
  assert.equal(r.lines[0].acceptedNet,0);
  assert.throws(()=>reconcileShopReceiving(order,[batch(1,[{...extra,decision:'accepted'}])]),/unverified_acceptance/);
});
test('exact scope, sequence, duplicate lines and closure are fail closed',()=>{
  assert.throws(()=>reconcileShopReceiving(order,[batch(2,[line(10,1)])]),/event_scope_or_sequence/);
  assert.throws(()=>reconcileShopReceiving(order,[{...batch(1,[line(10,1)]),orderId:id(99)}]),/event_scope_or_sequence/);
  assert.throws(()=>reconcileShopReceiving(order,[batch(1,[line(10,1),line(10,1)])]),/duplicate_receipt_line/);
  assert.throws(()=>reconcileShopReceiving(order,[batch(1,[{...line(10,1),orderProductId:id(99)}])]),/foreign_order_line/);
  assert.throws(()=>reconcileShopReceiving(order,[close(1),batch(2,[line(10,1)])]),/batch_after_closure/);
  assert.throws(()=>reconcileShopReceiving(order,[{...close(1),evidenceRefs:[]}]),/invalid_closure/);
});

test('return of accepted stock cannot hide a separate held intact line',()=>{
  const held={...line(11,1),decision:'held'};
  const r=reconcileShopReceiving(order,[batch(1,[line(10,5),held]),ret(2,id(10),1)]);
  assert.equal(r.lines[0].acceptedReturned,1);
  assert.equal(r.lines[0].heldRemaining,1);
  assert.equal(r.hasOpenDiscrepancy,true);
  const resolved=reconcileShopReceiving(order,[batch(1,[line(10,5),held]),ret(2,id(11),1)]);
  assert.equal(resolved.lines[0].heldRemaining,0);
  assert.equal(resolved.lines[0].acceptedNet,5);
  assert.equal(resolved.hasOpenDiscrepancy,false);
});
