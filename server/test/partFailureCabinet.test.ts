import test from 'node:test';
import assert from 'node:assert/strict';
import {PartFailurePolicyReport,type ApprovedFailureReport} from '../src/services/partFailurePolicyReport.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerPartFailureReportRoutes} from '../src/http/partFailureReportRoutes.ts';
import {decodeFailureChoices,decodeFailureResult,filterFailureChoices} from '../../web/src/screens/fleetPartFailureView.ts';
const actor:AuthUser={id:'a',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope='org',choice:ApprovedFailureReport={id:'r',policy:{part:{manufacturerId:'Maker',articleId:'A-42',variantId:'V1'},metric:'days',
  threshold:90,installedFrom:'2025-01-01',installedBefore:'2025-02-01',asOf:'2025-06-01'}};
const unavailable={status:'unavailable',report:null} as const;
test('discovery returns only authorized policy metadata and does not reserve or compute',async()=>{
  let operations=0;
  const service=new PartFailurePolicyReport([choice],{read:async()=>{operations++;return unavailable;}},{reserve:async()=>{operations++;return true;}});
  const catalog=await service.discover(actor,scope,{visibleReportIds:async(_a,s,rs)=>{assert.equal(s,scope);assert.equal(rs[0].id,'r');return ['r'];}});
  assert.deepEqual(catalog,{scopeId:scope,reports:[choice]});assert.equal(operations,0);
  assert.deepEqual(await service.discover(actor,scope,{visibleReportIds:async()=>[]}),{scopeId:scope,reports:[]});
  await assert.rejects(service.discover(actor,scope,{visibleReportIds:async()=>['foreign']}),{status:403});
  await assert.rejects(service.discover({...actor,roles:['driver']},scope,{visibleReportIds:async()=>['r']}),{status:403});
});
test('catalog route is opt-in and exact scope query; report result echoes scope',async()=>{
  const service=new PartFailurePolicyReport([choice],{read:async()=>unavailable},{reserve:async()=>true});
  const router=new Router();registerPartFailureReportRoutes(router);
  assert.equal(router.match('GET','/api/fleet/parts/failure-reports'),null);
  registerPartFailureReportRoutes(router,{enabled:true,service,discovery:{visibleReportIds:async()=>['r']}});
  const get=router.match('GET','/api/fleet/parts/failure-reports');assert.ok(get);
  assert.deepEqual(await get.route.handler({user:actor,query:new URLSearchParams('scopeId=org')}),{scopeId:scope,reports:[choice]});
  await assert.rejects(get.route.handler({user:actor,query:new URLSearchParams('scopeId=org&scopeId=other')}),{status:400});
  const post=router.match('POST','/api/fleet/parts/failure-report');assert.ok(post);
  assert.deepEqual(await post.route.handler({user:actor,body:{scopeId:scope,reportId:'r'}}),{scopeId:scope,reportId:'r',...unavailable});
});
test('client catalog rejects unknown fields, wrong scope, invalid date and duplicate IDs',()=>{
  const raw={scopeId:scope,reports:[choice]};
  const decoded=decodeFailureChoices(raw,scope);assert.deepEqual(decoded,[choice]);
  assert.equal(filterFailureChoices(decoded!,'a-42').length,1);assert.equal(filterFailureChoices(decoded!,'else').length,0);
  assert.equal(decodeFailureChoices(raw,'other'),null);
  assert.equal(decodeFailureChoices({...raw,reports:[choice,choice]},scope),null);
  assert.equal(decodeFailureChoices({...raw,reports:[{...choice,policy:{...choice.policy,installedFrom:'2025-02-30'}}]},scope),null);
  assert.equal(decodeFailureChoices({...raw,vehicleId:'secret'},scope),null);
});
test('client result validates exact policy, count reconciliation and privacy suppression',()=>{
  const r={...choice.policy,confirmedInstallations:3,earlyFailure:1,reachedThreshold:1,pendingFollowup:0,unknownOutcome:1,
    excludedUnconfirmed:0,earlyFailureCauses:null,observedBounds:{minimumNumerator:1,maximumNumerator:2,denominator:3}};
  const raw={scopeId:scope,reportId:'r',status:'available',report:r};
  assert.equal(decodeFailureResult(raw,scope,choice)?.status,'available');
  assert.equal(decodeFailureResult(raw,'other',choice),null);
  assert.equal(decodeFailureResult({...raw,report:{...r,threshold:91}},scope,choice),null);
  assert.equal(decodeFailureResult({...raw,report:{...r,unknownOutcome:0}},scope,choice),null);
  assert.equal(decodeFailureResult({...raw,report:{...r,vehicleId:'secret'}},scope,choice),null);
  assert.equal(decodeFailureResult({...raw,status:'partial'},scope,choice),null);
  assert.deepEqual(decodeFailureResult({...raw,status:'partial',report:null},scope,choice),{status:'partial',report:null});
});
