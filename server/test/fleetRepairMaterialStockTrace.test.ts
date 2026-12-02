import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readConfirmedRepairMaterialStockTrace} from '../src/services/fleetRepairMaterialStockTrace.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),vehicleId:id(2),repairId:id(3)},sku=id(4),issue=id(5),reserve=id(6),line=id(7);
const actor:AuthUser={id:id(8),name:null,phone:'',roles:['client'],status:'active',owner_id:null},worker=id(9);
const row=(sequence:number,at_ms:number,payload:unknown,actor_id=worker)=>({sequence,at_ms,payload,actor_id,event_id:id(100+sequence)});
function fixture(receipts=1){
  const repair=[row(1,1,{kind:'opened',description:'Работа',defectIds:[id(10)],plannedEndMs:null}),
    row(2,2,{kind:'started'}),row(3,5,{kind:'reported',report:{finishedAtMs:5,workSummary:'Работа',evidenceRef:id(11),
      labor:[{lineId:id(12),workerId:worker,fromMs:2,toMs:5,description:'Работа'}],materials:[{lineId:line,skuId:sku,issueId:issue,quantity:2}]}}),
    row(4,6,{kind:'confirmed',basis:'Проверено',evidenceRef:id(13)},actor.id)];
  const stock=[row(1,1,{kind:'counted',quantity:0,reason:'Склад',countedOnHand:10,countedQuarantine:0,inventoryRef:id(14)})];
  for(let i=0;i<receipts;i++)stock.push(row(stock.length+1,1,{kind:'received',quantity:5,reason:'Приход',receiptRef:id(1000+i)}));
  stock.push(row(stock.length+1,2,{kind:'reserved',quantity:3,reason:'Резерв',reservationId:reserve,vehicleId:scope.vehicleId,demandRef:id(15)}),
    row(stock.length+2,3,{kind:'issued',quantity:3,reason:'Выдача',reservationId:reserve,issueId:issue}),
    row(stock.length+3,4,{kind:'returned',quantity:1,reason:'Возврат',issueId:issue,condition:'serviceable'}));
  const links=[{organization_id:scope.organizationId,vehicle_id:scope.vehicleId,repair_id:scope.repairId,sku_id:sku,issue_id:issue,line_id:line,quantity:2}];
  const state={checks:0,queries:0,denied:false,denyFinal:false};
  const q={async query(sql:string,params:unknown[]){
    state.queries++;assert.equal(params[0],scope.organizationId);
    if(sql.includes('fleet_internal_repair_events'))return repair;
    if(sql.includes('fleet_internal_repair_material_links'))return links;
    if(sql.includes('fleet_own_stock_events')){assert.deepEqual(params,[scope.organizationId,sku]);return stock;}
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const read=()=>readConfirmedRepairMaterialStockTrace(q,actor,scope,10,async(_q,a,s)=>{
    assert.equal(a.id,actor.id);assert.deepEqual(s,scope);state.checks++;
    if(state.denied||state.denyFinal&&state.checks===2)throw Error('denied');
  });
  return {state,stock,links,read};
}
test('trace reads actual verified stream once, preserves physical quantity and no financial attribution',async()=>{
  const f=fixture(),r=await f.read(),t=r.traces[0];
  assert.equal(f.state.queries,3);assert.equal(f.state.checks,2);
  assert.equal(t.issuedQuantity,3);assert.equal(t.returnedQuantity,1);assert.equal(t.consumedQuantity,2);
  assert.equal(t.issueSequence,4);assert.equal(t.receiptHistory.receipts[0].receiptRef,id(1000));
  assert.equal(t.receiptHistory.inventoryCountObserved,true);assert.equal(t.receiptAllocation,'unproven');
  assert.equal(r.financialCoverage,'unavailable');assert.equal('netKopecks' in t,false);
});
test('count-only inventory is not proof of receipt or zero cost',async()=>{
  const r=await fixture(0).read();
  assert.equal(r.traces[0].receiptHistory.observedCount,0);
  assert.equal(r.traces[0].receiptAllocation,'unproven');assert.equal(r.financialCoverage,'unavailable');
});
test('bounded receipt observations explicitly identify truncation',async()=>{
  const r=await fixture(201).read(),h=r.traces[0].receiptHistory;
  assert.equal(h.observedCount,201);assert.equal(h.receipts.length,200);assert.equal(h.truncated,true);
});
test('post-confirmation return and invalid link reject the entire trace',async()=>{
  const f=fixture();f.stock.push(row(f.stock.length+1,7,{kind:'returned',quantity:1,reason:'Поздний возврат',issueId:issue,condition:'quarantine'}));
  await assert.rejects(f.read());
  const g=fixture();g.links[0].quantity=1;await assert.rejects(g.read());
});
test('malformed supplier movement is not silently discarded',async()=>{
  const f=fixture();f.stock.push(row(f.stock.length+1,7,{kind:'supplier_returned',quantity:1,reason:'Возврат поставщику',returnRef:id(2000)}));
  await assert.rejects(f.read());
});
test('authorization before source and before return is mandatory',async()=>{
  const f=fixture();f.state.denied=true;await assert.rejects(f.read(),/denied/);assert.equal(f.state.queries,0);
  const g=fixture();g.state.denyFinal=true;await assert.rejects(g.read(),/denied/);assert.equal(g.state.queries,3);
});

test('valid supplier return after confirmation does not change original repair consumption',async()=>{
  const f=fixture(),receipt=f.stock[1].event_id;
  f.stock.push(row(f.stock.length+1,7,{kind:'supplier_returned',quantity:1,reason:'Поставщик',
    stockReceiptEventId:receipt,returnRef:id(2000)}));
  const result=await f.read(),t=result.traces[0],h=t.receiptHistory.supplierReturnHistory;
  assert.equal(t.consumedQuantity,2);assert.equal(t.returnedQuantity,1);
  assert.equal(h.observedCount,1);assert.equal(h.returns[0].stockReceiptEventId,receipt);
  assert.equal(h.returns[0].timing,'after_confirmation');assert.equal(h.refundVerified,false);
  assert.equal(result.financialCoverage,'unavailable');
});
test('valid supplier return before issue is shown separately from repair returns',async()=>{
  const f=fixture(),receipt=f.stock[1].event_id;
  f.stock.splice(2,0,row(3,1,{kind:'supplier_returned',quantity:2,reason:'Поставщик',stockReceiptEventId:receipt,returnRef:id(2000)}));
  for(let i=2;i<f.stock.length;i++){f.stock[i].sequence=i+1;f.stock[i].event_id=id(101+i);}
  const t=(await f.read()).traces[0];
  assert.equal(t.receiptHistory.supplierReturnHistory.returns[0].timing,'before_issue');
  assert.equal(t.consumedQuantity,2);assert.equal(t.receiptAllocation,'unproven');
});
test('receipt over-return and duplicate supplier return reference fail canonical projection',async()=>{
  const f=fixture(),receipt=f.stock[1].event_id;
  const payload={kind:'supplier_returned',quantity:6,reason:'Поставщик',stockReceiptEventId:receipt,returnRef:id(2000)};
  f.stock.push(row(f.stock.length+1,7,payload));await assert.rejects(f.read());
  f.stock.pop();f.stock.push(row(f.stock.length+1,7,{...payload,quantity:1}));
  f.stock.push(row(f.stock.length+1,8,{...payload,quantity:1}));await assert.rejects(f.read());
});
