import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {FleetDefectPartsSessionAuthority} from '../src/services/fleetDefectPartsSessionAuthority.ts';

function fixture(){
  const s={actorId:randomUUID(),ownerId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    membershipId:randomUUID(),vehicleScopeId:randomUUID(),sheetId:randomUUID(),revision:2,canPlan:true as const};
  const bearer='a'.repeat(43),hash=createHash('sha256').update(bearer).digest('hex');
  const state={reads:0,checks:0,active:true,revoke:false,other:false,version:'v1',review:true,
    expiry:'2026-12-03 00:00:00+00',extend:false,malformed:false};
  const q={async one(sql:string,args:unknown[]){
    assert.match(sql,/sessions s join users/);assert.match(sql,/clock_timestamp\(\)/);
    assert.deepEqual(args,[hash,s.actorId]);state.reads++;
    if(!state.active)return null;
    return {actor_id:state.other?randomUUID():s.actorId,expiry:state.expiry};
  }} as unknown as Queryable;
  const authority=new FleetDefectPartsSessionAuthority({
    async check(tx,scope,sessionHash,op){
      assert.equal(tx,q);assert.equal(scope,s);assert.equal(sessionHash,hash);
      assert.ok(['read','append','receipt'].includes(op));state.checks++;
      if(state.revoke)state.active=false;
      if(state.extend)state.expiry='2026-12-04 00:00:00+00';
      return state.malformed?{version:'',canRequestReview:true}:{version:state.version,canRequestReview:state.review};
    },
    evidence(){throw new Error('not called');},async canonicalDemand(){return null;},
  });
  return {s,bearer,q,state,authority,read:()=>authority.check(q,s,bearer,'read')};
}
test('K uses existing session hash before and after independent policy',async()=>{
  const f=fixture(),v=await f.read();assert.ok(v);assert.equal(f.state.reads,2);assert.equal(f.state.checks,1);
  assert.match(v.version,/^[a-f0-9]{64}$/);assert.equal(v.canRequestReview,true);
  assert.deepEqual(await f.read(),v);
});
test('K rejects unavailable, other actor and malformed bearer before policy',async()=>{
  const f=fixture();f.state.active=false;assert.equal(await f.read(),null);
  f.state.active=true;f.state.other=true;assert.equal(await f.read(),null);
  assert.equal(await f.authority.check(f.q,f.s,'bad','read'),null);assert.equal(f.state.checks,0);
});
test('K rejects revocation or changed expiry during policy',async()=>{
  const f=fixture();f.state.revoke=true;assert.equal(await f.read(),null);
  const g=fixture();g.state.extend=true;assert.equal(await g.read(),null);
});
test('K independent permission is mandatory and append is separate',async()=>{
  const f=fixture();f.state.malformed=true;assert.equal(await f.read(),null);
  f.state.malformed=false;f.state.review=false;assert.equal((await f.read())?.canRequestReview,false);
  assert.equal(await f.authority.check(f.q,f.s,f.bearer,'append'),null);
});
test('K version and operation changes invalidate J fence inputs',async()=>{
  const f=fixture(),a=await f.read(),b=await f.authority.check(f.q,f.s,f.bearer,'receipt');
  assert.notEqual(a?.version,b?.version);f.state.version='v2';assert.notEqual((await f.read())?.version,a?.version);
});
