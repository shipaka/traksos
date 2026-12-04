import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetDemandMutationGate,lockFleetDemandMutation} from '../src/services/fleetDemandMutationGate.ts';
import {projectFleetOwnStock} from '../src/domain/fleetOwnStock.ts';
import {projectFleetProcurement,type ProcurementEvent} from '../src/domain/fleetProcurement.ts';
import type {DemandExecutionInput} from '../src/domain/fleetDemandExecution.ts';
const scope={organizationId:'org',vehicleId:'truck',sheetId:'sheet',version:1,skuId:'sku',demandRef:'demand'};
const actor:AuthUser={id:'staff',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const stock=projectFleetOwnStock({organizationId:'org',skuId:'sku'},[
  {id:'count',actorId:'staff',atMs:1,quantity:0,reason:'Сверка',kind:'counted',countedOnHand:4,countedQuarantine:0,inventoryRef:'count-ref'}],100);
const line={lineId:'line',skuId:'sku',demandRef:'demand',quantity:6,unitPriceKopecks:100};
const draft:ProcurementEvent={kind:'drafted',id:'d',actorId:'staff',atMs:1,lines:[line],reason:'Ремонт'};
const submitted:ProcurementEvent={kind:'submitted',id:'s',actorId:'staff',atMs:2};
const p=(requestId:string,events:ProcurementEvent[])=>projectFleetProcurement({organizationId:'org',requestId},events,100);
const s={organizationId:'org',requestId:'request'};
const q={} as Queryable;
const input:DemandExecutionInput={scope,required:10,current:true,stock,procurements:[],predecessorReconciled:true};
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
const gate=(snapshot:DemandExecutionInput)=>new FleetDemandMutationGate({async readByRef(tx,a,org,sku,ref){
  assert.equal(tx,q);assert.equal(a.id,actor.id);assert.equal(org,'org');assert.equal(sku,'sku');assert.equal(ref,'demand');return snapshot;
}});
test('new purchase blocks duplicate draft and excludes own draft when promoting',async()=>{
  await gate(input).purchase(q,actor,s,null,[line]);
  const own=p('request',[draft]),other=p('other',[draft]);
  await assert.rejects(gate({...input,procurements:[other]}).purchase(q,actor,s,null,[line]),code('demand_purchase_not_available'));
  await gate({...input,procurements:[own]}).purchase(q,actor,s,own,[line]);
  await assert.rejects(gate(input).purchase(q,actor,s,own,[line]),code('demand_purchase_snapshot_changed'));
  const pending=p('request',[draft,submitted]);
  await gate({...input,procurements:[pending]}).purchase(q,actor,s,pending,[line]);
});
test('reservation cannot exceed remaining demand after pending purchase or free stock',async()=>{
  const a={kind:'reserved' as const,quantity:4,reason:'Ремонт',vehicleId:'truck',reservationId:'r',demandRef:'demand'};
  await gate({...input,procurements:[p('other',[draft,submitted])]}).reserve(q,actor,stock,a);
  await assert.rejects(gate({...input,required:9,procurements:[p('other',[draft,submitted])]}).reserve(q,actor,stock,a),code('demand_reservation_not_available'));
  await assert.rejects(gate(input).reserve(q,actor,stock,{...a,vehicleId:'foreign'}),code('forbidden'));
  await assert.rejects(gate({...input,predecessorReconciled:false}).reserve(q,actor,stock,a),code('demand_reservation_not_available'));
});
test('unknown and absent source deny mutation',async()=>{
  await assert.rejects(gate({...input,procurements:null}).purchase(q,actor,s,null,[line]),code('demand_coverage_unknown'));
  await assert.rejects(new FleetDemandMutationGate().purchase(q,actor,s,null,[line]),code('forbidden'));
});
test('common lock uses read committed before organization row lock',async()=>{
  const calls:string[]=[];
  const tx={async query(sql:string){calls.push(sql);return [];},async one(sql:string,args:unknown[]){calls.push(sql);assert.deepEqual(args,['org']);return {id:'org'};}} as unknown as Queryable;
  await lockFleetDemandMutation(tx,'org');
  assert.deepEqual(calls,['set transaction isolation level read committed','select id from fleet_organizations where id=$1 for update']);
});
