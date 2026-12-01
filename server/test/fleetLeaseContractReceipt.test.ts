import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,HttpError,type Ctx} from '../src/http/router.ts';
import {readFleetLeaseContractReceipt,type LeaseReceiptPolicy} from '../src/services/fleetLeaseContractReceipt.ts';
import {registerFleetLeaseContractReceiptRoutes} from '../src/http/fleetLeaseContractReceiptRoutes.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest} from '../src/services/fleetLeaseContractSnapshot.ts';
import type {LeaseContractEvidence} from '../src/domain/fleetLeaseContractEvidence.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const requestId='00000000-0000-4000-8000-000000000002';
const intentId='00000000-0000-4000-8000-000000000003';
const organizationId='00000000-0000-4000-8000-000000000004';
const vehicleId='00000000-0000-4000-8000-000000000005';
const membershipId='00000000-0000-4000-8000-000000000006';
const caller={actorId,sessionHash:'a'.repeat(64)};
const intent={requestId,intentId,expectedRevision:0};
const scope={organizationId,authorityEpoch:'e1',snapshotRevision:'s1'};
const vehicles=[{vehicleId,vehicleEpoch:'v1'}];
const row:LeaseContractEvidence={organizationId,authorityEpoch:'e1',contractId:'contract',vehicleId,
  vehicleEpoch:'v1',kind:'rental',revision:1,state:'confirmed',startOn:'2026-01-01',endOn:'2027-01-01',
  assetOwnerPartyId:'lessor',fleetPartyId:'fleet',documentRevisionId:'doc',maintenance:'fleet',repair:'shared'};
function fixture(){
  const state={live:true,binding:true,receipt:true,member:true,owned:true,selected:true,published:true,allowed:true,
    permitExpired:true,permitRenewed:true,changeOnSecond:false,manifest:leaseContractManifestDigest(scope,vehicles,[row]),
    digest:leaseContractRevisionDigest(row),intentLive:true,actor:actorId,revision:1,transactions:0,budget:true,enabled:true};
  const calls:string[]=[];
  const q:Queryable={
    async query<T>(sql:string,p:unknown[]=[]):Promise<T[]>{
      if(sql.startsWith('set '))return [];
      assert.match(sql,/^\s*select/i);
      if(sql.includes('from fleet_lease_contract_intents')){
        assert.deepEqual(p,[actorId,requestId,intentId]);calls.push('binding');
        return (state.binding?[{intent_id:intentId,request_id:requestId,actor_id:actorId,session_binding:'b'.repeat(64),
          approval_id:'approval',expected_revision:0,row_digest:state.digest,live:state.intentLive}]:[]) as unknown as T[];
      }
      if(sql.includes('from fleet_organization_memberships'))return (state.member?[{membership_id:membershipId}]:[]) as unknown as T[];
      if(sql.includes('from fleet_lease_contract_publications'))return (state.published?[{snapshot_revision:'s1',generation:1,
        manifest_digest:state.manifest,approval_id:'pub'}]:[]) as unknown as T[];
      if(sql.includes('request_id=$3'))return (state.receipt?[{actor_id:state.actor,contract_id:'contract',revision:state.revision}]:[]) as unknown as T[];
      if(sql.includes('from fleet_lease_contract_revisions'))return [row] as unknown as T[];
      if(sql.includes('from vehicles'))return (state.owned?[{vehicle_id:vehicleId}]:[]) as unknown as T[];
      throw Error('unexpected query');
    },
    async one<T>():Promise<T|null>{return {allowed:state.live} as T;}
  };
  const db:Db={driver:'pg',query:q.query,one:q.one,async tx<T>(fn:(q:Queryable)=>Promise<T>){
    state.transactions++;if(state.changeOnSecond&&state.transactions===2)state.member=false;
    return fn(q);
  },async exec(){throw Error('unexpected exec');},async close(){}};
  const policy:LeaseReceiptPolicy={
    async select(_q,_c,b){return state.selected&&(b.live||state.permitExpired)&&state.permitRenewed?{scope,vehicles}:null;},
    async allowPublication(){return state.published;},async allowReceipt(){calls.push('permit');return state.allowed;}
  };
  return {state,db,policy,calls,read:()=>readFleetLeaseContractReceipt(db,caller,intent,policy)};
}
test('exact receipt returned only after two read-only snapshots, no private fields',async()=>{
  const f=fixture();assert.deepEqual(await f.read(),{status:'confirmed',request_id:requestId,revision:1});
  assert.equal(f.state.transactions,2);
});
test('missing binding or committed row is unavailable, not proof of failure',async()=>{
  for(const change of [{binding:false},{receipt:false}]){
    const f=fixture();Object.assign(f.state,change);assert.deepEqual(await f.read(),{status:'unavailable'});
  }
});
test('wrong actor, revision, or changed row digest is denied',async()=>{
  for(const change of [{actor:vehicleId},{revision:2},{digest:'f'.repeat(64)}]){
    const f=fixture();Object.assign(f.state,change);assert.deepEqual(await f.read(),{status:'unavailable'});
  }
});
test('current session, membership, vehicle and manifest required',async()=>{
  for(const change of [{live:false},{member:false},{owned:false},{published:false},{manifest:'e'.repeat(64)}]){
    const f=fixture();Object.assign(f.state,change);assert.deepEqual(await f.read(),{status:'unavailable'});
  }
});
test('expired intent may disclose only under explicit receipt policy, not write authority',async()=>{
  const f=fixture();f.state.intentLive=false;
  assert.equal((await f.read()).status,'confirmed');
  f.state.permitExpired=false;assert.equal((await f.read()).status,'unavailable');
  f.state.permitExpired=true;f.state.permitRenewed=false;assert.equal((await f.read()).status,'unavailable');
});
test('independent grant denial and fresh revocation suppress receipt',async()=>{
  for(const change of [{selected:false},{allowed:false},{changeOnSecond:true}]){
    const f=fixture();Object.assign(f.state,change);assert.equal((await f.read()).status,'unavailable');
  }
});
test('default off and strict separate HTTP lookup budget',async()=>{
  const f=fixture(),r=new Router(),path='/api/fleet/lease-contracts/receipt';
  registerFleetLeaseContractReceiptRoutes(r,f.db);assert.equal(r.match('POST',path),null);
  assert.throws(()=>registerFleetLeaseContractReceiptRoutes(r,f.db,{enabled:true}));
  registerFleetLeaseContractReceiptRoutes(r,f.db,{enabled:true,allowProductionRead:()=>f.state.enabled,
    policy:f.policy,budget:{async consume(id,op){assert.equal(id,actorId);assert.equal(op,'lease-contract-receipt');return f.state.budget;}}});
  const body={request_id:requestId,intent_id:intentId,expected_revision:0};
  const c:Ctx={user:{id:actorId,phone:'',name:null,roles:['client'],status:'active',owner_id:null},
    req:{headers:{authorization:'Bearer test-token'}} as Ctx['req'],params:{},query:new URLSearchParams(),
    body,rawBody:JSON.stringify(body),headers:{},ip:''};
  const run=(x=c)=>r.match('POST',path)!.route.handler(x);
  assert.deepEqual(await run(),{status:'confirmed',request_id:requestId,revision:1});
  await assert.rejects(async()=>run({...c,body:{...body,organization_id:organizationId}}),(e:unknown)=>e instanceof HttpError&&e.status===400);
  f.state.budget=false;await assert.rejects(async()=>run(),(e:unknown)=>e instanceof HttpError&&e.status===429);
});
test('non-PG and malformed intent fail closed before transactions',async()=>{
  const f=fixture();
  assert.equal((await readFleetLeaseContractReceipt({...f.db,driver:'mini'},caller,intent,f.policy)).status,'unavailable');
  assert.equal((await readFleetLeaseContractReceipt(f.db,caller,{...intent,expectedRevision:-1},f.policy)).status,'unavailable');
  assert.equal(f.state.transactions,0);
});
