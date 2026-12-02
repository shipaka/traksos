import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetConfirmedRepairMaterialSnapshot} from '../src/services/fleetConfirmedRepairMaterialSnapshot.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),vehicleId:id(2),repairId:id(3)},session='a'.repeat(64);
const actor:AuthUser={id:id(8),name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const row=(sequence:number,at_ms:number,payload:unknown,actor_id=id(9))=>({sequence,at_ms,payload,actor_id,event_id:id(100+sequence)});
function fixture(){
  const state={tx:0,grants:0,budgets:0,reads:0,allow:true,standby:false,change:false,foreign:false,now:10,expires:100};
  const repair=[row(1,1,{kind:'opened',description:'Работа',defectIds:[],plannedEndMs:null}),
    row(2,2,{kind:'started'}),row(3,5,{kind:'reported',report:{finishedAtMs:5,workSummary:'Работа',evidenceRef:id(11),
      labor:[{lineId:id(12),workerId:id(9),fromMs:2,toMs:5,description:'Работа'}],materials:[]}}),
    row(4,6,{kind:'confirmed',basis:'Проверено',evidenceRef:id(13)},actor.id)];
  const q={async query(sql:string,params?:unknown[]){
    if(sql.startsWith('set transaction')){assert.equal(sql,'set transaction isolation level repeatable read read only');return [];}
    state.reads++;assert.deepEqual(params,[s.organizationId,s.vehicleId,s.repairId]);
    if(sql.includes('fleet_internal_repair_events'))return repair;
    if(sql.includes('fleet_internal_repair_material_links'))return [];
    throw Error('unexpected query');
  },async one(sql:string){assert.equal(sql,'select pg_is_in_recovery() as standby');return {standby:state.standby};}} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){state.tx++;return fn(q);}} as Db;
  const service=new FleetConfirmedRepairMaterialSnapshot(db,async(_q,a,ctx)=>{
    state.grants++;assert.equal(a.id,actor.id);assert.equal(ctx.sessionDigest,session);
    return {actorId:actor.id,sessionDigest:state.foreign?'b'.repeat(64):session,scope:s,
      authorityRevision:'grant-1',evidenceRevision:state.change&&state.tx===2?'e2':'e1',expiresAtMs:state.expires};
  },async()=>{state.budgets++;return state.allow;},()=>state.now);
  return {state,service,read:()=>service.read(actor,session,s)};
}
test('primary repeatable-read source and fresh independent grant precede release',async()=>{
  const f=fixture(),r=await f.read();assert.deepEqual(r.lines,[]);assert.equal(r.financialCoverage,'unavailable');
  assert.equal(f.state.tx,2);assert.equal(f.state.grants,4);assert.equal(f.state.budgets,1);assert.equal(f.state.reads,2);
});
test('budget rejection does not query material or open a transaction',async()=>{
  const f=fixture();f.state.allow=false;await assert.rejects(f.read());
  assert.equal(f.state.tx,0);assert.equal(f.state.reads,0);
});
test('standby and wrong session fail closed before material queries',async()=>{
  const f=fixture();f.state.standby=true;await assert.rejects(f.read());assert.equal(f.state.grants,0);
  f.state.standby=false;f.state.foreign=true;await assert.rejects(f.read());assert.equal(f.state.reads,0);
});
test('fresh evidence revision change rejects the entire historical response',async()=>{
  const f=fixture();f.state.change=true;await assert.rejects(f.read(),/confirmed_material_snapshot_changed/);
  assert.equal(f.state.tx,2);
});
test('expired historical authority and noncanonical scope are rejected',async()=>{
  const f=fixture();f.state.expires=10;await assert.rejects(f.read());assert.equal(f.state.reads,0);
  await assert.rejects(f.service.read(actor,session,{...s,extra:true}));assert.equal(f.state.budgets,1);
});
