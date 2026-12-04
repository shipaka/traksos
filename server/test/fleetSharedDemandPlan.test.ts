import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFleetSharedDemand,type SharedDemand,type SharedDemandInput} from '../src/domain/fleetSharedDemandPlan.ts';
import {projectFleetOwnStock} from '../src/domain/fleetOwnStock.ts';
import {projectFleetProcurement,type ProcurementEvent} from '../src/domain/fleetProcurement.ts';
const organizationId='org',skuId='sku';
const demand=(id:string,priority:SharedDemand['priority'],required=4):SharedDemand=>({
  scope:{organizationId,skuId,vehicleId:'truck-'+id,sheetId:'sheet-'+id,version:1,demandRef:id},
  required,current:true,predecessorReconciled:true,priority,dueMs:null,reportedAtMs:1});
const stock=projectFleetOwnStock({organizationId,skuId},[
  {kind:'counted',id:'count',actorId:'staff',atMs:1,quantity:0,reason:'Сверка',countedOnHand:5,countedQuarantine:0,inventoryRef:'count-ref'}],100);
const critical=demand('a','critical'),routine=demand('b','routine');
const base:SharedDemandInput={organizationId,asOfMs:100,complete:true,groups:[
  {skuId,stock,procurements:[],demands:[routine,critical],complete:true}]};
test('shared stock counted once, critical first, deterministic independent of source order',()=>{
  const r=planFleetSharedDemand(base),g=r.items[0];
  assert.equal(g.required,8);assert.equal(g.freeStock,5);assert.equal(g.suggestedStock,5);
  assert.equal(g.additionalShortfall,3);
  assert.deepEqual(g.demands.map(d=>[d.scope.demandRef,d.suggestedStock,d.additionalShortfall]),[['a',4,0],['b',1,3]]);
  assert.equal(r.reservationCreated,false);assert.equal(r.purchaseCreated,false);assert.equal(r.roadworthinessAssessed,false);
  assert.deepEqual(planFleetSharedDemand({...base,groups:[{...base.groups[0],demands:[critical,routine]}]}),r);
});
test('existing purchase commitment reduces only its own demand before shared stock allocation',()=>{
  const events:ProcurementEvent[]=[
    {kind:'drafted',id:'p1',actorId:'staff',atMs:1,reason:'Ремонт',lines:[{lineId:'l',skuId,demandRef:'a',quantity:2,unitPriceKopecks:100}]},
    {kind:'submitted',id:'p2',actorId:'staff',atMs:2}];
  const p=projectFleetProcurement({organizationId,requestId:'p'},events,100);
  const g=planFleetSharedDemand({...base,groups:[{...base.groups[0],procurements:[p]}]}).items[0];
  assert.equal(g.committedIncoming,2);assert.equal(g.additionalShortfall,1);
  assert.deepEqual(g.demands.map(d=>d.suggestedStock),[2,3]);
});
test('partial coverage or prior unresolved revision blocks the entire shared SKU plan',()=>{
  for(const x of [{...base,complete:false},{...base,groups:[{...base.groups[0],complete:false}]},
    {...base,groups:[{...base.groups[0],procurements:null}]},
    {...base,groups:[{...base.groups[0],demands:[routine,{...critical,predecessorReconciled:false}]}]}]){
    const r=planFleetSharedDemand(x);assert.equal(r.complete,false);
    assert.equal(r.items[0].additionalShortfall,null);
    assert.ok(r.items[0].demands.every(d=>d.suggestedStock===null));
  }
});
test('same priority sorts by due date then stable reference; overdue is explicit',()=>{
  const g=planFleetSharedDemand({...base,groups:[{...base.groups[0],demands:[
    {...routine,dueMs:99},{...critical,priority:'routine',dueMs:90}]}]}).items[0];
  assert.deepEqual(g.demands.map(d=>d.scope.demandRef),['a','b']);
  assert.ok(g.demands.every(d=>d.overdue));
});
test('duplicate demand, duplicate SKU and foreign organization fail closed',()=>{
  assert.throws(()=>planFleetSharedDemand({...base,groups:[{...base.groups[0],demands:[routine,routine]}]}),/invalid_shared/);
  assert.throws(()=>planFleetSharedDemand({...base,groups:[base.groups[0],base.groups[0]]}),/invalid_shared/);
  assert.throws(()=>planFleetSharedDemand({...base,groups:[{...base.groups[0],demands:[{...critical,scope:{...critical.scope,organizationId:'foreign'}}]}]}),/invalid_shared/);
});
