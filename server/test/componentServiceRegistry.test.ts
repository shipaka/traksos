import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeServiceRegistry} from '../src/services/componentServiceRegistry.ts';
import type {ComponentEvent} from '../src/domain/fleetComponentLifecycle.ts';
import {Router} from '../src/http/router.ts';
import {registerFleetTechnicalModuleRoutes} from '../src/http/fleetTechnicalModuleRoutes.ts';
import type {Db} from '../src/db/index.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),vehicleId:id(2)},component=id(3),mount=id(4),owner=id(5),revision=id(6);
const base=(eid:string,atMs:number)=>({id:eid,actorId:owner,atMs,recordedAtMs:atMs,odometerKm:100,
  reason:'confirmed',evidence:{sourceType:'inspection' as const,sourceRef:id(7)}});
const events:ComponentEvent[]=[{...base(id(8),10),kind:'registered',component:{componentId:component,kind:'aggregate',label:'Агрегат',manufacturer:null,article:null,serial:null}},
  {...base(mount,20),kind:'installed',componentId:component,position:'A'}];
const row={component_id:component,installation_event_id:mount,revision_id:revision,previous_revision_id:null,
  sequence:1,actor_id:owner,recorded_at_ms:25,command:{kind:'policy',revisionId:revision,expectedRevisionId:null,
    settings:{source:'owner_confirmed',intervalDays:10,intervalKm:1000,leadDays:2,leadKm:100},sourceRef:'policy-doc'},proof:null};
const cycle={...row,revision_id:id(9),previous_revision_id:revision,sequence:2,recorded_at_ms:50,
  command:{kind:'service',revisionId:id(9),expectedRevisionId:revision,repairKind:'internal_repair',repairId:id(10)},
  proof:{evidence:{kind:'internal_repair',repairId:id(10),confirmationRef:'verified',finishedAtMs:35,confirmedAtMs:40,verified:true},baselineMileage:null}};
test('persisted root and service proof project the same active revision',()=>{
  const r=decodeServiceRegistry(s,events,[row,cycle],100);
  assert.equal(r.policies[0].revisionId,revision);assert.equal(r.cycles[0].revisionId,id(9));
  assert.equal(r.cycles[0].baselineMileage,null);
});
test('reject false mount, branch, skipped sequence, changed proof and duplicate repair',()=>{
  assert.throws(()=>decodeServiceRegistry(s,events,[{...row,installation_event_id:id(8)}],100));
  assert.throws(()=>decodeServiceRegistry(s,events,[row,{...cycle,previous_revision_id:id(99)}],100));
  assert.throws(()=>decodeServiceRegistry(s,events,[row,{...cycle,sequence:3}],100));
  assert.throws(()=>decodeServiceRegistry(s,events,[row,{...cycle,proof:{...cycle.proof,evidence:{...cycle.proof.evidence,repairId:id(99)}}}],100));
  assert.throws(()=>decodeServiceRegistry(s,events,[row,cycle,{...cycle,revision_id:id(11),previous_revision_id:id(9),sequence:3,
    command:{...cycle.command,revisionId:id(11),expectedRevisionId:id(9)}}],100));
});
test('removed mounting remains history and never contributes to current service plan',()=>{
  const r=decodeServiceRegistry(s,[...events,{...base(id(12),70),kind:'removed',componentId:component}],[row,cycle],100);
  assert.equal(r.chains.size,1);assert.deepEqual(r.policies,[]);assert.deepEqual(r.cycles,[]);
});
test('composition defaults closed without schema and canonical registry',()=>{
  const router=new Router(),db={driver:'pg'} as Db;
  assert.equal(registerFleetTechnicalModuleRoutes(router,db,{enabled:true,schemaVerified:false}),false);
  assert.equal(router.match('GET','/api/fleet/organizations/'+id(1)+'/vehicles/'+id(2)+'/component-service-plan'),null);
});
