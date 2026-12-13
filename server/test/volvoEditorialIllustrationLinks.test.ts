import test from 'node:test';
import assert from 'node:assert/strict';
import { collectVolvoIllustrationLinks,parseVolvoIllustrationReference } from '../src/ops/prepareVolvoEditorialIllustrationLinks.ts';

test('Volvo illustrated review index accepts only explicit local Volvo assets',()=>{
  assert.deepEqual(parseVolvoIllustrationReference('illustrations/volvo-cab-dash.svg — Контроль'),{
    name:'volvo-cab-dash.svg',caption:'Контроль'});
  for(const raw of [null,'','https://example.test/volvo-cab-dash.svg — Test',
    'illustrations/../volvo-cab-dash.svg — Test','illustrations/volvo-cab-dash.svg']) {
    assert.equal(parseVolvoIllustrationReference(raw),null);
  }
});

test('same canonical Volvo code scope resolves to one existing asset without publication or fitment',async()=>{
  const report=await collectVolvoIllustrationLinks();
  assert.ok(report.packets>0&&report.records>0&&Object.keys(report.assets).length>0);
  assert.equal(report.records,report.groups.reduce((n,g)=>n+g.keys.length,0));
  const codeKeys=new Set<string>();
  for(const g of report.groups){
    assert.equal(g.make,'VOLVO');
    assert.match(report.assets[g.asset].sha256,/^[a-f0-9]{64}$/);
    assert.equal(report.assets[g.asset].kind,'editorial-reference');
    for(const k of g.keys){
      const combined=JSON.stringify([g.protocol,g.make,g.ecu,g.variant,k.code]);
      assert.ok(!codeKeys.has(combined));
      codeKeys.add(combined);
      assert.ok(k.candidateId&&k.locator&&k.code);
    }
  }
  assert.equal(report.publicationReady,false);
  assert.equal(report.vehicleFitment,'not-established');
  assert.equal(report.rights,'manual-review-required');
});
