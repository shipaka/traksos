import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildStockCommand,buildPurchaseCommand,verifyStockAck,stockActions,purchaseActions,type StockChoices,type StockDraft} from '../../web/src/screens/fleetStockProcurementCommands.ts';
import {decodeStock,decodePurchase} from '../../web/src/screens/fleetStockProcurementView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),skuId:id(2)},p={organizationId:id(1),requestId:id(3)};
const stock={...s,version:3,initialized:true,onHand:10,reserved:4,available:6,quarantine:2,valuation:'not_calculated'};
const st=decodeStock({scope:s,stock},s)!;
const choices:StockChoices={receipts:[{id:id(4),label:'Накладная',quantity:5}],demands:[{id:id(5),label:'Ремонт',vehicleId:id(6),maxQuantity:4}],
  reservations:[{id:id(7),label:'Резерв',remaining:3}],issues:[{id:id(8),label:'Выдача',returnable:2}],counts:[{id:id(9),label:'Сверка'}]};
const d:StockDraft={kind:'reserved',ref:id(5),quantity:'4',reason:'Ремонт',source:'',condition:'',counted:'',quarantine:''};
test('reservation is scoped to an approved demand and bounded by stock and demand',()=>{
  const cmd=buildStockCommand(st,['reserved'],d,choices,id(10),id(11))!;
  assert.equal(cmd.expectedVersion,3);assert.equal(cmd.action.vehicleId,id(6));assert.equal(cmd.action.reservationId,id(11));
  assert.equal(buildStockCommand(st,['reserved'],{...d,quantity:'5'},choices,id(10),id(11)),null);
  assert.equal(buildStockCommand(st,['reserved'],{...d,ref:id(20)},choices,id(10),id(11)),null);
  assert.equal(buildStockCommand(st,[],d,choices,id(10),id(11)),null);
});
test('count cannot erase reservations and receipt quantity must match source',()=>{
  assert.equal(buildStockCommand(st,['counted'],{...d,kind:'counted',ref:id(9),counted:'3',quarantine:'0'},choices,id(10),id(11)),null);
  assert.equal(buildStockCommand(st,['received'],{...d,kind:'received',ref:id(4)},choices,id(10),id(11)),null);
  assert.equal(stockActions({...st,initialized:false},['reserved','counted']).join(','),'counted');
});
test('ack must match exact command and scope, with advanced version',()=>{
  const c=buildStockCommand(st,['reserved'],d,choices,id(10),id(11))!;
  assert.equal(verifyStockAck({scope:s,stock:{...stock,version:4},eventId:id(10)},s,c),true);
  assert.equal(verifyStockAck({scope:s,stock:{...stock,version:4},eventId:id(12)},s,c),false);
  assert.equal(verifyStockAck({scope:s,stock,eventId:id(10)},s,c),false);
});
const line={lineId:id(13),skuId:id(2),quantity:4,unitPriceKopecks:12500,receivedQuantity:1,remainingQuantity:3};
const purchase={...p,version:4,state:'partially_received',totalKopecks:50000,approvedLimitKopecks:60000,approvedTotalKopecks:50000,
  shortageReason:null,lines:[line],supplierOrderCreated:false,paymentCreated:false,stockMovementCreated:false};
const pu=decodePurchase({scope:p,request:purchase},p)!;
test('receipt link only uses a selected compatible stock movement within remaining quantity',()=>{
  const r={id:id(14),label:'Приход',lineId:line.lineId,skuId:line.skuId,quantity:2};
  const draft={kind:'receipt_linked' as const,ref:r.id,reason:''};
  assert.equal(buildPurchaseCommand(pu,['receipt_linked'],draft,[r],id(15))?.action.quantity,2);
  assert.equal(buildPurchaseCommand(pu,['receipt_linked'],draft,[{...r,quantity:4}],id(15)),null);
  assert.equal(buildPurchaseCommand(pu,['receipt_linked'],draft,[{...r,skuId:id(16)}],id(15)),null);
  assert.equal(purchaseActions(pu,['approved']).length,0);
});
test('approval sends only basis; budget is not client supplied',()=>{
  const c=buildPurchaseCommand({...pu,state:'submitted'},['approved'],{kind:'approved',ref:'',reason:'Проверено'},[],id(15));
  assert.deepEqual(c?.action,{kind:'approved',basis:'Проверено'});
});
