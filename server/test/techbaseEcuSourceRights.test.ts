import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEcuSnapshot } from '../src/domain/techbaseEcuIndex.ts';
import { ecuRowDigest,projectReviewedEcuRows,type SourceReview } from '../src/domain/techbaseEcuSourceRights.ts';
const today='2026-12-01',row={documentId:'haldex-gen3',manufacturer:'Haldex',partNumber:'SYN-001',aliases:[],revision:'A',
  sourceLocator:'Fixture page 1',rightsReference:'Fixture rights',reviewedOn:'2026-11-18'};
const snapshot=buildEcuSnapshot([row],today),digest=ecuRowDigest(snapshot.rows[0]!);
const grant:SourceReview={rowDigest:digest,revision:1,action:'grant',reviewedOn:'2026-11-20',validUntil:'2026-12-02'};
test('no evidence or expiry means no search references; exact valid review enables only partial coverage',()=>{
  assert.equal(projectReviewedEcuRows(snapshot,[],today).index.coverage,'unavailable');
  assert.equal(projectReviewedEcuRows(snapshot,[grant],today).index.references.length,1);
  const expired=projectReviewedEcuRows(snapshot,[grant],'2026-12-02');
  assert.equal(expired.counts.expired,1);assert.deepEqual(expired.index.references,[]);
});
test('revoked, conflicting or future source reviews are not served',()=>{
  for(const reviews of [[{...grant,action:'revoke' as const,revision:2}],[grant,grant],[{...grant,reviewedOn:'2026-12-02'}],
    [{...grant,reviewedOn:'2026-11-17'}],[{...grant,validUntil:'2026-02-31'}]])
    assert.deepEqual(projectReviewedEcuRows(snapshot,reviews,today).index.references,[]);
});
test('rights are bound to exact alias, document metadata and evidence revision',()=>{
  for(const changed of [{...row,aliases:['SYN 001']},{...row,sourceLocator:'Fixture page 2'},
    {...row,rightsReference:'Other rights'},{...row,revision:'B'}]){
    const next=buildEcuSnapshot([changed],today);
    assert.notEqual(ecuRowDigest(next.rows[0]!),digest);
    assert.equal(projectReviewedEcuRows(next,[grant],today).counts.missing,1);
  }
});
test('one valid row does not make an unreviewed row or revoked alias visible',()=>{
  const mixed=buildEcuSnapshot([row,{...row,partNumber:'SYN-002',aliases:['SYN-001']}],today);
  const result=projectReviewedEcuRows(mixed,[grant],today);
  assert.equal(result.counts.eligible,1);assert.equal(result.counts.missing,1);
  assert.deepEqual(result.index.references.map(r=>r.partNumber),['SYN-001']);
});
