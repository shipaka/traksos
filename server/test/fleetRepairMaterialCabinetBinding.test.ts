import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {MaterialCohortProviders} from '../src/services/fleetRepairMaterialCohortSnapshot.ts';
import {FleetRepairMaterialCabinetBinding,type MaterialCabinetResolution} from '../src/services/fleetRepairMaterialCabinetBinding.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const session='a'.repeat(64),body={cohortKey:'approved',fromMs:1,toMs:20};
function fixture(){
  const state={tx:0,now:30,resolve:0,admit:0,cohortAdmit:0,base:0,denied:false,foreign:false,
    changedAt:0,wrongSample:false,expired:false,standby:false,policyMismatch:false};
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const tx=++state.tx;
    const q={async query(sql:string){
      assert.equal(state.tx,tx);
      if(sql.startsWith('set transaction'))return [];
      if(sql.includes('pg_is_in_recovery'))return [{standby:state.standby}];
      if(sql.includes('from users'))return [{id:actor.id}];
      throw Error('unexpected query '+sql);
    },async one(sql:string){
      if(sql.includes('pg_is_in_recovery'))return {standby:state.standby};
      throw Error('unexpected one');
    }} as unknown as Queryable;
    return fn(q);
  }} as Db;
  const resolution:MaterialCabinetResolution={
    async admit(){state.admit++;return !state.denied;},
    async resolve(_q,_actor,ctx){
      state.resolve++;
      assert.equal(ctx.sessionDigest,session);
      assert.deepEqual(ctx.request,body);
      return {actorId:actor.id,sessionDigest:state.foreign?'b'.repeat(64):session,
        organizationId:actor.id,...body,workScopeId:'brakes',vehicleClassId:'truck',minimumSample:2,
        mappingRevision:state.changedAt&&state.tx>=state.changedAt?'v2':'v1',policyRevision:'policy',
        expiresAtMs:state.expired?30:100};
    }
  };
  const providers:MaterialCohortProviders={
    async admit(){state.cohortAdmit++;return true;},
    async authorize(_q,_actor,req){return {actorId:actor.id,sessionDigest:session,selection:req.selection,
      allowedVehicleIds:[],physicalAuthorityRevision:'physical',financialAuthorityRevision:'financial',
      inventoryRevision:'inventory',sourceRevision:'source',policyRevision:state.policyMismatch?'other':'policy',
      expiresAtMs:100,minimumSample:state.wrongSample?1:2,internalRepairs:[]};},
    async base(){state.base++;return {coverage:{internal:'complete',external:'complete'},repairs:[],lines:[]};},
    async authorizeRepair(){throw Error('no repair');},
    async finance(){throw Error('no repair');}
  };
  const service=new FleetRepairMaterialCabinetBinding(db,resolution,providers,()=>state.now);
  return {state,service,read:()=>service.read(actor,session,body)};
}
test('existing cabinet envelope uses approved server mapping and same-snapshot grant fences',async()=>{
  const f=fixture(),r=await f.read();
  assert.equal(r.cohortKey,body.cohortKey);assert.equal(r.report.organizationId,actor.id);
  assert.equal(r.report.minimumSample,2);assert.equal(r.report.comparisonStatus,'insufficient_sample');
  assert.equal(f.state.tx,3);assert.equal(f.state.resolve,7);assert.equal(f.state.base,1);
  assert.equal(f.state.admit,1);assert.equal(f.state.cohortAdmit,1);
  assert.equal('lines' in r.report,false);assert.equal('sessionDigest' in r,false);
});
test('client cannot provide selection, threshold, identity or session in request body',async()=>{
  const f=fixture();
  for(const extra of [{minimumSample:1},{organizationId:actor.id},{sessionDigest:session},{workScopeId:'brakes'}])
    await assert.rejects(f.service.read(actor,session,{...body,...extra}));
  assert.equal(f.state.tx,0);assert.equal(f.state.admit,0);
});
test('denied admission, foreign session, expired mapping or standby never reads financial evidence',async()=>{
  const f=fixture();f.state.denied=true;await assert.rejects(f.read());assert.equal(f.state.tx,0);
  for(const k of ['foreign','expired','standby'] as const){
    const g=fixture();g.state[k]=true;await assert.rejects(g.read());assert.equal(g.state.cohortAdmit,0);assert.equal(g.state.base,0);
  }
});
test('mapping change before source or in fresh snapshot invalidates response',async()=>{
  const f=fixture();f.state.changedAt=2;await assert.rejects(f.read(),/Область доступа изменилась/);assert.equal(f.state.base,0);
  const g=fixture();g.state.changedAt=3;await assert.rejects(g.read(),/Область доступа изменилась/);assert.equal(g.state.base,1);
});
test('independent financial grant must agree with approved policy and sample threshold',async()=>{
  const f=fixture();f.state.wrongSample=true;await assert.rejects(f.read());assert.equal(f.state.base,0);
  const g=fixture();g.state.policyMismatch=true;await assert.rejects(g.read());assert.equal(g.state.base,0);
});
test('driver cannot enter cabinet resolution',async()=>{
  const f=fixture();await assert.rejects(f.service.read({...actor,roles:['client','driver']},session,body));
  assert.equal(f.state.admit,0);
});
