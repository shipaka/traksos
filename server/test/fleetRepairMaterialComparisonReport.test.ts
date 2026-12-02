import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {MaterialCohortProviders} from '../src/services/fleetRepairMaterialCohortSnapshot.ts';
import {FleetRepairMaterialComparisonReport} from '../src/services/fleetRepairMaterialComparisonReport.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),vehicleId=id(2),repairId=id(3),session='a'.repeat(64);
const selection={organizationId,workScopeId:'brakes',vehicleClassId:'truck',period:{fromMs:1,toMs:20}};
const actor:AuthUser={id:organizationId,name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const row=(sequence:number,at_ms:number,payload:unknown,actor_id=id(9))=>({sequence,at_ms,payload,actor_id,event_id:id(100+sequence)});
function fixture(){
  const state={tx:0,owner:true,owned:true,minimumSample:1 as number|undefined,changeSample:false,partial:false,
    source:0,admissions:0};
  const events=[row(1,1,{kind:'opened',description:'Работа',defectIds:[],plannedEndMs:null}),
    row(2,2,{kind:'started'}),row(3,5,{kind:'reported',report:{finishedAtMs:5,workSummary:'Работа',evidenceRef:id(11),
      labor:[{lineId:id(12),workerId:id(9),fromMs:2,toMs:5,description:'Работа'}],materials:[]}}),
    row(4,6,{kind:'confirmed',basis:'Проверено',evidenceRef:id(13)},actor.id)];
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const tx=++state.tx;
    const q={async query(sql:string,params?:unknown[]){
      assert.equal(state.tx,tx);
      if(sql.startsWith('set transaction'))return [];
      if(sql.includes('from users'))return state.owner?[{id:organizationId}]:[];
      if(sql.includes('from vehicles')){assert.deepEqual(params,[organizationId,[vehicleId]]);return state.owned?[{id:vehicleId}]:[];}
      assert.equal(tx,1);
      if(sql.includes('fleet_internal_repair_events'))return events;
      if(sql.includes('fleet_internal_repair_material_links'))return [];
      throw Error('unexpected query');
    },async one(sql:string){
      if(sql.includes('pg_is_in_recovery'))return {standby:false};
      if(sql.includes('from users'))return state.owner?{id:organizationId}:null;
      throw Error('unexpected one');
    }} as unknown as Queryable;
    return fn(q);
  }} as Db;
  const empty={coverage:'complete',lineIds:[]};
  const base=(mode:'internal'|'external',rid:string)=>({organizationId,vehicleId,repairId:rid,mode,
    workScopeId:selection.workScopeId,vehicleClassId:selection.vehicleClassId,finishedAtMs:5,confirmationAtMs:6,
    costs:{labor:{coverage:'complete',lineIds:['labor-'+mode]},materials:mode==='internal'?{coverage:'unavailable',lineIds:[]}:empty,
      downtime:empty,other:empty}});
  const providers:MaterialCohortProviders={
    async authorize(){return {actorId:actor.id,sessionDigest:session,selection,allowedVehicleIds:[vehicleId],
      physicalAuthorityRevision:'physical',financialAuthorityRevision:'financial',inventoryRevision:'inventory',
      sourceRevision:'source',policyRevision:'policy',expiresAtMs:100,
      minimumSample:state.changeSample&&state.tx===2?2:state.minimumSample,internalRepairs:[{vehicleId,repairId,repairVersion:4}]};},
    async admit(){state.admissions++;return true;},
    async base(){const repairs=[base('internal',repairId),base('external','external-1')];
      return {coverage:{internal:'complete',external:'complete'},repairs,lines:repairs.map(r=>({
        canonicalLineId:'labor-'+r.mode,organizationId,vehicleId,repairId:r.repairId,mode:r.mode,kind:'labor',
        currency:'RUB',netKopecks:r.mode==='internal'?'100':'300',reconciledAtMs:20}))};},
    async authorizeRepair(){return true;},
    async finance(_q,_request,scope,repairVersion,pin){state.source++;
      return {scope,repairVersion,confirmedAtMs:6,sourceRevision:pin.sourceRevision,policyRevision:pin.policyRevision,
        asOfMs:pin.asOfMs,coverage:state.partial?'partial':'complete',lines:[]};}
  };
  const service=new FleetRepairMaterialComparisonReport(db,providers,()=>30);
  return {state,service,read:()=>service.read(actor,session,selection)};
}
test('real P12-08 projector yields aggregate difference without raw evidence',async()=>{
  const f=fixture(),r=await f.read();
  assert.equal(f.state.tx,2);assert.equal(r.comparisonStatus,'comparable');
  assert.deepEqual(r.difference,{numerator:'200',denominator:'1'});
  assert.equal(r.summaries[0].totalKopecks,'100');
  assert.equal('lines' in r,false);assert.equal('repairs' in r,false);
});
test('partial materials block total and comparison, not observed labor',async()=>{
  const f=fixture();f.state.partial=true;const r=await f.read();
  assert.equal(r.summaries[0].totalKopecks,null);assert.equal(r.difference,null);
  assert.equal(r.summaries[0].components[0].observedKopecks,'100');
  assert.equal(r.comparisonStatus,'incomplete_evidence');
});
test('sample threshold is server controlled and rechecked',async()=>{
  const f=fixture();f.state.minimumSample=2;assert.equal((await f.read()).comparisonStatus,'insufficient_sample');
  const g=fixture();g.state.changeSample=true;await assert.rejects(g.read(),/material_cohort_snapshot_changed/);
  const h=fixture();h.state.minimumSample=undefined;await assert.rejects(h.read());assert.equal(h.state.source,0);
});
test('owner and current vehicle membership are mandatory before finance',async()=>{
  const f=fixture();f.state.owner=false;await assert.rejects(f.read());assert.equal(f.state.source,0);
  const g=fixture();g.state.owned=false;await assert.rejects(g.read());assert.equal(g.state.source,0);
});
test('driver cannot request owner financial report',async()=>{
  const f=fixture();await assert.rejects(f.service.read({...actor,roles:['client','driver']},session,selection));
  assert.equal(f.state.admissions,0);
});
