import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetOwnStock,type StockEvent} from '../src/domain/fleetOwnStock.ts';
import type {RepairReport} from '../src/domain/fleetInternalRepair.ts';
import {assertIssueAttribution,verifyRepairMaterialDemand} from '../src/services/fleetRepairMaterialEvidence.ts';
import {FleetDemandMutationGate} from '../src/services/fleetDemandMutationGate.ts';
import {FleetOwnStockStore,type OwnStockAuthorization} from '../src/services/fleetOwnStockStore.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),vehicleId:id(2),repairId:id(3)},scope={organizationId:s.organizationId,skuId:id(4)};
const actor:AuthUser={id:id(5),name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const b=(n:number,t:number,quantity:number)=>({id:id(n),actorId:actor.id,atMs:t,quantity,reason:'Проверка'});
const reservationId=id(20),issueId=id(21),demandRef=id(22);
const events:StockEvent[]=[
  {...b(6,1,0),kind:'counted',countedOnHand:10,countedQuarantine:0,inventoryRef:id(7)},
  {...b(8,2,4),kind:'reserved',reservationId,vehicleId:s.vehicleId,demandRef},
  {...b(9,3,3),kind:'issued',reservationId,issueId},
  {...b(10,4,1),kind:'returned',issueId,condition:'serviceable'}];
const material={lineId:id(11),skuId:scope.skuId,issueId,quantity:2};
const report:RepairReport={finishedAtMs:5,workSummary:'Работа',evidenceRef:id(12),labor:[],materials:[material]};
test('whole net issue binds one repair without changing stock',()=>{
  const stock=projectFleetOwnStock(scope,events,10);
  assert.equal(assertIssueAttribution(s,report,material,stock,events).demandRef,demandRef);
  assert.equal(stock.onHand,8);assert.equal(stock.reserved,1);assert.equal(stock.available,7);
});
test('wrong vehicle, partial quantity, and issue after finish fail closed',()=>{
  const stock=projectFleetOwnStock(scope,events,10);
  assert.throws(()=>assertIssueAttribution({...s,vehicleId:id(90)},report,material,stock,events),/repair_material_issue_mismatch/);
  assert.throws(()=>assertIssueAttribution(s,report,{...material,quantity:1},stock,events),/repair_material_issue_mismatch/);
  assert.throws(()=>assertIssueAttribution(s,{...report,finishedAtMs:2},material,stock,events),/repair_material_issue_time_mismatch/);
});
test('foreign demand and superseded revision are rejected before material binding',async()=>{
  let vehicle=id(90),revision=2;
  const q={async one(sql:string){
    if(sql.includes('fleet_sheet_demand_refs'))return {vehicle_id:vehicle,sheet_id:id(23),sheet_version:1,sku_id:scope.skuId,demand_ref:demandRef};
    return {revision,state:'confirmed',content:{}};
  }} as unknown as Queryable;
  await assert.rejects(verifyRepairMaterialDemand(q,s,scope.skuId,demandRef,[id(24)]),/repair_material_demand_mismatch/);
  vehicle=s.vehicleId;
  await assert.rejects(verifyRepairMaterialDemand(q,s,scope.skuId,demandRef,[id(24)]),/repair_material_demand_stale/);
  revision=1;
  await assert.rejects(verifyRepairMaterialDemand(q,s,scope.skuId,demandRef,[id(24)]),/repair_material_sheet_invalid/);
});
test('issue rechecks current need and existing reservation without reserving twice',async()=>{
  const stock=projectFleetOwnStock(scope,events,10);
  let current=true,predecessorReconciled=true;
  const gate=new FleetDemandMutationGate({async readByRef(){
    return {scope:{...scope,vehicleId:s.vehicleId,sheetId:id(23),version:1,demandRef},required:4,current,stock,
      procurements:[],predecessorReconciled};
  }});
  const reservation=stock.reservations[0],issue={kind:'issued' as const,reservationId,issueId:id(30),quantity:1,reason:'Выдача'};
  await gate.issue({} as Queryable,actor,scope,issue,reservation);
  current=false;await assert.rejects(gate.issue({} as Queryable,actor,scope,issue,reservation),/demand_issue_not_available/);
  current=true;predecessorReconciled=false;
  await assert.rejects(gate.issue({} as Queryable,actor,scope,issue,reservation),/demand_issue_not_available/);
  predecessorReconciled=true;
  await assert.rejects(gate.issue({} as Queryable,actor,scope,issue,{...reservation,remaining:2}),/demand_issue_snapshot_changed/);
});
test('confirmed repair blocks a new return but allows replay of a previously committed return',async()=>{
  let inserts=0,link=true;
  const rows=events.map((e,i)=>{const {id:event_id,actorId:actor_id,atMs:at_ms,...payload}=e;
    return {sequence:i+1,event_id,actor_id,at_ms,payload};});
  const q={
    async query(sql:string){if(sql.includes('select sequence'))return rows;
      if(sql.includes('insert into fleet_own_stock_events'))inserts++;
      return [];},
    async one(sql:string){
      if(sql.includes('fleet_organizations'))return {id:scope.organizationId};
      if(sql.includes('fleet_internal_repair_material_links'))return link?{issue_id:issueId}:null;
      return {sku_id:scope.skuId};
    }
  } as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const acl:OwnStockAuthorization={async read(){},async write(){},async snapshot(){}};
  const store=new FleetOwnStockStore(db,acl,()=>10);
  const action={kind:'returned',issueId,quantity:1,reason:'Проверка',condition:'serviceable'};
  assert.equal((await store.append(actor,scope,{eventId:id(10),expectedVersion:3,action})).replayed,true);
  await assert.rejects(store.append(actor,scope,{eventId:id(31),expectedVersion:4,action}),/repair_material_correction_required/);
  assert.equal(inserts,0);
  link=false;await store.append(actor,scope,{eventId:id(31),expectedVersion:4,action});assert.equal(inserts,1);
});
