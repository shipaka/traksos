import test from 'node:test';
import assert from 'node:assert/strict';
import {projectComponentReplacementHistory} from '../src/domain/fleetComponentReplacementHistory.ts';
import type {ComponentEvent,ComponentEvidence} from '../src/domain/fleetComponentLifecycle.ts';
import {FleetComponentReplacementReport} from '../src/services/fleetComponentReplacementReport.ts';
import {registerFleetComponentReplacementRoutes} from '../src/http/fleetComponentReplacementRoutes.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
const scope={organizationId:'00000000-0000-4000-8000-000000000001',vehicleId:'00000000-0000-4000-8000-000000000002'};
const base=(id:string,t:number,sourceType:ComponentEvidence['sourceType']='internal_repair',sourceRef='work')=>({
  id,actorId:'staff',atMs:t,recordedAtMs:t+1,odometerKm:t*10,evidence:{sourceType,sourceRef},reason:'recorded'
});
const register=(c:string,t:number):ComponentEvent=>({...base('reg-'+c,t),kind:'registered',component:{
  componentId:c,kind:'aggregate',label:'Агрегат',manufacturer:'maker',article:'A-'+c,serial:'S-'+c}});
const install=(c:string,t:number,p='P1',sourceType:ComponentEvidence['sourceType']='internal_repair',sourceRef='work'):ComponentEvent=>
  ({...base('in-'+c+'-'+t,t,sourceType,sourceRef),kind:'installed',componentId:c,position:p});
const remove=(c:string,t:number):ComponentEvent=>({...base('out-'+c+'-'+t,t),kind:'removed',componentId:c});
const read=(events:ComponentEvent[],fromMs=0,toMs=50)=>projectComponentReplacementHistory(scope,events,{fromMs,toMs},100);
test('registered identities alone produce no physical replacement history',()=>{
  const r=read([register('a',1)]);
  assert.deepEqual(r.counts,{installed:0,removed:0,repositioned:0,paired:0});
  assert.equal(r.purchaseCoverage,'not_assessed');
});
test('same repair and position pairs distinct physical components and retains exact evidence',()=>{
  const r=read([register('a',1),register('b',2),install('a',3),remove('a',4),install('b',5,'p1')],5,6);
  assert.equal(r.changes.length,1);assert.equal(r.pairs.length,1);
  assert.equal(r.pairs[0].removed.component.serial,'S-a');
  assert.equal(r.pairs[0].installed.component.article,'A-b');
  assert.equal(r.pairs[0].installed.odometerKm,50);
  assert.equal(r.pairs[0].relation,'same_recorded_repair_position');
  assert.equal(r.pairs[0].removed.evidence.sourceRef,'work');
  assert.equal(Object.hasOwn(r.changes[0],'actorId'),false);
});
test('unrelated repair, inspection, and reinstall of same component are not replacements',()=>{
  const events=[register('a',1),register('b',2),install('a',3),remove('a',4)];
  assert.equal(read([...events,install('b',5,'P1','external_repair','other')]).pairs.length,0);
  assert.equal(read([...events,install('b',5,'P1','inspection')]).pairs.length,0);
  assert.equal(read([...events,install('a',5)]).pairs.length,0);
});
test('atomic reposition does not count as a new physical installation or replacement',()=>{
  const move:ComponentEvent={...base('move',6),kind:'repositioned',moves:[{componentId:'b',position:'P1'}]};
  const r=read([register('a',1),register('b',2),install('a',3),install('b',4,'P2'),remove('a',5),move]);
  assert.equal(r.counts.repositioned,1);assert.equal(r.pairs.length,0);
  assert.equal(r.changes.at(-1)?.fromPosition,'P2');
  assert.equal(r.changes.at(-1)?.toPosition,'P1');
});
test('invalid underlying stream and period fail closed',()=>{
  assert.throws(()=>read([install('a',3)]),/component_not_registered/);
  assert.throws(()=>read([],10,10),/invalid_component_history_period/);
});
test('unconfigured service and driver cannot read or mount a route',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000003',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const db={} as Db;
  const input={...scope,fromMs:0,toMs:50};
  await assert.rejects(new FleetComponentReplacementReport(db).read(actor,input),{status:403});
  const acl={read:async()=>{},verifyHistory:async()=>true};
  await assert.rejects(new FleetComponentReplacementReport(db,acl).read({...actor,roles:['driver']},input),{status:403});
  const router=new Router();registerFleetComponentReplacementRoutes(router);
  assert.equal(router.match('GET','/api/fleet/organizations/'+scope.organizationId+'/vehicles/'+scope.vehicleId+'/component-replacements'),null);
});
