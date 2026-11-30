import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildFleetProcurementDraft} from '../src/domain/fleetProcurementDraft.ts';
import {planFleetPartsDemand,type PartDemandLine} from '../src/domain/fleetPartsDemand.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const lines:PartDemandLine[]=[{lineId:id(1),defectId:id(2),assembly:'Узел',partNumber:'A1',quantity:7,compatibility:'verified'},
  {lineId:id(3),defectId:id(4),assembly:'Узел',partNumber:null,quantity:1,compatibility:'unverified'}];
const plan=planFleetPartsDemand(lines,[{lineId:id(1),skuId:id(5),unit:'piece',verified:true}],
  {kind:'available',observedAtMs:10,balances:[{skuId:id(5),unit:'piece',onHand:5,reserved:2}]},20);
const source={organizationId:id(6),vehicleId:id(7),sheetId:id(8),version:1,plan};
const refs=[{skuId:id(5),demandRef:id(9),maxQuantity:4}];
const selected=[{skuId:id(5),lineId:id(10),quantity:3,unitPriceKopecks:12050}];
test('explicit selected shortage creates only preview, preserving verified demand link and exact cost',()=>{
  const r=buildFleetProcurementDraft(source,refs,selected,'Ремонт');
  assert.equal(r.totalKopecks,36150);assert.equal(r.action.lines[0].demandRef,id(9));
  assert.equal(r.unresolvedLineCount,1);assert.equal(r.purchaseCreated,false);assert.equal(r.supplierOrderCreated,false);
});
test('unknown stock and unmatched SKU never become automatic purchase lines',()=>{
  const unknown=planFleetPartsDemand(lines,[{lineId:id(1),skuId:id(5),unit:'piece',verified:true}],{kind:'unavailable'},20);
  assert.throws(()=>buildFleetProcurementDraft({...source,plan:unknown},refs,selected,'Ремонт'),/invalid_procurement/);
  assert.throws(()=>buildFleetProcurementDraft(source,[],selected,'Ремонт'),/invalid_procurement/);
});
test('quantity above verified shortage and duplicate SKU fail',()=>{
  assert.throws(()=>buildFleetProcurementDraft(source,refs,[{...selected[0],quantity:5}],'Ремонт'),/invalid_procurement/);
  assert.throws(()=>buildFleetProcurementDraft(source,[{...refs[0],maxQuantity:5}],selected,'Ремонт'),/invalid_procurement/);
  assert.throws(()=>buildFleetProcurementDraft(source,refs,[...selected,{...selected[0],lineId:id(11)}],'Ремонт'),/invalid_purchase_line/);
});
