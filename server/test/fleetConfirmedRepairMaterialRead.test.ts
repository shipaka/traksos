import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readConfirmedRepairMaterials} from '../src/services/fleetConfirmedRepairMaterialRead.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),vehicleId:id(2),repairId:id(3)},sku=id(4),issue=id(5),reserve=id(6),line=id(7);
const actor:AuthUser={id:id(8),name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const worker=id(9);
const row=(sequence:number,at_ms:number,payload:unknown,actor_id=worker)=>({sequence,at_ms,payload,actor_id,event_id:id(100+sequence)});
function fixture(){
  const state={checks:0,queries:0,denied:false,denyFinal:false,
    repair:[row(1,1,{kind:'opened',description:'Работа',defectIds:[id(10)],plannedEndMs:null}),
      row(2,2,{kind:'started'}),row(3,5,{kind:'reported',report:{finishedAtMs:5,workSummary:'Работа',evidenceRef:id(11),
        labor:[{lineId:id(12),workerId:worker,fromMs:2,toMs:5,description:'Работа'}],materials:[{lineId:line,skuId:sku,issueId:issue,quantity:2}]}}),
      row(4,6,{kind:'confirmed',basis:'Проверено',evidenceRef:id(13)},actor.id)],
    links:[{organization_id:s.organizationId,vehicle_id:s.vehicleId,repair_id:s.repairId,sku_id:sku,issue_id:issue,line_id:line,quantity:2}],
    stock:[row(1,1,{kind:'counted',quantity:0,reason:'Склад',countedOnHand:10,countedQuarantine:0,inventoryRef:id(14)}),
      row(2,2,{kind:'reserved',quantity:3,reason:'Резерв',reservationId:reserve,vehicleId:s.vehicleId,demandRef:id(15)}),
      row(3,3,{kind:'issued',quantity:3,reason:'Выдача',reservationId:reserve,issueId:issue}),
      row(4,4,{kind:'returned',quantity:1,reason:'Возврат',issueId:issue,condition:'serviceable'})]};
  const q={async query(sql:string,params:unknown[]){
    state.queries++;assert.equal(params[0],s.organizationId);
    if(sql.includes('fleet_internal_repair_events')){assert.deepEqual(params,[s.organizationId,s.vehicleId,s.repairId]);return state.repair;}
    if(sql.includes('fleet_internal_repair_material_links'))return state.links;
    if(sql.includes('fleet_own_stock_events')){assert.deepEqual(params,[s.organizationId,sku]);return state.stock;}
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const read=()=>readConfirmedRepairMaterials(q,actor,s,10,async(_q,a,scope)=>{
    assert.equal(a.id,actor.id);assert.deepEqual(scope,s);state.checks++;
    if(state.denied||(state.denyFinal&&state.checks===2))throw Error('denied');
  });
  return {state,read};
}
test('confirmed repair quantities reconcile original stock and exact material links without valuation',async()=>{
  const f=fixture(),result=await f.read();
  assert.deepEqual(result.lines,[{lineId:line,skuId:sku,issueId:issue,quantity:2}]);
  assert.equal(result.confirmedAtMs,6);assert.equal(result.financialCoverage,'unavailable');
  assert.equal(result.valuation,'not_calculated');assert.equal(f.state.checks,2);assert.equal(f.state.queries,3);
});
test('unconfirmed report is not consumption evidence',async()=>{
  const f=fixture();f.state.repair.pop();await assert.rejects(f.read());
  assert.equal(f.state.queries,1);
});
test('missing, extra, foreign and inconsistent confirmed links are rejected',async()=>{
  const f=fixture(),original=f.state.links[0];
  for(const links of [[],[original,original],[{...original,vehicle_id:id(99)}],[{...original,quantity:1}],[{...original,line_id:id(99)}]]){
    f.state.links=links;await assert.rejects(f.read(),/confirmed_material_evidence_inconsistent/);
  }
});
test('a later return or truncated stock history cannot validate a confirmed link',async()=>{
  const f=fixture();f.state.stock.push(row(5,7,{kind:'returned',quantity:1,reason:'Возврат',issueId:issue,condition:'serviceable'}));
  await assert.rejects(f.read(),/confirmed_material_evidence_inconsistent/);
  f.state.stock.splice(2);await assert.rejects(f.read());
});
test('historical authorization is mandatory before reading and before disclosure',async()=>{
  const f=fixture();f.state.denied=true;await assert.rejects(f.read(),/denied/);assert.equal(f.state.queries,0);
  f.state.denied=false;f.state.checks=0;f.state.denyFinal=true;await assert.rejects(f.read(),/denied/);assert.equal(f.state.queries,3);
});
