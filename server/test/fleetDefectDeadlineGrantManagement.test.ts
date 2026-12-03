import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {registerFleetDefectDeadlineGrantManagement} from '../src/http/fleetDefectDeadlineGrantManagement.ts';
import {defectGrantPreviewStamp} from '../src/services/fleetDefectDeadlineGrantStore.ts';
import {decodeGrantPreview,grantIssueBody,grantManagementPath,grantRevokePath,validGrantIssueReceipt,validGrantRevokeReceipt,grantNotificationStatus} from '../../web/src/screens/fleetDefectDeadlineGrantManagementView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),membershipId:id(2),audience:'owner' as const};
const cohort={...scope,actorId:id(3),ownerId:id(3),ownerMembershipId:id(2),vehicles:[{vehicleId:id(4),scopeId:null}]};
const preview={...scope,grantId:id(5),state:'active' as const,vehicleCount:1,complete:true,vehicles:[{vehicleId:id(4),label:'Тягач'}],cohortStamp:'a'.repeat(64)};
test('preview digest changes with cohort, scope and grant revision',()=>{
  const a=defectGrantPreviewStamp(cohort,id(5));
  assert.notEqual(a,defectGrantPreviewStamp(cohort,null));
  assert.notEqual(a,defectGrantPreviewStamp({...cohort,vehicles:[{vehicleId:id(9),scopeId:null}]},id(5)));
  assert.notEqual(a,defectGrantPreviewStamp({...cohort,membershipId:id(9)},id(5)));
});
test('strict preview and exact receipt, issue body carries expected digest and generation',()=>{
  const p=decodeGrantPreview(preview,scope)!;assert.ok(p);
  assert.deepEqual(grantIssueBody(p),{expectedGrantId:id(5),expectedCohortStamp:'a'.repeat(64)});
  assert.equal(validGrantIssueReceipt({...scope,grantId:id(6),vehicleCount:1,notification:'requested'},p),true);
  assert.equal(validGrantIssueReceipt({...scope,grantId:id(5),vehicleCount:1,notification:'requested'},p),false);
  assert.equal(validGrantRevokeReceipt({grantId:id(5),revoked:true,notification:'unconfirmed'},p),true);
  assert.equal(validGrantRevokeReceipt({grantId:id(9),revoked:true,notification:'requested'},p),false);
  assert.equal(grantNotificationStatus({notification:'unconfirmed'}),'unconfirmed');
  assert.equal(grantNotificationStatus({notification:'delivered'}),null);
  assert.equal(validGrantIssueReceipt({...scope,grantId:id(6),vehicleCount:1},p),false);
  assert.ok(grantRevokePath(p).endsWith('/'+id(5)+'/revoke'));
});
test('foreign scope, truncated or duplicate preview rejected',()=>{
  for(const raw of [{...preview,membershipId:id(8)},{...preview,vehicles:[]},
    {...preview,vehicleCount:2,vehicles:[...preview.vehicles,...preview.vehicles]},{...preview,state:'none'}])
    assert.equal(decodeGrantPreview(raw,scope),null);
  const large=decodeGrantPreview({...preview,vehicleCount:101,complete:false,vehicles:[]},scope)!;
  assert.ok(large);assert.throws(()=>grantIssueBody(large));
  assert.throws(()=>grantIssueBody({...preview,vehicleCount:0,vehicles:[]}));
});
test('registrar off by default and requires all explicit gates',()=>{
  const db={driver:'pg'} as Db,path=grantManagementPath(scope);
  const opt={enabled:true,nonproduction:true,deadlineRegistered:true,approval:{async approve(){return false;}},async notify(){}};
  for(const options of [{},{...opt,enabled:false},{...opt,nonproduction:false},{...opt,deadlineRegistered:false},{...opt,approval:undefined},{...opt,notify:undefined}]){
    const router=new Router();assert.equal(registerFleetDefectDeadlineGrantManagement(router,db,options),false);assert.equal(router.match('GET',path),null);
  }
  const router=new Router();assert.equal(registerFleetDefectDeadlineGrantManagement(router,db,opt),true);
  assert.equal(router.match('GET',path)?.route.auth,true);assert.equal(router.match('POST',path)?.route.auth,true);
});
