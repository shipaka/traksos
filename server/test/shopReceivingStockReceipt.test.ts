import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import type {Queryable} from '../src/db/index.ts';
import {receivingDigest} from '../src/services/shopReceivingStore.ts';
import {assertReceivingStockReceipt,verifyReceivingStockSource,exactReceivingStockProof,type ReceivingStockProof} from '../src/services/shopReceivingStockReceipt.ts';
import type {ReceivingEvent} from '../src/domain/shopReceivingReconciliation.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'fixture',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:id(2),skuId:id(3)},action={kind:'received' as const,receiptRef:id(4),quantity:2,reason:'Verified intake'};
const order={id:id(5),client_id:id(6),created_by:id(6),vehicle_id:null,status:'ready',created_at:'2026-12-01T09:00:00Z',
  items:[{productId:id(7),name:'Filter',brand:'A',article:'123',qty:5,price:100,inStock:false}]};
const snapshotHash=receivingDigest({orderId:order.id,clientId:order.client_id,createdBy:order.created_by,vehicleId:order.vehicle_id,
  createdAt:new Date(order.created_at).toISOString(),items:order.items});
const batch:Extract<ReceivingEvent,{kind:'batch'}>={kind:'batch',orderId:order.id,eventId:id(8),actorId:id(6),sequence:1,
  observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[],lines:[
    {lineId:id(9),orderProductId:id(7),brand:'A',article:'123',quantity:2,condition:'intact',decision:'accepted',evidenceRefs:[]}]};
const row=(e:ReceivingEvent,attestationId=id(10))=>({sequence:e.sequence,event_id:e.eventId,actor_id:e.actorId,
  legal_scope:'period-1',snapshot_hash:snapshotHash,event_hash:receivingDigest(e),payload:e,attestation_id:attestationId});
const proof:ReceivingStockProof={...scope,receiptRef:action.receiptRef,actorId:actor.id,quantity:2,orderId:order.id,
  clientId:order.client_id,legalScope:'period-1',snapshotHash,eventId:batch.eventId,eventHash:receivingDigest(batch),
  receiptLineId:id(9),productId:id(7),attestationId:id(10),verified:true};
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
test('exact canonical receipt line is eligible for existing received action, no stock mutation',()=>{
  assert.deepEqual(exactReceivingStockProof(proof,actor.id,scope,action),proof);
  assert.deepEqual(verifyReceivingStockSource(order,[row(batch)],proof),
    {orderId:order.id,eventId:batch.eventId,receiptLineId:id(9),quantity:2});
  for(const delta of [{actorId:id(99)},{skuId:id(99)},{organizationId:id(99)},{quantity:1},{receiptRef:id(99)},{verified:false}])
    assert.equal(exactReceivingStockProof({...proof,...delta},actor.id,scope,action),null);
});
test('source snapshot, attestation and sequence cannot be silently changed',()=>{
  assert.throws(()=>verifyReceivingStockSource({...order,items:[{...order.items[0],qty:6}]},[row(batch)],proof),status(409));
  assert.throws(()=>verifyReceivingStockSource(order,[row(batch,id(99))],proof),status(409));
  assert.throws(()=>verifyReceivingStockSource(order,[{...row(batch),sequence:2}],proof),status(409));
  assert.throws(()=>verifyReceivingStockSource(order,[{...row(batch),legal_scope:'other'}],proof),status(409));
});
test('returned line or total overreceipt must be reviewed, not automatically stocked',()=>{
  const ret:ReceivingEvent={kind:'return',orderId:order.id,eventId:id(11),actorId:id(6),sequence:2,
    observedAt:'2026-12-01T11:00:00Z',evidenceRefs:[id(12)],receiptLineId:id(9),quantity:1};
  assert.throws(()=>verifyReceivingStockSource(order,[row(batch),row(ret,id(13))],proof),status(409));
  const extra:ReceivingEvent={...batch,eventId:id(14),sequence:2,lines:[{...batch.lines[0],lineId:id(15),quantity:4}]};
  assert.throws(()=>verifyReceivingStockSource(order,[row(batch),row(extra,id(16))],proof),status(409));
  const held:ReceivingEvent={...batch,lines:[{...batch.lines[0],decision:'held'}]};
  assert.throws(()=>verifyReceivingStockSource(order,[row(held)],{...proof,eventHash:receivingDigest(held)}),status(409));
});
test('same transaction verifier refuses cross-stream receipt reuse; existing store owns replay',async()=>{
  let used:{organization_id:string;sku_id:string;quantity:unknown}[]=[];
  const q={one:async(sql:string)=>{assert.match(sql,/from shop_orders.*for update/s);return order;},
    query:async(sql:string)=>{if(sql.includes('from shop_receiving_events'))return [row(batch)];
      assert.match(sql,/from fleet_own_stock_events/);return used;}} as unknown as Queryable;
  const authority=async(tx:Queryable)=>{assert.equal(tx,q);return proof;};
  assert.equal((await assertReceivingStockReceipt(q,actor,scope,action,authority)).quantity,2);
  used=[{organization_id:scope.organizationId,sku_id:scope.skuId,quantity:2}];
  assert.ok(await assertReceivingStockReceipt(q,actor,scope,action,authority));
  used=[{organization_id:id(99),sku_id:scope.skuId,quantity:2}];
  await assert.rejects(assertReceivingStockReceipt(q,actor,scope,action,authority),status(409));
  await assert.rejects(assertReceivingStockReceipt(q,actor,scope,action,async()=>null),status(403));
});
