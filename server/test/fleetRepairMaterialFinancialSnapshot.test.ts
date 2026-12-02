import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetConfirmedRepairMaterialSnapshot} from '../src/services/fleetConfirmedRepairMaterialSnapshot.ts';
import {FleetRepairMaterialFinancialSnapshot} from '../src/services/fleetRepairMaterialFinancialSnapshot.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),vehicleId:id(2),repairId:id(3)},session='a'.repeat(64);
const actor:AuthUser={id:id(8),name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const row=(sequence:number,at_ms:number,payload:unknown,actor_id=id(9))=>({sequence,at_ms,payload,actor_id,event_id:id(100+sequence)});
function fixture(){
  const state={tx:0,source:0,financialChecks:0,physicalReads:0,now:20,denied:false,foreign:false,change:false,stale:false,
    expired:false,sourceMismatch:false,partial:false};
  const repair=[row(1,1,{kind:'opened',description:'Работа',defectIds:[],plannedEndMs:null}),
    row(2,2,{kind:'started'}),row(3,5,{kind:'reported',report:{finishedAtMs:5,workSummary:'Работа',evidenceRef:id(11),
      labor:[{lineId:id(12),workerId:id(9),fromMs:2,toMs:5,description:'Работа'}],materials:[]}}),
    row(4,6,{kind:'confirmed',basis:'Проверено',evidenceRef:id(13)},actor.id)];
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    state.tx++;
    const index=state.tx;
    const q={async query(sql:string,params?:unknown[]){
      assert.equal(index,state.tx);
      if(sql.startsWith('set transaction'))return [];
      if(sql==='select financial_fixture'){assert.equal(index,1);return [];}
      state.physicalReads++;assert.deepEqual(params,[scope.organizationId,scope.vehicleId,scope.repairId]);
      if(sql.includes('fleet_internal_repair_events'))return repair;
      if(sql.includes('fleet_internal_repair_material_links'))return [];
      throw Error('unexpected query');
    },async one(){return {standby:false};}} as unknown as Queryable;
    const result=await fn(q);
    if(index===2&&state.expired)state.now=100;
    return result;
  }} as Db;
  const physical=new FleetConfirmedRepairMaterialSnapshot(db,async()=>({
    actorId:actor.id,sessionDigest:session,scope,authorityRevision:'physical',evidenceRevision:'stock',expiresAtMs:200
  }),async()=>true,()=>state.now);
  const service=new FleetRepairMaterialFinancialSnapshot(physical,async()=>{
    state.financialChecks++;
    if(state.denied)throw Error('denied');
    return {actorId:actor.id,sessionDigest:state.foreign?'b'.repeat(64):session,scope,authorityRevision:'finance',
      repairVersion:state.stale?3:4,sourceRevision:state.change&&state.tx===2?'changed':'source',
      policyRevision:'policy',expiresAtMs:100};
  },async(q,c,pin)=>{
    state.source++;await q.query('select financial_fixture');
    assert.deepEqual(c.scope,scope);
    return {scope,...pin,confirmedAtMs:6,sourceRevision:state.sourceMismatch?'different':pin.sourceRevision,
      coverage:state.partial?'partial':'complete',lines:[]};
  },()=>state.now);
  return {state,read:()=>service.read(actor,session,scope)};
}
test('physical and financial source are composed before fresh grant transaction',async()=>{
  const f=fixture(),r=await f.read();
  assert.equal(r.totalNetKopecks,'0');assert.equal(f.state.tx,2);
  assert.equal(f.state.source,1);assert.equal(f.state.financialChecks,4);
});
test('independent financial grant is mandatory before physical disclosure',async()=>{
  const f=fixture();f.state.denied=true;await assert.rejects(f.read(),/denied/);
  assert.equal(f.state.physicalReads,0);assert.equal(f.state.source,0);
  f.state.denied=false;f.state.foreign=true;await assert.rejects(f.read());assert.equal(f.state.source,0);
});
test('changed fresh financial source pin or expiry prevents result',async()=>{
  const f=fixture();f.state.change=true;await assert.rejects(f.read(),/material_financial_snapshot_changed/);
  const g=fixture();g.state.expired=true;await assert.rejects(g.read(),/material_financial_snapshot_changed/);
});
test('stale repair or inconsistent provider evidence cannot produce valuation',async()=>{
  const f=fixture();f.state.stale=true;await assert.rejects(f.read());assert.equal(f.state.source,0);
  const g=fixture();g.state.sourceMismatch=true;await assert.rejects(g.read(),/invalid_reconciled_material_valuation/);
});
test('partial valuation is not a zero or complete cost',async()=>{
  const f=fixture();f.state.partial=true;
  assert.deepEqual(await f.read(),{cost:{coverage:'partial',lineIds:[]},lines:[],totalNetKopecks:null});
});
