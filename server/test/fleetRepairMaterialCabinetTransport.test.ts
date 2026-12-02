import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser,type Ctx} from '../src/http/router.ts';
import {registerFleetRepairCostCabinetRoutes,FLEET_REPAIR_COST_CAPABILITY_PATH,FLEET_REPAIR_COST_PATH} from '../src/http/fleetRepairCostRoutes.ts';
import type {MaterialCabinetTransportDeps} from '../src/http/fleetRepairMaterialCabinetTransport.ts';
const org='11111111-1111-4111-8111-111111111111',token='a'.repeat(43),session=createHash('sha256').update(token).digest('hex');
const actor:AuthUser={id:org,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const body={cohortKey:'approved',fromMs:1,toMs:20};
function fixture(){
  const state={tx:0,admit:0,base:0,cap:0,disclose:0,deny:false,disclosureDenied:false,changed:false,foreign:false,revoked:false,sessionChanged:false};
  const q:Queryable={async query<T>(sql:string,params?:unknown[]){if(sql.startsWith('set transaction'))return [] as T[];
    if(sql.includes('pg_is_in_recovery'))return [{standby:false}] as T[];
    if(sql.includes('from sessions s join users')){
      assert.deepEqual(params,[session,org]);assert.ok(sql.includes('clock_timestamp()'));
      return (state.revoked?[]:[{actor_id:org,expiry:'fixture-expiry',
        expiry_ms:String(expiry+(state.sessionChanged&&state.disclose?1000:0)),roles:['client']}]) as T[];
    }
    if(sql.includes('from users'))return [{id:org}] as T[];throw Error('unexpected query '+sql);},
    async one<T>(sql:string,params?:unknown[]){if(sql.includes('from sessions s join users')){
      assert.deepEqual(params,[session,org]);assert.ok(sql.includes('clock_timestamp()'));
      return (state.revoked?null:{actor_id:org,expiry:'fixture-expiry',
        expiry_ms:String(expiry+(state.sessionChanged&&state.disclose?1000:0)),roles:['client']}) as T|null;
    }if(sql.includes('pg_is_in_recovery'))return {standby:false} as T;
      if(sql.includes('from users'))return {id:org} as T;throw Error('unexpected one');}};
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){state.tx++;return fn(q);},
    async exec(){throw Error('write');},async close(){}};
  const deps:MaterialCabinetTransportDeps={
    async authorize(_q,_a,c){assert.equal(c.sessionDigest,session);
      return {actorId:org,sessionDigest:state.foreign?'b'.repeat(64):session,operation:c.operation,
        revision:state.changed&&state.disclose?'changed':'r1',expiresAtMs:Date.now()+1000000 /* overwritten below */};},
    async admit(){state.admit++;return !state.deny;},
    async disclose(){state.disclose++;return !state.disclosureDenied;},
    async capabilitySource(){state.cap++;return {organizationId:org,accessRevision:'r1',
      options:[{cohortKey:'approved',label:'Тормоза',workScopeId:'brakes',vehicleClassId:'truck',minimumSample:2}]};},
    resolution:{async admit(){return true;},async resolve(_q,_a,c){return {actorId:org,sessionDigest:session,organizationId:org,
      ...c.request,workScopeId:'brakes',vehicleClassId:'truck',minimumSample:2,mappingRevision:'r1',policyRevision:'policy',expiresAtMs:expiry};}},
    providers:{async admit(){return true;},async authorize(_q,_a,c){return {actorId:org,sessionDigest:session,selection:c.selection,
      allowedVehicleIds:[],physicalAuthorityRevision:'physical',financialAuthorityRevision:'financial',inventoryRevision:'inventory',
      sourceRevision:'source',policyRevision:'policy',expiresAtMs:expiry,minimumSample:2,internalRepairs:[]};},
      async base(){state.base++;return {coverage:{internal:'complete',external:'complete'},repairs:[],lines:[]};},
      async authorizeRepair(){throw Error('no repair');},async finance(){throw Error('no repair');}}
  };
  const expiry=Date.now()+1000000;
  const original=deps.authorize;deps.authorize=async(...args)=>({...await original(...args) as object,expiresAtMs:expiry});
  const router=new Router();
  const mount=()=>registerFleetRepairCostCabinetRoutes(router,db,{enabled:true,backend:'material',material:deps});
  const ctx=(raw:unknown=body,authorization:string='Bearer '+token)=>({user:actor,query:new URLSearchParams(),body:raw,
    rawBody:JSON.stringify(raw),req:{headers:{authorization}}}) as unknown as Ctx;
  const call=(op:'report'|'capability',c=ctx())=>Promise.resolve(router.match(op==='report'?'POST':'GET',
    op==='report'?FLEET_REPAIR_COST_PATH:FLEET_REPAIR_COST_CAPABILITY_PATH)!.route.handler(c));
  return {db,deps,router,state,mount,ctx,call};
}
test('default off, incomplete material deps and duplicate mounting fail closed',()=>{
  const f=fixture();
  assert.equal(registerFleetRepairCostCabinetRoutes(f.router,f.db,{enabled:false,backend:'material',material:f.deps}),false);
  assert.equal(registerFleetRepairCostCabinetRoutes(f.router,f.db,{enabled:true,backend:'material',material:{...f.deps,disclose:undefined} as any}),false);
  assert.equal(f.router.match('POST',FLEET_REPAIR_COST_PATH),null);
  assert.equal(f.mount(),true);assert.equal(f.mount(),false);
});
test('existing paths return canonical capability and report envelopes with independent disclosure',async()=>{
  const f=fixture();f.mount();
  const cap=await f.call('capability');assert.equal(cap.enabled,true);
  const report=await f.call('report');assert.equal(report.cohortKey,'approved');
  assert.equal(report.report.comparisonStatus,'insufficient_sample');assert.equal(f.state.disclose,2);
  assert.equal(f.state.base,1);assert.equal('sessionDigest' in report,false);
});
test('invalid bearer or client supplied identity never enters admission',async()=>{
  const f=fixture();f.mount();
  await assert.rejects(f.call('report',f.ctx(body,'Bearer bad')));
  await assert.rejects(f.call('report',f.ctx({...body,sessionDigest:session})));
  assert.equal(f.state.admit,0);
});
test('admission or foreign session rejects without source access',async()=>{
  const f=fixture();f.mount();f.state.deny=true;await assert.rejects(f.call('report'));
  assert.equal(f.state.tx,0);
  f.state.deny=false;f.state.foreign=true;await assert.rejects(f.call('capability'));
  assert.equal(f.state.cap,0);
});
test('disclosure denial and changed final grant never fall back to another report',async()=>{
  const f=fixture();f.mount();f.state.disclosureDenied=true;await assert.rejects(f.call('report'));
  assert.equal(f.state.base,1);
  const g=fixture();g.mount();g.state.changed=true;await assert.rejects(g.call('capability'),/Область доступа изменилась/);
  assert.equal(g.state.cap,2);
});

test('canonical session revocation blocks both backend operations before data access',async()=>{
  const f=fixture();f.mount();f.state.revoked=true;
  await assert.rejects(f.call('capability'));await assert.rejects(f.call('report'));
  assert.equal(f.state.cap,0);assert.equal(f.state.base,0);
});
test('session replacement or expiry change during final disclosure rejects the result',async()=>{
  const f=fixture();f.mount();f.state.sessionChanged=true;
  await assert.rejects(f.call('report'),/Область доступа изменилась/);
  assert.equal(f.state.base,1);assert.equal(f.state.disclose,1);
});
