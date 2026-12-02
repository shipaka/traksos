import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectProviderDependencies,type ProviderDependency,type DependencyPolicy} from '../src/domain/providerDependencies.ts';

const at=new Date('2026-12-01T10:00:00Z');
const policy:DependencyPolicy={expectedProviderKeys:['sms','bank'],metadataMaxAgeDays:30,exerciseMaxAgeDays:90,contractNoticeDays:14};
const sms:ProviderDependency={providerKey:'sms',criticality:'critical',capabilities:['sms'],
  expenseScopes:[{accountingKey:'platform',serviceKey:'messaging',currency:'RUB'}],
  evidenceRef:'metadata-1',verifiedAt:'2026-11-30T00:00:00Z',
  contract:{reference:'contract-1',expiresDay:'2026-12-10'},
  recovery:{planRef:'plan-1',lastExerciseAt:'2026-11-20T00:00:00Z',exerciseResult:'passed'},
  alternatives:[{providerKey:'alternative',status:'candidate',evidenceRef:null}]};
const bank:ProviderDependency={...sms,providerKey:'bank',capabilities:['payment'],contract:null,recovery:null,alternatives:[]};
test('missing provider and near-term contract expiry remain explicit',()=>{
  const report=projectProviderDependencies(policy,[sms],at);
  assert.equal(report.status,'report');
  if(report.status!=='report')return;
  assert.equal(report.coverage,'partial');
  assert.equal(report.rows[0].contractStatus,'review_due');
  assert.equal(report.rows[0].recoveryStatus,'recorded_exercise_passed');
  assert.equal(report.rows[0].availability,'unknown');
  assert.equal(report.rows[0].automaticSwitchAllowed,false);
  assert.equal(report.rows[1].status,'missing');
});
test('shared scope is linked, never counted twice or attributed exclusively',()=>{
  const report=projectProviderDependencies(policy,[sms,bank],at);
  assert.equal(report.status,'report');
  if(report.status!=='report')return;
  assert.equal(report.coverage,'expected_inventory_recorded');
  assert.ok(report.rows.every(r=>r.expenseLinks?.[0]?.shared));
  assert.ok(!JSON.stringify(report).includes('contract-1'));
  assert.ok(!JSON.stringify(report).includes('plan-1'));
});
test('stale evidence and unapproved alternatives cannot imply recovery readiness',()=>{
  const old:ProviderDependency={...sms,verifiedAt:'2026-09-01T00:00:00Z',
    recovery:{planRef:'old-plan',lastExerciseAt:'2026-08-20T00:00:00Z',exerciseResult:'passed'},
    alternatives:[{providerKey:'other',status:'approved',evidenceRef:'old-approval'}]};
  const report=projectProviderDependencies(policy,[old,bank],at);
  assert.equal(report.status,'report');
  if(report.status!=='report')return;
  assert.equal(report.rows[0].status,'stale');
  assert.equal(report.rows[0].contractStatus,'unknown');
  assert.equal(report.rows[0].recoveryStatus,'unverified');
  assert.equal(report.rows[0].alternatives?.[0]?.status,'unverified_candidate');
});
test('duplicates, foreign providers and invalid evidence fail closed',()=>{
  for(const rows of [[sms,sms],[{...sms,providerKey:'unexpected'}],[{...sms,verifiedAt:'2026-12-02T00:00:00Z'}],
    [{...sms,alternatives:[{providerKey:'other',status:'approved' as const,evidenceRef:null}]}]]){
    assert.equal(projectProviderDependencies(policy,rows,at).status,'unavailable');
  }
});
test('a failed exercise is not treated as an available fallback',()=>{
  const failed:ProviderDependency={...sms,recovery:{planRef:'plan-1',lastExerciseAt:'2026-11-20T00:00:00Z',exerciseResult:'failed'}};
  const r=projectProviderDependencies(policy,[failed,bank],at);
  assert.equal(r.status,'report');
  if(r.status!=='report')return;
  assert.equal(r.rows[0].recoveryStatus,'failed');
  assert.equal(r.rows[0].automaticSwitchAllowed,false);
});
