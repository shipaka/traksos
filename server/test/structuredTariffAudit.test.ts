import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings} from '../src/domain/defaults.ts';
import {compareTariffCandidate,projectTariffRules,STRUCTURED_TARIFF_EDITION,type ApprovedTariffCandidate} from '../src/domain/structuredTariffAudit.ts';

const at=new Date('2026-12-01T10:00:00Z');
const reference=():ApprovedTariffCandidate=>({schema:STRUCTURED_TARIFF_EDITION,approvalRef:'synthetic-fixture',effectiveAt:'2026-12-01T00:00:00Z',values:projectTariffRules(defaultSettings)});
test('structured reference compares selected canonical rules only',()=>{
  const report=compareTariffCandidate(defaultSettings,reference(),at);
  assert.equal(report.status,'matching_selected_rules');
  assert.equal(report.referenceAvailable,true);
  assert.equal(report.coverage,'selected_rules_only');
  assert.ok(report.rows.length>=40);
  assert.ok(report.rows.every(r=>r.status==='matching'));
});
test('pricing and limits drift without mutating settings or reference',()=>{
  const cfg=structuredClone(defaultSettings), ref=reference();
  cfg.pricing.consult.price+=100;
  cfg.fees.clientFeePct=4;
  const before=structuredClone(ref);
  const report=compareTariffCandidate(cfg,ref,at);
  assert.equal(report.status,'different');
  assert.deepEqual(report.rows.filter(r=>r.status==='different').map(r=>r.id),['client.feePct','pricing.consult.priceKopecks']);
  assert.deepEqual(ref,before);
  assert.equal(cfg.fees.clientFeePct,4);
});
test('absent and future references are not treated as an approved current match',()=>{
  const future={...reference(),effectiveAt:'2026-12-02T00:00:00Z'};
  for(const ref of [null,future,{...reference(),approvalRef:''}]){
    const r=compareTariffCandidate(defaultSettings,ref,at);
    assert.equal(r.referenceAvailable,false);
    assert.equal(r.status,'incomplete');
    assert.ok(r.rows.every(x=>x.status==='reference_unknown'));
  }
});
test('missing reference or invalid current data cannot become a match',()=>{
  const ref=reference(),cfg=structuredClone(defaultSettings);
  delete ref.values['pricing.consult.priceKopecks'];
  cfg.fees.clientFeePct=NaN;
  const r=compareTariffCandidate(cfg,ref,at);
  assert.equal(r.status,'incomplete');
  assert.equal(r.rows.find(x=>x.id==='client.feePct')?.status,'current_unknown');
  assert.equal(r.rows.find(x=>x.id==='pricing.consult.priceKopecks')?.status,'reference_unknown');
});
