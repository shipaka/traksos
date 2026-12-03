import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {composeFleetDefectDeadlineRoutes} from '../src/http/fleetDefectDeadlineComposition.ts';
import type {DefectDeadlineGrantProvider} from '../src/services/fleetDefectDeadlineAuthority.ts';
import type {DefectDeadlineSource} from '../src/services/fleetDefectDeadlineReport.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const organizationId=id(1),path='/api/fleet/organizations/'+organizationId+'/defect-deadlines';
const now=Date.parse('2026-12-03T08:00:00Z');
const headers={authorization:'Bearer '+'A'.repeat(43)};
function fixture(revoke=false,sessionRevoked=false){
  let tx=0;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const n=++tx;return fn({async query(){return [];},async one(sql:string){
      if(sql.includes('from sessions'))return sessionRevoked&&n===2?null:{expiry:'2027-01-01 00:00:00+00'};
      return {actorId:actor.id,organizationId,audience:'owner',membershipId:id(3),ownerMembershipId:id(3),ownerId:actor.id,vehicles:[]};
    }} as Queryable).then(v=>{assert.ok(n<=2);return v;});
  }} as Db;
  const grants:DefectDeadlineGrantProvider={async read(_q,_a,c){
    return revoke&&tx===2?null:{...c,sessionEpoch:'session-1',grantEpoch:'grant-1',vehicles:[]};
  }};
  const source:DefectDeadlineSource={async read(_q,_a,r,t){
    return {authorizedAudience:r.audience,snapshot:{organizationId:r.organizationId,audience:r.audience,asOfMs:t,
      vehicles:{complete:true,items:[]},defects:{complete:true,items:[]}}};
  }};
  return {db,options:{enabled:true,staffPilotEnabled:true,source,grants,clock:()=>now},calls:()=>tx};
}
test('default off, staff pilot off, absent sources and mini DB do not mount',()=>{
  const f=fixture();
  for(const options of [{},{...f.options,enabled:false},{...f.options,staffPilotEnabled:false},
    {...f.options,source:undefined},{...f.options,grants:undefined}]){
    const r=new Router();assert.equal(composeFleetDefectDeadlineRoutes(r,f.db,options),false);assert.equal(r.match('GET',path),null);
  }
  const r=new Router();assert.equal(composeFleetDefectDeadlineRoutes(r,{...f.db,driver:'mini'},f.options),false);
  assert.equal(f.calls(),0);
});
test('explicit composition uses existing authenticated route and both snapshots',async()=>{
  const f=fixture(),r=new Router();
  assert.equal(composeFleetDefectDeadlineRoutes(r,f.db,f.options),true);
  const m=r.match('GET',path)!;assert.equal(m.route.auth,true);
  const result=await m.route.handler({user:actor,headers,params:m.params,query:new URLSearchParams('audience=owner&from=2026-12-03&to=2026-12-10')});
  assert.equal(result.coverage,'complete');assert.equal(result.summary.observedOpen,0);assert.equal(f.calls(),2);
});
test('final live grant denial prevents composed report disclosure',async()=>{
  const f=fixture(true),r=new Router();composeFleetDefectDeadlineRoutes(r,f.db,f.options);
  const m=r.match('GET',path)!;
  await assert.rejects(async()=>m.route.handler({user:actor,headers,params:m.params,query:new URLSearchParams('audience=owner&from=2026-12-03&to=2026-12-10')}),
    (e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===403);
});

test('missing bearer fails before database access; revoked session denies final report',async()=>{
  for(const missing of [true,false]){
    const f=fixture(false,!missing),r=new Router();
    composeFleetDefectDeadlineRoutes(r,f.db,f.options);const m=r.match('GET',path)!;
    await assert.rejects(async()=>m.route.handler({user:actor,headers:missing?{}:headers,params:m.params,
      query:new URLSearchParams('audience=owner&from=2026-12-03&to=2026-12-10')}),
      (e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===401);
    assert.equal(f.calls(),missing?0:2);
  }
});
