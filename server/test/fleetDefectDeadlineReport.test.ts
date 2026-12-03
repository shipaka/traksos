import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {FleetDefectDeadlineReport,type DefectDeadlineSource,type DefectDeadlineAuthority} from '../src/services/fleetDefectDeadlineReport.ts';
import {registerFleetDefectDeadlineRoutes} from '../src/http/fleetDefectDeadlineRoutes.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const req={organizationId:id(1),audience:'mechanic' as const,from:'2026-12-02',to:'2026-12-03'};
const now=Date.parse('2026-12-02T10:00:00Z');
function fixture(mode='ok'){
  const calls:string[]=[];let reads=0,tx=0;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    const n=++tx;return fn({async query(sql:string){calls.push('sql:'+n+':'+sql);return [];},async one(){return null;}});}} as Db;
  const authority:DefectDeadlineAuthority={async read(_q,a,s){
    reads++;calls.push('authority:'+reads);
    return mode==='revoke'&&reads===2?null:{actorId:a.id,...s,scopeStamp:mode==='change'&&reads===2?'epoch-2':'epoch-1'};
  }};
  const source:DefectDeadlineSource={async read(_q,_a,s,t){
    calls.push('source');assert.equal(s.period,null);
    return {authorizedAudience:s.audience,snapshot:{organizationId:mode==='foreign'?id(99):s.organizationId,
      audience:s.audience,asOfMs:mode==='stale'?t-1:t,vehicles:{complete:true,items:[{vehicleId:id(3),label:'Тягач'}]},
      defects:mode==='unavailable'?null:{complete:true,items:Array.from({length:35},(_,i)=>({
        ownerId:s.organizationId,vehicleId:id(3),defectId:id(i+10),description:'Дефект',
        priority:'urgent' as const,status:'open' as const,dueMs:now-1,responsibleId:id(5),
        reportedAtMs:now-1000,lastEventAtMs:now-1000,overdue:true,roadworthiness:'not_assessed' as const}))}}};
  }};
  return {db,source,authority,calls,service:new FleetDefectDeadlineReport(db,source,authority,()=>now)};
}
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
test('full registry not truncated workspace queue; fresh final transaction',async()=>{
  const f=fixture(),r=await f.service.read(actor,req);
  assert.equal(r.summary?.observedOpen,35);assert.equal(r.summary?.inRange.items.length,35);
  assert.equal(r.summary?.observedOverdue,35);assert.equal('responsibleId' in r.summary!.inRange.items[0]!,false);
  assert.deepEqual(f.calls,['sql:1:set transaction isolation level repeatable read read only','authority:1','source',
    'sql:2:set transaction isolation level repeatable read read only','authority:2']);
});
test('revocation and changed grant generation deny disclosure',async()=>{
  for(const mode of ['change','revoke'])await assert.rejects(fixture(mode).service.read(actor,req),status(403));
});
test('foreign scope or stale snapshot cannot be returned',async()=>{
  await assert.rejects(fixture('foreign').service.read(actor,req),status(403));
  await assert.rejects(fixture('stale').service.read(actor,req),status(409));
});
test('unavailable source is not an empty or complete registry',async()=>{
  const r=await fixture('unavailable').service.read(actor,req);
  assert.equal(r.coverage,'unavailable');assert.equal(r.summary,null);
});
test('missing authority, disabled account or non-PG deny before source',async()=>{
  const f=fixture();
  await assert.rejects(new FleetDefectDeadlineReport(f.db,f.source).read(actor,req),status(403));
  await assert.rejects(f.service.read({...actor,status:'blocked'},req),status(403));
  await assert.rejects(new FleetDefectDeadlineReport({...f.db,driver:'mini'},f.source,f.authority).read(actor,req),status(403));
  assert.deepEqual(f.calls,[]);
});
test('invalid range and extra fields fail before database access',async()=>{
  const f=fixture();
  for(const input of [{...req,from:'2026-02-30'},{...req,to:'2027-03-01'},{...req,ownerId:id(5)}])
    await assert.rejects(f.service.read(actor,input),status(400));
  assert.deepEqual(f.calls,[]);
});
test('authenticated GET only; ambiguous query denied before source',async()=>{
  const f=fixture(),router=new Router();registerFleetDefectDeadlineRoutes(router,f.service);
  const path='/api/fleet/organizations/'+req.organizationId+'/defect-deadlines';
  const m=router.match('GET',path)!;assert.equal(m.route.auth,true);assert.equal(router.match('POST',path),null);
  for(const query of ['audience=mechanic&audience=owner&from=2026-12-02&to=2026-12-03',
    'audience=mechanic&from=2026-12-02&to=2026-12-03&vehicleId=other','audience=mechanic&from=2026-12-02']){
    await assert.rejects(async()=>m.route.handler({user:actor,params:m.params,query:new URLSearchParams(query)}),status(400));
  }
  assert.deepEqual(f.calls,[]);
  const report=await m.route.handler({user:actor,params:m.params,query:new URLSearchParams('audience=mechanic&from=2026-12-02&to=2026-12-03')});
  assert.equal(report.summary.observedOpen,35);
});
