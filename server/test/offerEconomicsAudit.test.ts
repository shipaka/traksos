import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings} from '../src/domain/defaults.ts';
import {contractEconomyAnnex} from '../src/domain/economicsGuide.ts';
import {auditEconomicEdition,ECONOMICS_MARKER} from '../src/domain/offerEconomicsAudit.ts';

const body=(cfg=defaultSettings)=>'Approved document'+ECONOMICS_MARKER+contractEconomyAnnex(cfg,'client');
test('matching generated annex retains existing compatibility flags and effective date',()=>{
  const result=auditEconomicEdition(defaultSettings,'client',{version:'1.0',body:body(),effective_at:'2026-12-01T00:00:00Z'});
  assert.equal(result.status,'matching');
  assert.equal(result.upToDate,true);
  assert.equal(result.requiresReview,false);
  assert.equal(result.effectiveAt,'2026-12-01T00:00:00.000Z');
  assert.deepEqual(result.changedSections,[]);
  assert.equal(result.coverage,'generated_economics_annex_only');
});
test('a change in current fees is reported without modifying published body or settings',()=>{
  const cfg=structuredClone(defaultSettings);
  cfg.fees.clientFeePct=4;
  const published={version:'1.0',body:body()};
  const previous=structuredClone(published);
  const result=auditEconomicEdition(cfg,'client',published);
  assert.equal(result.status,'different');
  assert.equal(result.requiresReview,true);
  assert.equal(result.changedSections.length,2);
  assert.deepEqual(published,previous);
  assert.equal(cfg.fees.clientFeePct,4);
});
test('missing, draft, legacy and duplicate marker are never marked current',()=>{
  for(const [offer,status] of [
    [null,'missing'],
    [{version:'1.0-черновик',body:body()},'draft'],
    [{version:'1.0',body:'legacy'},'unstructured'],
    [{version:'1.0',body:body()+ECONOMICS_MARKER+contractEconomyAnnex(defaultSettings,'client')},'unstructured'],
  ] as const){
    const r=auditEconomicEdition(defaultSettings,'client',offer);
    assert.equal(r.status,status);
    assert.equal(r.upToDate,false);
    assert.equal(r.requiresReview,true);
  }
});
test('untrusted headings are not returned in drift report',()=>{
  const published=body().replace('### Владельцу','### arbitrary confidential text');
  const r=auditEconomicEdition(defaultSettings,'client',{version:'1',body:published});
  assert.equal(r.status,'different');
  assert.ok(!JSON.stringify(r).includes('arbitrary confidential text'));
});
test('an audience with no annex change is not presented as full tariff coverage',()=>{
  const cfg=structuredClone(defaultSettings);
  cfg.pricing.consult.price+=100;
  const r=auditEconomicEdition(cfg,'client',{version:'1.0',body:body()});
  assert.equal(r.status,'matching');
  assert.equal(r.coverage,'generated_economics_annex_only');
});
