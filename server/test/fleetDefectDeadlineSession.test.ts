import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {sha256} from '../src/util.ts';
import {bindDefectDeadlineSession,readDefectDeadlineSession,withDefectDeadlineSession} from '../src/services/fleetDefectDeadlineSession.ts';
import type {DefectDeadlineGrantProvider} from '../src/services/fleetDefectDeadlineAuthority.ts';
const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const bearer='A'.repeat(43),bound=bindDefectDeadlineSession(actor,'Bearer '+bearer);
const expiry='2027-01-01 00:00:00+00';
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
function db(rows:unknown[]){
  return {async query(){return [];},async one(sql:string,params:unknown[]){
    assert.ok(sql.includes('expires_at>clock_timestamp()'));assert.ok(!/for share/i.test(sql));
    assert.deepEqual(params,[sha256(bearer),actor.id]);return rows.shift()??null;
  }} as Queryable;
}
test('exact canonical bearer only, no query token or caller supplied hash',()=>{
  assert.equal(bound.defectSessionHash,sha256(bearer));
  for(const raw of [null,undefined,['Bearer '+bearer],bearer,'bearer '+bearer,'Bearer '+bearer+' ','Bearer '+sha256(bearer)])
    assert.throws(()=>bindDefectDeadlineSession(actor,raw),status(401));
});
test('existing session must belong to actor and still be valid',async()=>{
  assert.match(await readDefectDeadlineSession(db([{expiry}]),bound),/^[a-f0-9]{64}$/);
  await assert.rejects(readDefectDeadlineSession(db([]),bound),status(401));
  await assert.rejects(readDefectDeadlineSession(db([{expiry:'invalid'}]),bound),status(401));
  await assert.rejects(readDefectDeadlineSession(db([]),actor),status(401));
});
type Cohort=Parameters<DefectDeadlineGrantProvider['read']>[2];
const cohort={actorId:actor.id,organizationId:actor.id,audience:'owner',membershipId:actor.id,ownerMembershipId:actor.id,ownerId:actor.id,vehicles:[]} as Cohort;
test('independent source receives no session hash; proof binds both generations',async()=>{
  const provider=(sessionEpoch:string)=>withDefectDeadlineSession({async read(_q,a,c){
    assert.equal('defectSessionHash' in a,false);return {...c,sessionEpoch,grantEpoch:'g'};
  }});
  const a=await provider('s1').read(db([{expiry},{expiry}]),bound,cohort) as {sessionEpoch:string};
  const b=await provider('s2').read(db([{expiry},{expiry}]),bound,cohort) as {sessionEpoch:string};
  assert.notEqual(a.sessionEpoch,b.sessionEpoch);assert.notEqual(a.sessionEpoch,bound.defectSessionHash);
});
test('no independent grant means deny; expired session after source means deny',async()=>{
  const none=withDefectDeadlineSession({async read(){return null;}});
  assert.equal(await none.read(db([{expiry}]),bound,cohort),null);
  const grant=withDefectDeadlineSession({async read(){return {sessionEpoch:'s1'};}});
  await assert.rejects(grant.read(db([{expiry},null]),bound,cohort),status(401));
});
