import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {FleetDefectPartsOrganizationPolicy} from '../src/services/fleetDefectPartsOrganizationPolicy.ts';

function fixture(){
  const s={actorId:randomUUID(),ownerId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    membershipId:randomUUID(),vehicleScopeId:randomUUID(),sheetId:randomUUID(),revision:2,canPlan:true as const};
  const hash='a'.repeat(64),grant={grant_id:randomUUID(),owner_membership_id:randomUUID(),actor_role:'client'};
  const state={reads:0,checks:0,active:true,duplicate:false,revoke:false,replace:false,allowed:true,review:true,version:'v1'};
  const q={async query(sql:string,params:unknown[]){
    assert.match(sql,/fleet_defect_read_grants/);assert.match(sql,/g.revoked_at is null/);
    assert.match(sql,/m.ended_at is null/);assert.match(sql,/vs.invalidated_at is null/);
    assert.match(sql,/a.delete_requested_at is null/);assert.match(sql,/v.owner_id=u.id/);
    assert.deepEqual(params,[s.organizationId,s.membershipId,s.vehicleScopeId,s.actorId,s.ownerId,s.vehicleId]);
    state.reads++;return !state.active?[]:state.duplicate?[{...grant},{...grant}]:[{...grant}];
  }} as unknown as Queryable;
  const policy=new FleetDefectPartsOrganizationPolicy({
    async check(tx,scope,h,op){
      assert.equal(tx,q);assert.equal(scope,s);assert.equal(h,hash);state.checks++;
      assert.ok(['read','append','receipt'].includes(op));
      if(state.revoke)state.active=false;if(state.replace)grant.grant_id=randomUUID();
      return state.allowed?{version:state.version,canRequestReview:state.review}:null;
    },
    evidence(){throw new Error('not called');},async canonicalDemand(){return null;},
  });
  return {s,hash,grant,state,q,policy,read:()=>policy.check(q,s,hash,'read')};
}
test('M exact current grant and independent policy bind the version',async()=>{
  const f=fixture(),v=await f.read();assert.ok(v);assert.equal(f.state.reads,2);assert.equal(f.state.checks,1);
  assert.deepEqual(await f.read(),v);
  f.grant.grant_id=randomUUID();assert.notEqual((await f.read())?.version,v.version);
});
test('M missing or ambiguous organization grant denies before policy',async()=>{
  const f=fixture();f.state.active=false;assert.equal(await f.read(),null);
  f.state.active=true;f.state.duplicate=true;assert.equal(await f.read(),null);assert.equal(f.state.checks,0);
});
test('M independent permission cannot be inferred from read grant',async()=>{
  const f=fixture();f.state.allowed=false;
  for(const op of ['read','append','receipt'] as const)assert.equal(await f.policy.check(f.q,f.s,f.hash,op),null);
});
test('M changes to grant during policy deny release',async()=>{
  const f=fixture();f.state.revoke=true;assert.equal(await f.read(),null);
  const g=fixture();g.state.replace=true;assert.equal(await g.read(),null);
});
test('M scope role owner membership and independent policy version change stamp',async()=>{
  const f=fixture(),a=await f.read();f.grant.actor_role='driver';const b=await f.read();assert.notEqual(a?.version,b?.version);
  f.grant.owner_membership_id=randomUUID();const c=await f.read();assert.notEqual(b?.version,c?.version);
  f.state.version='v2';assert.notEqual((await f.read())?.version,c?.version);
});
test('M review permission is separately required for append',async()=>{
  const f=fixture();f.state.review=false;assert.equal((await f.read())?.canRequestReview,false);
  assert.equal(await f.policy.check(f.q,f.s,f.hash,'append'),null);
});
test('M malformed session hash and same actor owner denied before database read',async()=>{
  const f=fixture();assert.equal(await f.policy.check(f.q,f.s,'bad','read'),null);
  assert.equal(await f.policy.check(f.q,{...f.s,ownerId:f.s.actorId},f.hash,'receipt'),null);assert.equal(f.state.reads,0);
});
