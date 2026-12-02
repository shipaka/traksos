import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetProcurement,ProcurementError,type ProcurementEvent} from '../src/domain/fleetProcurement.ts';
const scope={organizationId:'org',requestId:'request'};
const b=(id:string,atMs:number,actorId='mechanic')=>({id,atMs,actorId});
const lines=[{lineId:'a',skuId:'sku-a',quantity:4,unitPriceKopecks:12500,demandRef:'d1'},
  {lineId:'b',skuId:'sku-b',quantity:2,unitPriceKopecks:25000,demandRef:'d2'}];
const draft:ProcurementEvent={...b('1',1),kind:'drafted',lines,reason:'Ведомость'};
const submit:ProcurementEvent={...b('2',2),kind:'submitted'};
const approve:ProcurementEvent={...b('3',3,'owner'),kind:'approved',basis:'Согласовано',limitKopecks:120000,approvedTotalKopecks:100000};
const receipt:ProcurementEvent={...b('4',4,'warehouse'),kind:'receipt_linked',lineId:'a',quantity:3,stockEventId:'receipt-1'};
const project=(events:ProcurementEvent[])=>projectFleetProcurement(scope,events,100);
const code=(c:string)=>(e:unknown)=>e instanceof ProcurementError&&e.code===c;
test('exact kopeck total, approval limit, independent approver',()=>{
  assert.equal(project([draft,submit,approve]).approvedTotalKopecks,100000);
  assert.throws(()=>project([draft,submit,{...approve,limitKopecks:99999}]),code('purchase_limit_exceeded'));
  assert.throws(()=>project([draft,submit,{...approve,actorId:'mechanic'}]),code('independent_approval_required'));
  assert.throws(()=>project([draft,submit,{...approve,approvedTotalKopecks:99999}]),code('purchase_limit_exceeded'));
});
test('partial receipt and completion do not create stock movements or payment',()=>{
  const partial=project([draft,submit,approve,receipt]);
  assert.equal(partial.state,'partially_received');assert.equal(partial.lines[0].remainingQuantity,1);
  const done=project([draft,submit,approve,receipt,{...receipt,...b('5',5),quantity:1,stockEventId:'r2'},
    {...receipt,...b('6',6),lineId:'b',quantity:2,stockEventId:'r3'}]);
  assert.equal(done.state,'received');assert.equal(done.stockMovementCreated,false);
  assert.equal(done.paymentCreated,false);assert.equal(done.supplierOrderCreated,false);
});
test('no receipt before approval, duplicate receipt or overdelivery',()=>{
  assert.throws(()=>project([draft,submit,receipt]),code('purchase_not_receivable'));
  assert.throws(()=>project([draft,submit,approve,receipt,{...receipt,...b('5',5)}]),code('invalid_purchase_receipt'));
  assert.throws(()=>project([draft,submit,approve,receipt,{...receipt,...b('5',5),stockEventId:'r2',quantity:2}]),code('purchase_overreceipt'));
});
test('shortage close requires reason and preserves missing quantities',()=>{
  const close:ProcurementEvent={...b('5',5,'owner'),kind:'closed_short',reason:'Недопоставка'};
  const r=project([draft,submit,approve,receipt,close]);
  assert.equal(r.state,'closed_short');assert.equal(r.lines[1].remainingQuantity,2);
  assert.throws(()=>project([draft,submit,approve,receipt,{...close,reason:''}]),code('invalid_purchase_transition'));
  assert.throws(()=>project([draft,submit,approve,receipt,close,{...receipt,...b('6',6),stockEventId:'r2'}]),code('purchase_not_receivable'));
});
test('cannot edit submitted lines or silently cancel approved request',()=>{
  assert.throws(()=>project([draft,submit,{...draft,...b('3',3),kind:'revised'}]),code('purchase_not_editable'));
  assert.throws(()=>project([draft,submit,approve,{...b('4',4),kind:'cancelled',reason:'Отмена'}]),code('invalid_purchase_transition'));
});
test('duplicates, noninteger quantity and unsafe money fail closed',()=>{
  assert.throws(()=>project([{...draft,lines:[lines[0],{...lines[1],skuId:'sku-a'}]}]),code('invalid_purchase_line'));
  assert.throws(()=>project([{...draft,lines:[{...lines[0],quantity:1.5}]}]),code('invalid_purchase_line'));
  assert.throws(()=>project([{...draft,lines:[{...lines[0],unitPriceKopecks:Number.MAX_SAFE_INTEGER}]}]),code('purchase_amount_overflow'));
});
