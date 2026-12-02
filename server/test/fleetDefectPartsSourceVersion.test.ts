import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {FleetDefectPartsSourceVersion} from '../src/services/fleetDefectPartsSourceVersion.ts';

function fixture(){
  const s={actorId:randomUUID(),ownerId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    membershipId:randomUUID(),vehicleScopeId:randomUUID(),sheetId:randomUUID(),revision:2,canPlan:true as const};
  const args=[s.organizationId,s.ownerId,s.vehicleId,s.sheetId,2],hash='a'.repeat(64);
  const snapshot={sheetId:s.sheetId,ownerId:s.ownerId,vehicleId:s.vehicleId,revision:2,
    status:'confirmed',confirmation:{by:s.actorId,at:'2026-12-01T10:00:00Z',note:'Осмотр'},observation:{outcome:'defects_recorded'}};
  const events=[{id:randomUUID(),sequence:'9007199254740993'}];
  const state={checks:0,reads:0,allowed:true,version:'v1',review:true,stale:false,change:false,scopeMismatch:false};
  const q={
    async one(sql:string,p:unknown[]){
      assert.match(sql,/fleet_defect_sheet_revisions/);assert.deepEqual(p.slice(0,5),args);
      state.reads++;if(state.stale&&!p[5])return null;
      return {revision:2,snapshot_text:p[5]?null:JSON.stringify({...snapshot,ownerId:state.scopeMismatch?randomUUID():s.ownerId})};
    },
    async query(sql:string,p:unknown[]){
      assert.match(sql,/sequence::text/);assert.match(sql,/actor_id=\$6/);
      assert.deepEqual(p.slice(0,5),args);assert.ok(p[5]===null||p[5]===s.actorId);assert.equal(p[6],2001);
      return structuredClone(events);
    }
  } as unknown as Queryable;
  const policy=new FleetDefectPartsSourceVersion({
    async check(tx,scope,h){
      assert.equal(tx,q);assert.equal(scope,s);assert.equal(h,hash);state.checks++;
      if(state.change&&state.checks===2)events.push({id:randomUUID(),sequence:'9007199254740994'});
      return state.allowed?{version:state.version,canRequestReview:state.review}:null;
    },
    evidence(){throw new Error('not called');},async canonicalDemand(){return null;},
  });
  return {s,q,hash,state,events,snapshot,policy,read:()=>policy.check(q,s,hash,'read')};
}
test('L checks local source twice and binds exact bigint event version',async()=>{
  const f=fixture(),v=await f.read();assert.ok(v);assert.equal(f.state.reads,2);assert.equal(f.state.checks,2);
  assert.deepEqual(await f.read(),v);
  f.events.push({id:randomUUID(),sequence:'9007199254740994'});
  assert.notEqual((await f.read())?.version,v.version);
});
test('L denies without independent permission before reading any source',async()=>{
  const f=fixture();f.state.allowed=false;assert.equal(await f.read(),null);assert.equal(f.state.reads,0);
  f.state.allowed=true;f.state.review=false;assert.equal(await f.policy.check(f.q,f.s,f.hash,'append'),null);
});
test('L stale revision blocks planning, not independently authorized historical receipts',async()=>{
  const f=fixture();f.state.stale=true;assert.equal(await f.read(),null);
  assert.equal(await f.policy.check(f.q,f.s,f.hash,'append'),null);
  assert.ok(await f.policy.check(f.q,f.s,f.hash,'receipt'));
});
test('L accepts the canonical confirmed no-defects outcome',async()=>{
  const f=fixture();f.snapshot.observation.outcome='no_defects_observed';assert.ok(await f.read());
});
test('L source change within check is denied',async()=>{
  const f=fixture();f.state.change=true;assert.equal(await f.read(),null);
});
test('L rejects mismatched scope, unconfirmed revision and oversized metadata',async()=>{
  const f=fixture();f.state.scopeMismatch=true;assert.equal(await f.read(),null);
  const g=fixture();g.snapshot.status='draft';assert.equal(await g.read(),null);
  const h=fixture();for(let i=0;i<2000;i++)h.events.push({id:randomUUID(),sequence:String(9007199254740994n+BigInt(i))});
  assert.equal(await h.read(),null);
});
test('L rejects duplicate IDs, non-increasing sequence, and bigint overflow',async()=>{
  const f=fixture();f.events.push({...f.events[0],sequence:'9007199254740994'});assert.equal(await f.read(),null);
  const g=fixture();g.events.push({id:randomUUID(),sequence:'1'});assert.equal(await g.read(),null);
  const h=fixture();h.events.push({id:randomUUID(),sequence:'9223372036854775808'});assert.equal(await h.read(),null);
});
