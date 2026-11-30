import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildFleetTechnicalWorkspace,type WorkspaceInput} from '../src/domain/fleetTechnicalWorkspace.ts';
import {projectFleetDefect,type DefectEvent} from '../src/domain/fleetDefectLifecycle.ts';
import {FleetTechnicalWorkspaceReport} from '../src/services/fleetTechnicalWorkspaceReport.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),vehicleId=id(2);
const defect=(n:number,priority:'critical'|'routine',dueMs:number)=>{
  const events:DefectEvent[]=[
    {kind:'reported',id:id(10+n),actorId:id(3),atMs:1,description:'Дефект'},
    {kind:'triaged',id:id(20+n),actorId:id(3),atMs:2,priority,reason:'Проверено'},
    {kind:'assigned',id:id(30+n),actorId:id(3),atMs:3,responsibleId:id(3),dueMs}];
  return projectFleetDefect({ownerId:organizationId,vehicleId,defectId:id(n)},events,100);
};
const base:WorkspaceInput={organizationId,audience:'mechanic',asOfMs:100,
  vehicles:{complete:true,items:[{vehicleId,label:'Тягач'}]},
  defects:{complete:true,items:[defect(4,'routine',90),defect(5,'critical',120)]},
  purchases:null,demand:null,readiness:null};
test('mechanic sees assigned vehicle technical queue, critical first, affected vehicle counted once',()=>{
  const r=buildFleetTechnicalWorkspace(base);
  assert.equal(r.defects?.observedUnresolved,2);assert.equal(r.defects?.observedAffectedVehicles,1);
  assert.equal(r.defects?.observedOverdue,1);assert.equal(r.defects?.queue[0].priority,'critical');
  assert.equal(r.purchases,null);assert.equal(r.stock,null);assert.equal(r.roadworthinessAssessed,false);
});
test('unavailable and incomplete sections remain distinct from observed zero',()=>{
  assert.equal(buildFleetTechnicalWorkspace({...base,defects:null}).defects,null);
  assert.equal(buildFleetTechnicalWorkspace({...base,defects:{complete:false,items:[]}}).defects?.complete,false);
  assert.equal(buildFleetTechnicalWorkspace({...base,vehicles:{complete:false,items:base.vehicles!.items}}).defects?.complete,false);
});
test('foreign defects and owner sections in mechanic scope fail closed',()=>{
  assert.throws(()=>buildFleetTechnicalWorkspace({...base,defects:{complete:true,items:[{...defect(4,'routine',90),vehicleId:id(99)}]}}),/invalid_technical/);
  assert.throws(()=>buildFleetTechnicalWorkspace({...base,purchases:{complete:true,items:[]}}),/invalid_technical/);
});
test('owner readiness uses historical membership and unknown time, not open defect count',()=>{
  const r=buildFleetTechnicalWorkspace({...base,audience:'owner',readiness:{period:{fromMs:0,toMs:100},
    members:[{vehicleId:id(98),fromMs:0,toMs:100}],evidence:[{vehicleId:id(98),fromMs:0,toMs:25,state:'ready',confirmed:true}]}});
  assert.equal(r.readiness?.unknownMs,75);assert.equal(r.readiness?.coveragePct,25);assert.equal(r.readiness?.readinessPct,100);
  assert.equal(r.roadworthinessAssessed,false);
});
test('workspace source must confirm requested audience; no ACL adapter denies access',async()=>{
  const actor:AuthUser={id:id(3),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const q={async query(){return [];}} as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const req={organizationId,audience:'mechanic',period:null};
  const source={async read(){return {authorizedAudience:'mechanic' as const,snapshot:base};}};
  const r=await new FleetTechnicalWorkspaceReport(db,source,()=>100).read(actor,req);
  assert.equal(r.defects?.observedCritical,1);
  const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
  await assert.rejects(new FleetTechnicalWorkspaceReport(db,source,()=>100).read(actor,{...req,audience:'owner'}),code('forbidden'));
  await assert.rejects(new FleetTechnicalWorkspaceReport(db).read(actor,req),code('forbidden'));
});
