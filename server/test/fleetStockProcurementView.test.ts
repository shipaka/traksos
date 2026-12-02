import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeStock,decodeStockHistory,decodePurchase,formatKopecks} from '../../web/src/screens/fleetStockProcurementView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),skuId:id(2)},p={organizationId:id(1),requestId:id(3)};
const stock={...s,version:1,initialized:true,onHand:10,reserved:3,available:7,quarantine:2,valuation:'not_calculated'};
test('stock decoder rejects foreign scope and impossible balances; unknown remains unknown',()=>{
  assert.equal(decodeStock({scope:s,stock},s)?.available,7);
  assert.equal(decodeStock({scope:s,stock:{...stock,available:8}},s),null);
  assert.equal(decodeStock({scope:{...s,organizationId:id(9)},stock},s),null);
  assert.equal(decodeStock({scope:s,stock:{...stock,initialized:false,onHand:null,reserved:null,available:null,quarantine:null}},s)?.available,null);
});
test('history rejects stale stock version and missing sequences',()=>{
  const raw={scope:s,version:1,before:10001,nextBefore:null,items:[{sequence:1,event:{id:id(4),actorId:id(5),kind:'counted',quantity:0,atMs:10,reason:'Сверка'}}]};
  assert.equal(decodeStockHistory(raw,s,10001,1)?.items.length,1);
  assert.equal(decodeStockHistory(raw,s,10001,2),null);
  assert.equal(decodeStockHistory({...raw,items:[]},s,10001,1),null);
});
const line={lineId:id(4),skuId:id(2),quantity:4,unitPriceKopecks:12500,receivedQuantity:1,remainingQuantity:3};
const purchase={...p,version:4,state:'partially_received',totalKopecks:50000,approvedLimitKopecks:60000,approvedTotalKopecks:50000,
  shortageReason:null,lines:[line],supplierOrderCreated:false,paymentCreated:false,stockMovementCreated:false};
test('purchase totals, partial quantities and no-payment contract are verified',()=>{
  assert.equal(decodePurchase({scope:p,request:purchase},p)?.lines[0].remainingQuantity,3);
  assert.equal(decodePurchase({scope:p,request:{...purchase,totalKopecks:1}},p),null);
  assert.equal(decodePurchase({scope:p,request:{...purchase,paymentCreated:true}},p),null);
  assert.equal(decodePurchase({scope:p,request:{...purchase,lines:[{...line,remainingQuantity:4}]}},p),null);
  assert.match(formatKopecks(12501),/125,01/);
});
