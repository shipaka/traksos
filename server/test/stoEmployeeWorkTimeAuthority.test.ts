import test from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import { StoEmployeeWorkTimeAuthority } from '../src/services/stoEmployeeWorkTimeAuthority.ts';
import type { StoTimeAuthority } from '../src/services/stoEmployeeWorkTimeStore.ts';
type Input=Parameters<StoTimeAuthority['authorize']>[1];
const owner='owner', employee='employee';
const base={stationId:'station',employeeId:employee,bookingId:'booking',requestId:'request',expectedRevision:0};
function input(correct=false):Input {
  return {actor:{sessionId:'a'.repeat(64),user:{id:correct?owner:employee,phone:'',name:null,
    status:'active',roles:[correct?'service':'client'],owner_id:null}},
    command:correct?{...base,action:'correct',reason:'audit',intervals:[{startMs:150,endMs:200}]}:
      {...base,action:'start'},bookingStatus:'in_work',mode:'append',recordedAtMs:300};
}
function fixture(){
  const initial={owner_id:owner,accepted_at_ms:'100',from_ms:'100',to_ms:'1000',revoked_at_ms:null as string|null};
  const f={live:{owner_id:owner,owner_roles:['service'],actor_roles:['service']} as null|{owner_id:string;owner_roles:string[];actor_roles:string[]},
    membership:{...initial} as typeof initial|null,assignment:{...initial} as typeof initial|null,
    clock:true,queries:[] as {sql:string;p:unknown[]}[]};
  const q={async one(sql:string,p:unknown[]=[]){
    f.queries.push({sql,p});
    if(sql.includes('from service_centers'))return f.live;
    if(sql.includes('membership_grants'))return f.membership;
    if(sql.includes('booking_grants'))return f.assignment;
    if(sql.includes('as ok'))return {ok:f.clock};
    throw new Error('unexpected query');
  }} as unknown as Queryable;
  const authority=new StoEmployeeWorkTimeAuthority();
  return {...f, state:f,check:(i:Input)=>authority.authorize(q,i)};
}
test('employee with exact accepted current assignment and session can act',async()=>{
  const f=fixture();assert.equal(await f.check(input()),true);
  assert.deepEqual(f.queries[0].p,['station','booking',employee,employee,'a'.repeat(64)]);
  assert.deepEqual(f.queries[2].p,['station',employee,'booking']);
});
test('session not hash or unrelated actor denied before database read',async()=>{
  const f=fixture(), i=input();i.actor.sessionId='not-a-hash';
  assert.equal(await f.check(i),false);
  const j=input();j.actor.user.id='other';
  assert.equal(await f.check(j),false);assert.equal(f.queries.length,0);
});
test('missing live session/center, membership or assignment deny',async()=>{
  for(const key of ['live','membership','assignment'] as const){
    const f=fixture();f.state[key]=null;
    assert.equal(await f.check(input()),false);
  }
});
test('expired, revoked, not yet accepted or stale owner grants deny even replay',async()=>{
  for(const change of [{to_ms:'300'},{revoked_at_ms:'299'},{accepted_at_ms:'301'},{owner_id:'old-owner'}]){
    const f=fixture();Object.assign(f.state.assignment!,change);
    const i=input();i.mode='replay';assert.equal(await f.check(i),false);
  }
});
test('correction restricted to current owner with live service role',async()=>{
  const f=fixture();assert.equal(await f.check(input(true)),true);
  f.state.live!.actor_roles=['client'];assert.equal(await f.check(input(true)),false);
  f.state.live!.actor_roles=['service'];f.state.live!.owner_id='different';
  assert.equal(await f.check(input(true)),false);
  const self=input(true);self.actor.user.id=employee;assert.equal(await f.check(self),false);
});
test('correction cannot claim time outside accepted overlapping windows',async()=>{
  const f=fixture();f.state.assignment!.accepted_at_ms='160';
  assert.equal(await f.check(input(true)),false);
  const i=input(true);
  if(i.command.action!=='correct')throw Error('fixture');
  i.command.intervals=[{startMs:160,endMs:200}];
  assert.equal(await f.check(i),true);
  i.command.intervals=[{startMs:160,endMs:301}];
  assert.equal(await f.check(i),false);
});
test('late expiry during lock wait denies append and replay',async()=>{
  const f=fixture();f.state.clock=false;
  assert.equal(await f.check(input()),false);
  const i=input();i.mode='replay';assert.equal(await f.check(i),false);
});
