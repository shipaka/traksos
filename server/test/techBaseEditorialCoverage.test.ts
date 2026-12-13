import test from 'node:test';
import assert from 'node:assert/strict';
import { collectEditorialCoverage } from '../src/ops/reportTechBaseEditorialCoverage.ts';

test('editorial coverage accounts for exact matches without advertising source rights or fitment',async()=>{
  const report=await collectEditorialCoverage();
  assert.ok(report.packets>0&&report.uniqueCanonicalRecords>0);
  assert.equal(report.packets,report.checked.length+report.blocked.length);
  assert.equal(report.matchedOccurrences,report.checked.reduce((n,x)=>n+x.matched,0));
  assert.equal(report.uniqueCanonicalRecords,report.matchedOccurrences-report.collisions.length);
  assert.equal(report.unambiguousCanonicalRecords,report.groups.reduce((n,x)=>n+x.records,0));
  for(const field of ['location','measurements','wiring','illustrations'] as const){
    assert.equal(report.sectionsNotBilingual[field],report.groups.reduce((n,x)=>n+x.sectionsNotBilingual[field],0));
    assert.ok(report.sectionsNotBilingual[field]<=report.unambiguousCanonicalRecords);
  }
  assert.equal(report.rightsAssessment,'not-run');
  assert.equal(report.vehicleFitmentAssessment,'not-run');
  assert.equal(report.publicationReady,0);
});
