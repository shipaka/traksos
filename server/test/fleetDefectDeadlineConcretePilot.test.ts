import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {createDefectGrantNotifier} from '../src/services/fleetDefectDeadlineGrantNotify.ts';
import {composeConcreteDefectDeadlinePilot} from '../src/http/fleetDefectDeadlineConcretePilot.ts';
import {defectGrantPreviewStamp} from '../src/services/fleetDefectDeadlineGrantStore.ts';
import {settleDefectGrantNotification} from '../src/http/fleetDefectDeadlineGrantManagement.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const change={organizationId:id(1),grantId:id(2),ownerId:id(3)};
const row={id:change.grantId,organization_id:change.organizationId,owner_id:change.ownerId,actor_id:id(4)};
function fixture(value:unknown=row){
  const calls:unknown[]=[];
  const db={driver:'pg',async one(sql:string,params:unknown[]){
    assert.ok(sql.includes('from fleet_defect_read_grants'));assert.ok(!sql.includes('ended_at is null'));
    assert.deepEqual(params,[change.grantId,change.organizationId,change.ownerId]);return value;
  }} as Db;
  const notifier={live(ids:string[],event:Record<string,unknown>){calls.push({ids,event});}};
  return {db,notifier,calls};
}
test('exact historical recipient, only generic live invalidation; owner deduplicated',async()=>{
  for(const g of [row,{...row,actor_id:row.owner_id}]){
    const f=fixture(g);await createDefectGrantNotifier(f.db,f.notifier)(change);
    assert.deepEqual(f.calls,[{ids:[...new Set([row.owner_id,g.actor_id])],event:{type:'fleet_staff'}}]);
  }
});
test('foreign, missing or malformed historical grant never notifies',async()=>{
  for(const g of [null,{...row,owner_id:id(99)},{...row,id:id(99)},{...row,actor_id:'bad'}]){
    const f=fixture(g);await assert.rejects(createDefectGrantNotifier(f.db,f.notifier)(change));assert.deepEqual(f.calls,[]);
  }
});
test('postcommit notification failure cannot convert known successful mutation into failure',async()=>{
  assert.equal(await settleDefectGrantNotification(async()=>{},change),'requested');
  assert.equal(await settleDefectGrantNotification(async()=>{throw Error('private data');},change),'unconfirmed');
});
test('concrete composition stays off unless all independent gates are explicit',()=>{
  const f=fixture(),opts={enabled:true,nonproduction:true,sandbox:false,staffPilotEnabled:true,schemaReady:true,
    policyApproved:true,approval:{async approve(){return false;}},notifier:f.notifier};
  const base='/api/fleet/organizations/'+id(1),route=base+'/defect-deadlines',management=base+'/defect-read-grants/members/'+id(4);
  for(const o of [{},{...opts,enabled:false},{...opts,nonproduction:false},{...opts,sandbox:true},{...opts,sandbox:undefined},
    {...opts,staffPilotEnabled:false},{...opts,schemaReady:false},{...opts,policyApproved:false},{...opts,approval:undefined},{...opts,notifier:undefined}]){
    const r=new Router();assert.deepEqual(composeConcreteDefectDeadlinePilot(r,f.db,o),{deadlineRegistered:false,grantManagementRegistered:false});
    assert.equal(r.match('GET',route),null);assert.equal(r.match('POST',management),null);
  }
  const r=new Router();assert.deepEqual(composeConcreteDefectDeadlinePilot(r,f.db,opts),{deadlineRegistered:true,grantManagementRegistered:true});
  assert.equal(r.match('GET',route)?.route.auth,true);assert.equal(r.match('POST',management)?.route.auth,true);
});
test('latest historical generation prevents no-active-grant preview ABA',()=>{
  const c={organizationId:id(1),membershipId:id(2),actorId:id(3),ownerMembershipId:id(2),ownerId:id(3),
    audience:'owner' as const,vehicles:[{vehicleId:id(4),scopeId:null}]};
  assert.notEqual(defectGrantPreviewStamp(c,null,'0'),defectGrantPreviewStamp(c,null,'1'));
  assert.notEqual(defectGrantPreviewStamp(c,null,'1'),defectGrantPreviewStamp(c,null,'2'));
  assert.notEqual(defectGrantPreviewStamp(c,id(5),'2'),defectGrantPreviewStamp(c,null,'2'));
});
