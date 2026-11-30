import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetDemandExecutionSqlSource,type FleetDemandSqlAuthorization} from '../src/services/fleetDemandExecutionSqlSource.ts';
import {reconcileFleetDemand} from '../src/domain/fleetDemandExecution.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const s={organizationId:id(2),vehicleId:id(3),sheetId:id(4),version:1,skuId:id(5),demandRef:id(6)};
const lineId=id(7),defectId=id(8),requestId=id(9);
const content={inspectionAtMs:1,defects:[{defectId,recommendedWork:'Замена',photoIds:[]}],
  parts:[{lineId,defectId,assembly:'Узел',partNumber:'A1',quantity:7,compatibility:{status:'verified',basis:'Проверено'}}]};
const event=(sequence:number,payload:unknown)=>({sequence,event_id:id(20+sequence),actor_id:actor.id,at_ms:sequence,payload});
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
function fixture(){
  let allowed=true,continuity=true,current=true,matched=true,oversized=false;
  const calls:string[]=[];
  const q={
    async one(sql:string,p:unknown[]){
      calls.push(sql);assert.equal(p[0],s.organizationId);
      if(sql.includes('fleet_sheet_demand_refs'))return {vehicle_id:s.vehicleId,sheet_id:s.sheetId,sheet_version:1,sku_id:s.skuId,demand_ref:s.demandRef};
      if(sql.includes('order by revision desc'))return {revision:current?1:2,state:'confirmed'};
      if(sql.includes('fleet_inspection_sheet_revisions'))return {revision:1,state:'confirmed',content,recorded_at_ms:1};
      throw Error(sql);
    },
    async query(sql:string,p:unknown[]){
      calls.push(sql);assert.equal(p[0],s.organizationId);
      if(sql.includes('fleet_sheet_part_matches m'))return matched?[{line_id:lineId,article_key:'A1'}]:[];
      if(sql.includes('fleet_sheet_part_matches'))return [{line_id:lineId}];
      if(sql.includes('fleet_own_stock_events'))return [
        event(1,{kind:'counted',quantity:0,reason:'Сверка',countedOnHand:4,countedQuarantine:0,inventoryRef:id(10)}),
        event(2,{kind:'reserved',quantity:2,reason:'Ремонт',reservationId:id(11),vehicleId:s.vehicleId,demandRef:s.demandRef}),
        event(3,{kind:'issued',quantity:1,reason:'Выдача',reservationId:id(11),issueId:id(12)})];
      if(sql.includes('fleet_procurement_requests'))return oversized?Array.from({length:1001},(_,i)=>({request_id:id(100+i)})):[{request_id:requestId}];
      if(sql.includes('fleet_procurement_events'))return [
        {...event(1,{kind:'drafted',reason:'Ремонт',lines:[{lineId:id(13),skuId:s.skuId,demandRef:s.demandRef,quantity:2,unitPriceKopecks:100}]}),request_id:requestId},
        {...event(2,{kind:'submitted'}),request_id:requestId}];
      throw Error(sql);
    }
  } as unknown as Queryable;
  const acl:FleetDemandSqlAuthorization={
    async readOrganization(tx,a,org){assert.equal(tx,q);assert.equal(org,s.organizationId);if(!allowed)throw Object.assign(Error(),{code:'forbidden'});},
    async readDemand(tx,a,scope){assert.equal(tx,q);assert.deepEqual(scope,s);},
    async verifyContinuity(tx,a,scope,defs){assert.equal(tx,q);assert.deepEqual(defs,[defectId]);return continuity;},
  };
  return {q,source:new FleetDemandExecutionSqlSource(acl,()=>100),calls,deny:()=>{allowed=false;},
    unresolved:()=>{continuity=false;},revise:()=>{current=false;},invalidate:()=>{matched=false;},oversize:()=>{oversized=true;}};
}
test('canonical demand reads net issue, reserve and submitted purchase from complete streams',async()=>{
  const f=fixture(),r=reconcileFleetDemand(await f.source.read(f.q,actor,s));
  assert.equal(r.required,7);assert.equal(r.netIssued,1);assert.equal(r.reservedForDemand,1);
  assert.equal(r.freeStock,2);assert.equal(r.pendingApproval,2);assert.equal(r.maxAdditionalPurchase,1);
});
test('stale or unreconciled demand cannot authorize new purchase; oversized scan unknown',async()=>{
  const f=fixture();f.unresolved();
  assert.equal(reconcileFleetDemand(await f.source.read(f.q,actor,s)).status,'predecessor_unreconciled');
  f.revise();assert.equal(reconcileFleetDemand(await f.source.read(f.q,actor,s)).status,'stale_revision');
  const g=fixture();g.oversize();assert.equal(reconcileFleetDemand(await g.source.read(g.q,actor,s)).status,'unknown');
});
test('invalidated catalog and absent permission fail closed before private data',async()=>{
  const f=fixture();f.invalidate();await assert.rejects(f.source.read(f.q,actor,s),code('demand_catalog_binding_unavailable'));
  const g=fixture();g.deny();await assert.rejects(g.source.read(g.q,actor,s),code('forbidden'));assert.equal(g.calls.length,0);
  await assert.rejects(new FleetDemandExecutionSqlSource().read(g.q,actor,s),code('forbidden'));
});
