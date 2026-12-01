import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptPartHistory, type InstalledPartHistory, type PartHistoryEvent } from '../src/domain/partFailureEvidence.ts';
import { PartFailureReport, type PartFailureSnapshot, type PartFailureSource } from '../src/services/partFailureReport.ts';
import type { AuthUser } from '../src/http/router.ts';
const part={manufacturerId:'maker',articleId:'A',variantId:'V1'};
const km=(n:number,epochId='e')=>({km:n,epochId,verified:true});
const event=(id:string,on:string,kind:PartHistoryEvent['kind'],rest:Partial<PartHistoryEvent>={}):PartHistoryEvent=>({id,on,kind,confirmed:true,...rest});
const hist=(events:PartHistoryEvent[],rest:Partial<InstalledPartHistory>={}):InstalledPartHistory=>({
  installationId:'i1',vehicleId:'v1',part,installedOn:'2026-01-01',installationConfirmed:true,
  mileage:km(1000),historyCoverage:'complete',events,...rest
});
const asOf='2026-03-01';
const policy={part,metric:'days' as const,threshold:30,installedFrom:'2026-01-01',installedBefore:'2026-02-01',asOf};
const actor:AuthUser={id:'owner',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
test('first failure is retained, later recovery does not erase it',()=>{
  const h=hist([event('3','2026-02-01','functioning'),event('2','2026-01-10','failure'),event('1','2026-01-03','functioning')]);
  assert.equal(adaptPartHistory(h,asOf,'days').observation?.on,'2026-01-10');
  assert.equal(adaptPartHistory(h,asOf,'days').observation?.kind,'failure');
});
test('partial or uncertain history and ambiguous same-day evidence cannot establish first failure',()=>{
  const f=event('2','2026-01-10','failure');
  assert.equal(adaptPartHistory(hist([f],{historyCoverage:'partial'}),asOf,'days').observation,null);
  assert.equal(adaptPartHistory(hist([event('1','2026-01-05','failure',{confirmed:false}),f]),asOf,'days').observation,null);
  assert.equal(adaptPartHistory(hist([f,event('3','2026-01-10','functioning')]),asOf,'days').observation,null);
});
test('removal censors observation, future events are ignored, mileage reset remains unknown',()=>{
  const f=event('1','2026-01-05','functioning',{mileage:km(1100)});
  assert.equal(adaptPartHistory(hist([f,event('2','2026-01-06','removed'),event('3','2026-01-07','failure')]),asOf,'days').observation?.on,'2026-01-05');
  assert.equal(adaptPartHistory(hist([event('1','2026-04-01','failure')]),asOf,'days').observation,null);
  assert.equal(adaptPartHistory(hist([f,event('2','2026-01-06','failure',{mileage:km(1200,'reset')})]),asOf,'km').observation,null);
  assert.equal(adaptPartHistory(hist([f,event('2','2026-01-06','failure',{mileage:km(1099)})]),asOf,'km').observation,null);
});
const snap=(histories:InstalledPartHistory[],rest:Partial<PartFailureSnapshot>={}):PartFailureSnapshot=>({
  actorId:actor.id,scopeId:'fleet',accessRevision:'r1',asOf,coverage:'complete',histories,...rest
});
const source=(snapshot:PartFailureSnapshot|null,valid=true):PartFailureSource=>({
  readAuthorized:async()=>snapshot,stillAuthorized:async()=>valid
});
const report=(snapshot:PartFailureSnapshot|null,valid=true)=>new PartFailureReport(source(snapshot,valid),{minimumInstallations:2,minimumVehicles:2});
test('scope mismatch, revoked access, and delegated driver deny output',async()=>{
  await assert.rejects(report(snap([],{scopeId:'other'})).read(actor,'fleet',policy),{status:403});
  await assert.rejects(report(snap([]),false).read(actor,'fleet',policy),{status:403});
  await assert.rejects(report(snap([])).read({...actor,roles:['client','driver']},'fleet',policy),{status:403});
});
test('partial, unavailable and small or single-vehicle cohorts expose no counts',async()=>{
  assert.deepEqual(await report(snap([],{coverage:'partial'})).read(actor,'fleet',policy),{status:'partial',report:null});
  assert.deepEqual(await report(snap([],{coverage:'unavailable'})).read(actor,'fleet',policy),{status:'unavailable',report:null});
  assert.deepEqual(await report(snap([hist([]),hist([],{installationId:'i2'})])).read(actor,'fleet',policy),{status:'insufficient_sample',report:null});
});
test('authorized aggregate hides small cause cells and has no row IDs',async()=>{
  const h=hist([event('1','2026-01-10','failure',{cause:'installation',causeConfirmed:true})]);
  const result=await report(snap([h,hist([event('2','2026-02-02','functioning')],{installationId:'i2',vehicleId:'v2'})])).read(actor,'fleet',policy);
  assert.equal(result.status,'available');
  assert.equal(result.report?.earlyFailure,1);
  assert.equal(result.report?.earlyFailureCauses,null);
  assert.equal(Object.hasOwn(result.report??{},'histories'),false);
});
test('unexpected part or repeated installation fails closed',async()=>{
  await assert.rejects(report(snap([hist([],{part:{...part,variantId:'V2'}})])).read(actor,'fleet',policy),/invalid_failure_snapshot_row/);
  await assert.rejects(report(snap([hist([]),hist([])])).read(actor,'fleet',policy),/duplicate_installation/);
});
