import test from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import type { StoTimeActor } from '../src/services/stoEmployeeWorkTimeStore.ts';
import { StoEmployeeTimeBookingReadAuthority } from '../src/services/stoEmployeeTimeBookingReadAuthority.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={stationId:id(1),employeeId:id(2),bookingId:id(3)};
const owner=id(4);
const actor=(userId=scope.employeeId,roles:string[]=[])=>
  ({user:{id:userId,status:'active',roles},sessionId:'a'.repeat(64)} as StoTimeActor);
const grant={owner_id:owner,accepted_at_ms:'100',from_ms:'90',to_ms:'500',revoked_at_ms:null};
type Row=Omit<typeof grant,'revoked_at_ms'>&{revoked_at_ms:string|null};
function fixture(options:{membership?:Partial<Row>;assignment?:Partial<Row>;role?:string[];clocks?:number[];session?:boolean;policy?:boolean}={}) {
  const calls:string[]=[];
  let i=0;
  const q={one:async(sql:string)=>{
    if(sql.includes('service_centers')){calls.push('live');return {owner_id:owner,owner_roles:['service'],actor_roles:options.role??['service']};}
    if(sql.includes('membership_grants')){calls.push('member');return {...grant,...options.membership};}
    if(sql.includes('booking_grants')){calls.push('assignment');return {...grant,accepted_at_ms:'120',to_ms:'400',...options.assignment};}
    calls.push('clock');return {at_ms:String(options.clocks?.[i++]??200),session_ok:options.session??true};
  }} as unknown as Queryable;
  const authority=new StoEmployeeTimeBookingReadAuthority({allow:async(_q,input)=>{
    calls.push('policy');assert.equal(input.ownerId,owner);assert.deepEqual(input.scope,scope);
    return options.policy??true;
  }});
  return {q,authority,calls};
}
test('exact accepted intersection and live database clock are required for employee read',async()=>{
  const f=fixture({clocks:[200,201]});
  assert.deepEqual(await f.authority.authorize(f.q,actor(),scope),
    {ownerId:owner,fromMs:120,toMs:400,observedAtMs:201});
  assert.deepEqual(f.calls,['live','member','assignment','clock','policy','clock']);
});
test('current station owner may read only with service role and explicit policy',async()=>{
  const f=fixture();
  assert.ok(await f.authority.authorize(f.q,actor(owner,['service']),scope));
  assert.equal(await f.authority.authorize(f.q,actor(owner,[]),scope),null);
  const stale=fixture({role:[]});
  assert.equal(await stale.authority.authorize(stale.q,actor(owner,['service']),scope),null);
  assert.equal(await f.authority.authorize(f.q,actor(id(9),['service']),scope),null);
});
test('revoked, foreign-owner, malformed or pre-membership assignments deny',async()=>{
  for(const options of [
    {membership:{revoked_at_ms:'150'}},
    {assignment:{owner_id:id(9)}},
    {assignment:{accepted_at_ms:'99'}},
    {assignment:{from_ms:'bad'}},
  ]) {
    const f=fixture(options);
    assert.equal(await f.authority.authorize(f.q,actor(),scope),null);
    assert.equal(f.calls.includes('policy'),false);
  }
});
test('expiry, invalid session and backward clock fail closed',async()=>{
  for(const options of [{clocks:[399,400]},{clocks:[119]},{clocks:[201,200]},{session:false}]){
    const f=fixture(options);
    assert.equal(await f.authority.authorize(f.q,actor(),scope),null);
  }
});
test('work authorization does not imply historical disclosure or revision entitlement',async()=>{
  const f=fixture({policy:false});
  assert.equal(await f.authority.authorize(f.q,actor(),scope),null);
  assert.equal(f.calls.includes('policy'),true);
  assert.throws(()=>new StoEmployeeTimeBookingReadAuthority(undefined as never));
});
