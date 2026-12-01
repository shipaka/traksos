import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,HttpError,type Ctx} from '../src/http/router.ts';
import {parseLeaseRevisionIntent,registerFleetLeaseContractRoutes,type LeaseContractRouteOptions} from '../src/http/fleetLeaseContractRoutes.ts';
import type {LeaseAppendCommand,LeaseAppendAuthority} from '../src/services/fleetLeaseContractAppend.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest} from '../src/services/fleetLeaseContractSnapshot.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const vehicleId='00000000-0000-4000-8000-000000000002';
const requestId='00000000-0000-4000-8000-000000000003';
const intentId='00000000-0000-4000-8000-000000000004';
const organizationId='00000000-0000-4000-8000-000000000005';
const body={request_id:requestId,intent_id:intentId,expected_revision:0};
const scope={organizationId,authorityEpoch:'e1',snapshotRevision:'s1'};
const vehicles=[{vehicleId,vehicleEpoch:'v1'}];
const command:LeaseAppendCommand={requestId,expectedRevision:0,row:{
  organizationId,authorityEpoch:'e1',contractId:'contract',vehicleId,vehicleEpoch:'v1',
  kind:'rental',revision:1,state:'confirmed',startOn:'2026-01-01',endOn:'2027-01-01',
  assetOwnerPartyId:'lessor',fleetPartyId:'fleet',documentRevisionId:'doc',maintenance:'fleet',repair:'shared'}};
const path='/api/fleet/lease-contracts/revisions';
function ctx(p:Partial<Ctx>={}):Ctx{
  return {user:{id:actorId,phone:'',name:null,roles:['client'],status:'active',owner_id:null},
    req:{headers:{authorization:'Bearer test-token'}} as Ctx['req'],params:{},query:new URLSearchParams(),
    body,rawBody:JSON.stringify(body),headers:{},ip:'',...p};
}
function fixture(){
  const state={enabled:true,live:true,budget:true,allowed:true,postAllowed:true,lockedAllowed:true,resolution:command as LeaseAppendCommand|null,
    ack:true,replay:false,committed:false};
  const calls:string[]=[];
  let checks=0;
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{
      if(sql.startsWith('set local'))return [];
      if(sql.includes('limit 5001'))return (state.replay?[command.row]:[]) as unknown as T[];
      if(sql.includes('request_id=$3'))return (state.replay?[{actor_id:actorId,contract_id:'contract',revision:1}]:[]) as unknown as T[];
      if(sql.startsWith('insert into fleet_lease_contract_revisions')){
        calls.push('insert');return (state.ack?[{request_id:requestId,actor_id:actorId,revision:1}]:[]) as unknown as T[];
      }
      throw new Error('unexpected query');
    },
    async one<T>():Promise<T|null>{throw new Error('unexpected tx one');}
  };
  const db:Db={driver:'pg',query:q.query,async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
    assert.match(sql,/u.roles=array\['client'\]/);
    assert.deepEqual(params,[createHash('sha256').update('test-token').digest('hex'),actorId]);
    calls.push('live');return {allowed:state.live} as T;
  },async tx<T>(fn:(q:Queryable)=>Promise<T>){calls.push('tx');const result=await fn(q);state.committed=true;return result;},
  async exec(){throw Error('unexpected exec');},async close(){}};
  const authority:LeaseAppendAuthority={
    async lockAndAuthorize(){return {scope,vehicles,nextSnapshotRevision:'s2',
      manifestDigest:leaseContractManifestDigest(scope,vehicles,state.replay?[command.row]:[])};},
    async verifiedDocuments(_q,_c,_s,rows){return rows.map(leaseContractRevisionDigest);},
    async approveChange(){return true;},async stillCurrent(){return true;},
    async publish(){calls.push('publish');return true;}
  };
  const options:LeaseContractRouteOptions={enabled:true,allowProductionWrite:()=>state.enabled,authority,
    budget:{async consume(id,op){assert.equal(id,actorId);assert.equal(op,'lease-contract-append');calls.push('budget');return state.budget;}},
    resolver:{async resolve(c,intent){assert.equal(c.actorId,actorId);assert.equal(intent.intentId,intentId);
      calls.push('resolve');return state.resolution;},
      async stillAllowed(){checks++;calls.push('allowed');return checks===1?state.allowed:state.postAllowed;},
      async stillAllowedLocked(){calls.push('locked-intent');return state.lockedAllowed;}}};
  const router=new Router();registerFleetLeaseContractRoutes(router,db,options);
  const run=(c=ctx())=>router.match('POST',path)!.route.handler(c);
  return {state,calls,db,options,run,router};
}
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
test('strict revision intent excludes caller-controlled scope and authority fields',()=>{
  assert.deepEqual(parseLeaseRevisionIntent(body),{requestId,intentId,expectedRevision:0});
  for(const value of [null,[],{...body,organization_id:organizationId},{...body,actor_id:actorId},
    {...body,expected_revision:'0'},{...body,expected_revision:-1},{...body,expected_revision:2147483647},
    {...body,intent_id:'bad'},{request_id:requestId,intent_id:intentId}]){
    assert.throws(()=>parseLeaseRevisionIntent(value),status(400));
  }
});
test('default off, missing independent dependencies reject activation, no duplicate calendar route',()=>{
  const f=fixture(),r=new Router();
  registerFleetLeaseContractRoutes(r,f.db);
  assert.equal(r.match('POST',path),null);
  assert.throws(()=>registerFleetLeaseContractRoutes(r,f.db,{enabled:true}));
  assert.throws(()=>registerFleetLeaseContractRoutes(r,{...f.db,driver:'mini'},f.options));
  assert.equal(f.router.match('GET','/api/fleet/lease-calendar'),null);
});
test('strict authenticated owner, bearer, query and raw body limits',async()=>{
  for(const c of [ctx({user:null}),ctx({user:{...ctx().user!,roles:['client','driver']}}),
    ctx({req:{headers:{authorization:'bad'}} as Ctx['req']}),
    ctx({query:new URLSearchParams('organization_id=foreign')}),ctx({rawBody:'x'.repeat(4097)})]){
    const f=fixture();await assert.rejects(async()=>f.run(c),(e:unknown)=>e instanceof HttpError&&[400,403].includes(e.status));
    assert.deepEqual(f.calls,[]);
  }
});
test('deployment, session and durable budget deny before resolving intent',async()=>{
  for(const [change,code] of [[{enabled:false},403],[{live:false},403],[{budget:false},429]] as const){
    const f=fixture();Object.assign(f.state,change);
    await assert.rejects(async()=>f.run(),status(code));assert.equal(f.calls.includes('resolve'),false);
  }
});
test('missing resolver grant, mismatched request/revision or revoked pre-grant cannot dispatch',async()=>{
  for(const change of [{resolution:null},{resolution:{...command,requestId:intentId}},
    {resolution:{...command,row:{...command.row,revision:2}}},{allowed:false}]){
    const f=fixture();Object.assign(f.state,change);
    await assert.rejects(async()=>f.run(),status(403));assert.equal(f.calls.includes('tx'),false);
  }
});
test('exact append and replay acknowledge only request and revision, no private row fields',async()=>{
  for(const replay of [false,true]){
    const f=fixture();f.state.replay=replay;
    assert.deepEqual(await f.run(),{status:replay?'replayed':'saved',request_id:requestId,revision:1});
    assert.equal(f.state.committed,true);assert.equal(f.calls.includes('insert'),!replay);
  }
});
test('failed append is unavailable, not proof of no commit',async()=>{
  const f=fixture();f.state.ack=false;
  await assert.rejects(async()=>f.run(),(e:unknown)=>e instanceof HttpError&&e.status===503&&e.code==='lease_contract_unavailable');
  assert.equal(f.state.committed,false);
});
test('post-commit revocation hides acknowledgment without claiming rollback',async()=>{
  const f=fixture();f.state.postAllowed=false;
  await assert.rejects(async()=>f.run(),status(503));assert.equal(f.state.committed,true);
  assert.equal(f.calls.includes('publish'),true);
});

test('locked intent revocation prevents append even after successful HTTP preflight',async()=>{
  const f=fixture();f.state.lockedAllowed=false;
  await assert.rejects(async()=>f.run(),status(503));assert.equal(f.calls.includes('locked-intent'),true);
  assert.equal(f.calls.includes('insert'),false);
});
