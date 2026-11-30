import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetOwnStock,StockHistoryError,type StockEvent} from '../src/domain/fleetOwnStock.ts';
const scope={organizationId:'org',skuId:'sku'};
const b=(id:string,atMs:number,quantity:number)=>({id,atMs,quantity,actorId:'staff',reason:'Документ'});
const count:StockEvent={...b('1',1,0),kind:'counted',countedOnHand:10,countedQuarantine:0,inventoryRef:'count-1'};
const receive:StockEvent={...b('2',2,5),kind:'received',receiptRef:'receipt-line'};
const reserve:StockEvent={...b('3',3,8),kind:'reserved',reservationId:'r1',vehicleId:'truck',demandRef:'sheet-line'};
const issue:StockEvent={...b('4',4,6),kind:'issued',reservationId:'r1',issueId:'issue-1'};
const release:StockEvent={...b('5',5,2),kind:'released',reservationId:'r1'};
const returned:StockEvent={...b('6',6,2),kind:'returned',issueId:'issue-1',condition:'quarantine'};
const project=(events:StockEvent[])=>projectFleetOwnStock(scope,events,100);
const code=(c:string)=>(e:unknown)=>e instanceof StockHistoryError&&e.code===c;
test('uninitialized stock stays unknown until inventory count',()=>{
  assert.equal(project([]).available,null);
  assert.equal(project([receive]).available,null);
  assert.throws(()=>project([receive,reserve]),code('stock_not_initialized'));
  assert.equal(project([count]).available,10);
});
test('receive reserve issue release and quarantine return preserve balances',()=>{
  const r=project([count,receive,reserve,issue,release,returned]);
  assert.equal(r.onHand,9);assert.equal(r.reserved,0);assert.equal(r.available,9);
  assert.equal(r.quarantine,2);assert.equal(r.issues[0].vehicleId,'truck');
  assert.equal(r.issues[0].returned,2);assert.equal(r.reservations[0].remaining,0);
});
test('oversell and double issuance prevented by reservation balances',()=>{
  assert.throws(()=>project([count,reserve,{...reserve,...b('8',8,3),reservationId:'r2'}]),code('insufficient_stock'));
  assert.throws(()=>project([count,reserve,issue,{...issue,...b('9',9,3),issueId:'issue-2'}]),code('reservation_exceeded'));
  assert.throws(()=>project([count,reserve,issue,{...issue,...b('9',9,1)}]),code('issue_reused'));
});
test('return cannot exceed original issue; serviceable return does not recreate reserve',()=>{
  const r=project([count,reserve,issue,{...returned,condition:'serviceable'}]);
  assert.equal(r.onHand,6);assert.equal(r.reserved,2);assert.equal(r.available,4);
  assert.throws(()=>project([count,reserve,issue,returned,{...returned,...b('9',9,5)}]),code('return_exceeds_issue'));
});
test('writeoff cannot consume reserved stock; count cannot silently erase reservations',()=>{
  assert.throws(()=>project([count,reserve,{...b('9',9,3),kind:'written_off',source:'available'}]),code('insufficient_stock'));
  assert.throws(()=>project([count,reserve,{...count,...b('9',9,0),countedOnHand:7,inventoryRef:'new-count'}]),code('count_below_reservations'));
  assert.equal(project([count,reserve,{...b('9',9,2),kind:'written_off',source:'available'}]).available,0);
});
test('duplicate receipts events and invalid times fail closed',()=>{
  assert.throws(()=>project([count,receive,receive]),code('duplicate_stock_event'));
  assert.throws(()=>project([count,receive,{...receive,...b('9',9,5)}]),code('receipt_reused'));
  assert.throws(()=>project([count,receive,{...reserve,atMs:0}]),code('invalid_stock_event'));
});
