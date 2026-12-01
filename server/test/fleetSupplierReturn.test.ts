import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetOwnStock,StockHistoryError,type StockEvent} from '../src/domain/fleetOwnStock.ts';
const scope={organizationId:'org',skuId:'sku'};
const b=(id:string,atMs:number,quantity:number)=>({id,atMs,quantity,actorId:'staff',reason:'Proof'});
const count:StockEvent={...b('count',1,0),kind:'counted',countedOnHand:4,countedQuarantine:2,inventoryRef:'inv'};
const receipt:StockEvent={...b('receipt',2,5),kind:'received',receiptRef:'source'};
const reserve:StockEvent={...b('reserve',3,6),kind:'reserved',reservationId:'r',vehicleId:'v',demandRef:'d'};
const returned:StockEvent={...b('return',4,3),kind:'supplier_returned',stockReceiptEventId:'receipt',returnRef:'supplier-return-1'};
const project=(events:StockEvent[])=>projectFleetOwnStock(scope,events,100);
const code=(c:string)=>(e:unknown)=>e instanceof StockHistoryError&&e.code===c;
test('supplier return reduces available stock without consuming reservation or changing quarantine',()=>{
  const p=project([count,receipt,reserve,returned]);
  assert.equal(p.onHand,6);assert.equal(p.available,0);assert.equal(p.reserved,6);assert.equal(p.quarantine,2);
  assert.equal(p.reservations[0].remaining,6);assert.deepEqual(p.issues,[]);
});
test('receipt cap and return reference prevent double supplier return',()=>{
  const r={...returned,...b('second',5,2),returnRef:'supplier-return-2'};
  assert.equal(project([count,receipt,returned,r]).onHand,4);
  assert.throws(()=>project([count,receipt,returned,{...r,quantity:3}]),code('supplier_return_exceeds_receipt'));
  assert.throws(()=>project([count,receipt,returned,{...r,returnRef:returned.returnRef}]),code('supplier_return_reused'));
});
test('unknown receipt, uninitialized stock and reserved quantity block movement',()=>{
  assert.throws(()=>project([receipt,returned]),code('stock_not_initialized'));
  assert.throws(()=>project([count,receipt,{...returned,stockReceiptEventId:'unknown'}]),code('supplier_receipt_missing'));
  assert.throws(()=>project([count,receipt,reserve,{...returned,quantity:4}]),code('insufficient_stock'));
});
