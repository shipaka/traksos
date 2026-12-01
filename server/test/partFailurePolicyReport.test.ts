import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PartFailurePolicyReport, type ApprovedFailureReport } from '../src/services/partFailurePolicyReport.ts';
import { registerPartFailureReportRoutes } from '../src/http/partFailureReportRoutes.ts';
import { Router, type AuthUser } from '../src/http/router.ts';

const owner: AuthUser = {id:'owner', phone:'', name:null, roles:['client'], status:'active', owner_id:null};
const fixture = (): ApprovedFailureReport => ({
  id:'cohort-1', policy:{
    part:{manufacturerId:'maker', articleId:'part', variantId:'v1'},
    metric:'days', threshold:90, installedFrom:'2025-01-01',
    installedBefore:'2025-02-01', asOf:'2025-12-01',
  },
});
const unavailable = {status:'unavailable', report:null} as const;

describe('fixed part failure publication', () => {
  it('rejects overlapping windows for the exact part, even with a different threshold', () => {
    const first = fixture();
    const second = {...fixture(), id:'cohort-2'};
    second.policy.threshold = 180;
    assert.throws(() => new PartFailurePolicyReport([first,second],
      {read:async()=>unavailable}, {reserve:async()=>true}), /overlapping_failure_report_windows/);
  });
  it('uses only immutable catalog policy; adapter mutation cannot change the query', async () => {
    const first = fixture();
    let seen = 0;
    const service = new PartFailurePolicyReport([first], {
      read:async(_actor,_scope,policy)=>{seen=policy.threshold;return unavailable;},
    }, {reserve:async(_actor,_scope,report)=>{report.policy.threshold=1;return true;}});
    first.policy.threshold = 2;
    assert.deepEqual(await service.read(owner,'fleet','cohort-1'), {reportId:'cohort-1',...unavailable});
    assert.equal(seen,90);
  });
  it('does not call budget or reader for unknown policy or driver', async () => {
    let calls=0;
    const service = new PartFailurePolicyReport([fixture()],
      {read:async()=>{calls++;return unavailable;}}, {reserve:async()=>{calls++;return true;}});
    await assert.rejects(service.read(owner,'fleet','unlisted'), {status:403});
    await assert.rejects(service.read({...owner,roles:['client','driver']},'fleet','cohort-1'), {status:403});
    assert.equal(calls,0);
  });
  it('does not read evidence when the durable budget refuses or fails', async () => {
    let reads=0;
    const reader={read:async()=>{reads++;return unavailable;}};
    const denied=new PartFailurePolicyReport([fixture()],reader,{reserve:async()=>false});
    await assert.rejects(denied.read(owner,'fleet','cohort-1'),{status:403});
    const failed=new PartFailurePolicyReport([fixture()],reader,{reserve:async()=>{throw new Error('budget unavailable');}});
    await assert.rejects(failed.read(owner,'fleet','cohort-1'),/budget unavailable/);
    assert.equal(reads,0);
  });
  it('does not register by default, rejects caller thresholds on the enabled route', async () => {
    const router = new Router();
    registerPartFailureReportRoutes(router);
    assert.equal(router.match('POST','/api/fleet/parts/failure-report'),null);
    let reads=0;
    const service = new PartFailurePolicyReport([fixture()],
      {read:async()=>{reads++;return unavailable;}},{reserve:async()=>true});
    registerPartFailureReportRoutes(router,{enabled:true,service});
    const match=router.match('POST','/api/fleet/parts/failure-report');
    assert.ok(match);
    await assert.rejects(match.route.handler({user:owner,body:{scopeId:'fleet',reportId:'cohort-1',threshold:1}}),{status:400});
    assert.equal(reads,0);
  });
});
