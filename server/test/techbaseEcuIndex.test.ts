import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEcuSnapshot,readEcuSnapshot,snapshotDigest,projectEcuSnapshot } from '../src/domain/techbaseEcuIndex.ts';
const today='2026-12-01';
const row={documentId:'haldex-gen3',manufacturer:'Haldex',partNumber:'SYN-001',aliases:['SYN 001'],revision:'A',
  sourceLocator:'Fixture page 1',rightsReference:'Fixture-approval-1',reviewedOn:'2026-11-18'};
test('canonical snapshot is stable across input row order and aliases',()=>{
  const b={...row,partNumber:'SYN-002',aliases:['SYN 002']};
  const first=buildEcuSnapshot([row,b],today),second=buildEcuSnapshot([b,row],today);
  assert.equal(snapshotDigest(first),snapshotDigest(second));
  assert.deepEqual(readEcuSnapshot(first,snapshotDigest(first),today),first);
  assert.equal(projectEcuSnapshot(first).references[0]?.evidenceReference,'Fixture page 1');
  assert.equal(Object.hasOwn(projectEcuSnapshot(first).references[0]!,'rightsReference'),false);
});
test('reject invalid manufacturer, catalogue kind, duplicates, unknown and future evidence',()=>{
  for(const rows of [[{...row,manufacturer:'WABCO'}],[{...row,documentId:'volvo-driver'}],[row,row],
    [{...row,documentId:'missing'}],[{...row,reviewedOn:'2026-12-02'}],[{...row,reviewedOn:'2026-02-31'}],
    [{...row,aliases:['syn-001']}],[{...row,rightsReference:''}]])
    assert.throws(()=>buildEcuSnapshot(rows,today));
});
test('tampering or catalogue digest drift invalidates entire snapshot',()=>{
  const s=buildEcuSnapshot([row],today),hash=snapshotDigest(s);
  const altered={...s,rows:[{...s.rows[0]!,documentDigest:'0'.repeat(64)}]};
  assert.equal(readEcuSnapshot(altered,hash,today),null);
  assert.equal(readEcuSnapshot(altered,snapshotDigest(altered),today),null);
  assert.equal(projectEcuSnapshot(altered).coverage,'unavailable');
  assert.equal(readEcuSnapshot(s,'0'.repeat(64),today),null);
});
