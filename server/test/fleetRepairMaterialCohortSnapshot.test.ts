import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetRepairMaterialCohortSnapshot,type MaterialCohortProviders} from '../src/services/fleetRepairMaterialCohortSnapshot.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),vehicleId=id(2),repairId=id(3),session='a'.repeat(64);
const selection={organizationId,workScopeId:'brakes',vehicleClassId:'truck',period:{fromMs:1,toMs:20}};
const actor:AuthUser={id:id(8),name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const row=(sequence:number,at_ms:number,payload:unknown,actor_id=id(9))=>({sequence,at_ms,payload,actor_id,event_id:id(100+sequence)});
function fixture(){
  const state={tx:0,now:30,allow:true,denyRepair:false,changed:false,missing:false,stale:false,
    source:0,physical:0,permits:0,admissions:0};
  const events=[row(1,1,{kind:'opened',description:'Работа',defectIds:[],plannedEndMs:null}),
    row(2,2,{kind:'started'}),row(3,5,{kind:'reported',report:{finishedAtMs:5,workSummary:'Работа',evidenceRef:id(11),
      labor:[{lineId:id(12),workerId:id(9),fromMs:2,toMs:5,description:'Работа'}],materials:[]}}),
    row(4,6,{kind:'confirmed',basis:'Проверено',evidenceRef:id(13)},actor.id)];
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const tx=++state.tx;
    const q={async query(sql:string,params?:unknown[]){
      assert.equal(state.tx,tx);
      if(sql.startsWith('set transaction'))return [];
      assert.equal(tx,1);
      if(sql==='select base_fixture'||sql==='select finance_fixture')return [];
      state.physical++;assert.deepEqual(params,[organizationId,vehicleId,repairId]);
      if(sql.includes('fleet_internal_repair_events'))return events;
      if(sql.includes('fleet_internal_repair_material_links'))return [];
      throw Error('unexpected query');
    },async one(){return {standby:false};}} as unknown as Queryable;
    return fn(q);
  }} as Db;
  const p:MaterialCohortProviders={
    async authorize(){return {actorId:actor.id,sessionDigest:session,selection,allowedVehicleIds:[vehicleId],
      physicalAuthorityRevision:'physical',financialAuthorityRevision:'financial',inventoryRevision:'inventory',
      sourceRevision:state.changed&&state.tx===2?'changed':'source',policyRevision:'policy',expiresAtMs:100,
      internalRepairs:[{vehicleId,repairId,repairVersion:state.stale?3:4}]};},
    async admit(){state.admissions++;return state.allow;},
    async base(q){await q.query('select base_fixture');return {coverage:{internal:'complete',external:'unavailable'},
      repairs:state.missing?[]:[{...selection,vehicleId,repairId,mode:'internal',finishedAtMs:5,confirmationAtMs:6,
        costs:{labor:{coverage:'unavailable',lineIds:[]},materials:{coverage:'unavailable',lineIds:[]},
          downtime:{coverage:'unavailable',lineIds:[]},other:{coverage:'unavailable',lineIds:[]}}}].map(({period,...r})=>r),lines:[]};},
    async authorizeRepair(){state.permits++;return !state.denyRepair;},
    async finance(q,_request,scope,repairVersion,pin){state.source++;await q.query('select finance_fixture');
      return {scope,repairVersion,confirmedAtMs:6,sourceRevision:pin.sourceRevision,policyRevision:pin.policyRevision,
        asOfMs:pin.asOfMs,coverage:'complete',lines:[]};}
  };
  const service=new FleetRepairMaterialCohortSnapshot(db,p,()=>state.now);
  return {state,service,read:()=>service.read(actor,session,selection)};
}
test('base, actual repair events and financial evidence use one transaction before fresh grant',async()=>{
  const f=fixture(),r=await f.read();assert.equal(f.state.tx,2);assert.equal(f.state.admissions,1);
  assert.equal(f.state.physical,2);assert.equal(f.state.source,1);assert.equal(f.state.permits,4);
  assert.deepEqual(r.repairs[0].costs.materials,{coverage:'complete',lineIds:[]});
});
test('admission denial starts no snapshot',async()=>{
  const f=fixture();f.state.allow=false;await assert.rejects(f.read());assert.equal(f.state.tx,0);
});
test('missing repair inventory and stale version reject before financial provider',async()=>{
  const f=fixture();f.state.missing=true;await assert.rejects(f.read());assert.equal(f.state.physical,0);
  const g=fixture();g.state.stale=true;await assert.rejects(g.read());assert.equal(g.state.source,0);
});
test('per-repair authorization precedes actual physical data access',async()=>{
  const f=fixture();f.state.denyRepair=true;await assert.rejects(f.read());assert.equal(f.state.physical,0);
});
test('fresh source revision change rejects the whole result',async()=>{
  const f=fixture();f.state.changed=true;await assert.rejects(f.read(),/material_cohort_snapshot_changed/);
  assert.equal(f.state.tx,2);
});
test('future and noncanonical selections are rejected before admission',async()=>{
  const f=fixture();await assert.rejects(f.service.read(actor,session,{...selection,period:{fromMs:1,toMs:31}}));
  await assert.rejects(f.service.read(actor,session,{...selection,extra:true}));assert.equal(f.state.admissions,0);
});
