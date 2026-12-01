import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {LeaseAppendCommand} from '../src/services/fleetLeaseContractAppend.ts';
import {issueFleetLeaseIntent,createFleetLeaseIntentResolver,type LeaseIntentPolicy} from '../src/services/fleetLeaseContractIntent.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const requestId='00000000-0000-4000-8000-000000000002';
const caller={actorId,sessionHash:'a'.repeat(64)};
const approvalId='approved';
const command:LeaseAppendCommand={requestId,expectedRevision:0,row:{
  organizationId:'00000000-0000-4000-8000-000000000003',authorityEpoch:'e1',
  vehicleId:'00000000-0000-4000-8000-000000000004',vehicleEpoch:'v1',
  contractId:'contract',kind:'rental',revision:1,state:'confirmed',startOn:'2026-01-01',
  endOn:'2027-01-01',assetOwnerPartyId:'lessor',fleetPartyId:'fleet',documentRevisionId:'doc',
  maintenance:'fleet',repair:'shared'}};
type Row={intent_id:string;actor_id:string;request_id:string;session_binding:string;approval_id:string;
  expected_revision:number;row_digest:string;live:boolean};
function fixture(){
  const state={row:null as Row|null,live:true,approved:true,canResolve:true,
    command,lockedAllowed:true,insertions:0};
  const calls:string[]=[];
  const q:Queryable={
    async query<T>(sql:string,p:unknown[]=[]):Promise<T[]>{
      if(sql.startsWith('set '))return [];
      if(sql.startsWith('select ')&&sql.includes('from fleet_lease_contract_intents')){
        calls.push('read');return (state.row&&state.row.actor_id===p[0]&&state.row.request_id===p[1]?[{...state.row}]:[]) as unknown as T[];
      }
      if(sql.startsWith('insert into fleet_lease_contract_intents')){
        assert.match(sql,/clock_timestamp/);assert.match(sql,/15 minutes/);
        if(state.row)return [];
        state.insertions++;
        state.row={intent_id:String(p[0]),actor_id:String(p[1]),request_id:String(p[2]),session_binding:String(p[3]),
          approval_id:String(p[4]),expected_revision:Number(p[5]),row_digest:String(p[6]),live:true};
        return [{...state.row}] as unknown as T[];
      }
      throw Error('unexpected query');
    },
    async one<T>(sql:string):Promise<T|null>{assert.match(sql,/expires_at>clock_timestamp/);return {allowed:state.live} as T;}
  };
  const db:Db={driver:'pg',query:q.query,one:q.one,
    async tx<T>(fn:(q:Queryable)=>Promise<T>){const before=state.row;try{return await fn(q);}catch(e){state.row=before;throw e;}},
    async exec(){throw Error('unexpected exec');},async close(){}};
  const policy:LeaseIntentPolicy={
    async approveIssue(_q,_c,id){calls.push('approve');return state.approved?{approvalId:id,command:state.command}:null;},
    async resolveApproval(_q,_c,id,_r,locked){calls.push(locked?'locked':'resolve');
      return state.canResolve&&(!locked||state.lockedAllowed)?{approvalId:id,command:state.command}:null;}
  };
  const resolver=createFleetLeaseIntentResolver(db,policy);
  const issue=()=>issueFleetLeaseIntent(db,caller,requestId,approvalId,policy);
  return {state,db,q,policy,resolver,issue,calls};
}
test('independent approved issue stores only binding and exact request replays same intent',async()=>{
  const f=fixture();const first=await f.issue();assert.ok(first);
  assert.deepEqual(await f.issue(),first);assert.equal(f.state.insertions,1);
  assert.notEqual(f.state.row?.session_binding,caller.sessionHash);
  assert.equal(f.state.row?.row_digest.length,64);
  assert.deepEqual(await f.resolver.resolve(caller,first),command);
});
test('inactive account or unapproved issue cannot create intent',async()=>{
  for(const change of [{live:false},{approved:false}]){
    const f=fixture();Object.assign(f.state,change);
    assert.equal(await f.issue(),null);assert.equal(f.state.insertions,0);
  }
});
test('expired binding cannot be renewed or silently rebound',async()=>{
  const f=fixture();const intent=await f.issue();assert.ok(intent);
  f.state.row!.live=false;
  assert.equal(await f.issue(),null);assert.equal(await f.resolver.resolve(caller,intent),null);
  assert.equal(f.state.insertions,1);
});
test('session, actor, intent and expected revision binding required',async()=>{
  const f=fixture();const intent=await f.issue();assert.ok(intent);
  assert.equal(await f.resolver.resolve({...caller,sessionHash:'b'.repeat(64)},intent),null);
  assert.equal(await f.resolver.resolve({...caller,actorId:requestId},intent),null);
  assert.equal(await f.resolver.resolve(caller,{...intent,intentId:requestId}),null);
  assert.equal(await f.resolver.resolve(caller,{...intent,expectedRevision:1}),null);
});
test('changed canonical payload or approval cannot rebind the same request',async()=>{
  const f=fixture();const intent=await f.issue();assert.ok(intent);
  assert.equal(await issueFleetLeaseIntent(f.db,caller,requestId,'other',f.policy),null);
  f.state.command={...command,row:{...command.row,repair:'fleet'}};
  assert.equal(await f.issue(),null);assert.equal(await f.resolver.resolve(caller,intent),null);
  assert.equal(f.state.insertions,1);
});
test('revoked approval or independent locked gate rejects current request',async()=>{
  const f=fixture();const intent=await f.issue();assert.ok(intent);
  assert.equal(await f.resolver.stillAllowed(caller,intent,command),true);
  assert.equal(await f.resolver.stillAllowedLocked(f.q,caller,intent,command),true);
  f.state.lockedAllowed=false;
  assert.equal(await f.resolver.stillAllowedLocked(f.q,caller,intent,command),false);
  f.state.canResolve=false;
  assert.equal(await f.resolver.stillAllowed(caller,intent,command),false);
});
test('failed final approval rolls back newly issued binding in mock transaction',async()=>{
  const f=fixture();f.state.lockedAllowed=false;
  assert.equal(await f.issue(),null);assert.equal(f.state.row,null);
});
test('exact command check rejects payload substitution and non-PG mode',async()=>{
  const f=fixture();const intent=await f.issue();assert.ok(intent);
  assert.equal(await f.resolver.stillAllowed(caller,intent,{...command,row:{...command.row,endOn:null}}),false);
  const mini={...f.db,driver:'mini' as const};
  assert.equal(await issueFleetLeaseIntent(mini,caller,requestId,approvalId,f.policy),null);
  assert.equal(await createFleetLeaseIntentResolver(mini,f.policy).resolve(caller,intent),null);
});
