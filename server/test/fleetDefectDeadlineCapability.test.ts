import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {FleetDefectDeadlineAuthority} from '../src/services/fleetDefectDeadlineAuthority.ts';
import {withDefectDeadlineSession} from '../src/services/fleetDefectDeadlineSession.ts';
import {registerFleetDefectDeadlineCapability} from '../src/http/fleetDefectDeadlineCapability.ts';
import {deadlineCapabilityPath,decodeDeadlineCapability} from '../../web/src/screens/fleetDefectDeadlineCapabilityView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:id(1),membershipId:id(3),audience:'owner' as const};
const path='/api/fleet/organizations/'+scope.organizationId+'/defect-deadline-capability';
const headers={authorization:'Bearer '+'A'.repeat(43)};
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
function fixture(change:'none'|'grant'|'session'|'membership'='none'){
  let tx=0;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const n=++tx;
    return fn({async query(){return [];},async one(sql:string){
      if(sql.includes('from sessions'))return change==='session'&&n===2?null:{expiry:'2027-01-01 00:00:00+00'};
      const membershipId=change==='membership'&&n===2?id(9):scope.membershipId;
      return {actorId:actor.id,organizationId:scope.organizationId,audience:scope.audience,
        membershipId,ownerMembershipId:membershipId,ownerId:actor.id,vehicles:[]};
    }} as Queryable);
  }} as Db;
  const authority=new FleetDefectDeadlineAuthority(withDefectDeadlineSession({async read(_q,_a,c){
    return {...c,sessionEpoch:'s',grantEpoch:change==='grant'&&tx===2?'g2':'g1',vehicles:[]};
  }}));
  const router=new Router();registerFleetDefectDeadlineCapability(router,db,authority);
  const m=router.match('GET',path)!;
  return {run:(query='audience=owner&membershipId='+scope.membershipId,head:Record<string,string>=headers)=>
    Promise.resolve().then(()=>m.route.handler({user:actor,params:m.params,headers:head,query:new URLSearchParams(query)})),
    calls:()=>tx,auth:m.route.auth};
}
test('exact authenticated capability, no proof or credentials, two fresh reads',async()=>{
  const f=fixture();assert.equal(f.auth,true);
  assert.deepEqual(await f.run(),{enabled:true,...scope});assert.equal(f.calls(),2);
});
test('grant, session or membership changed denies capability',async()=>{
  for(const mode of ['grant','session','membership'] as const){
    const f=fixture(mode);await assert.rejects(f.run(),status(mode==='session'?401:403));assert.equal(f.calls(),2);
  }
});
test('strict route query and bearer, denies before database access',async()=>{
  for(const query of ['audience=owner','audience=owner&audience=mechanic&membershipId='+scope.membershipId,
    'audience=owner&membershipId='+scope.membershipId+'&extra=1']){
    const f=fixture();await assert.rejects(f.run(query),status(400));assert.equal(f.calls(),0);
  }
  const f=fixture();await assert.rejects(f.run(undefined,{}),status(401));assert.equal(f.calls(),0);
});
test('strict client capability scope and projection',()=>{
  assert.equal(deadlineCapabilityPath(scope),path+'?audience=owner&membershipId='+scope.membershipId);
  assert.equal(decodeDeadlineCapability({enabled:true,...scope},scope),true);
  for(const raw of [null,{enabled:false,...scope},{enabled:true,...scope,membershipId:id(9)},
    {enabled:true,...scope,scopeStamp:'secret'},{enabled:true,...scope,audience:'mechanic'}])
    assert.equal(decodeDeadlineCapability(raw,scope),false);
  assert.throws(()=>deadlineCapabilityPath({...scope,organizationId:'../admin'}));
});
