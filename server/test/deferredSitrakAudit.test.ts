import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auditDeferredSitrak } from '../src/domain/deferredSitrakAudit.ts';
const source=readFileSync(new URL('../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
const fresh=()=>JSON.parse(readFileSync(new URL('../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url),'utf8'));

test('actual SITRAK queue stays quarantined and all reciprocal ZF links are accounted for',()=>{
  const r=auditDeferredSitrak(source,fresh());
  assert.deepEqual(r.errors,[]);
  assert.equal(r.ok,true);
  assert.equal(r.total,126);
  assert.equal(r.publishable,0);
  assert.equal(r.reciprocalZfLinks,39);
  assert.equal(r.conflictsReported,19);
  assert.equal(r.draftTitles,24);
});
test('rejects publication flag and canonical key even if totals look valid',()=>{
  const a=fresh();a.rows[0].publicationAllowed=true;
  assert.throws(()=>auditDeferredSitrak(source,a));
  const b=fresh();b.rows[0].canonicalKey='J1939:171:20';
  assert.throws(()=>auditDeferredSitrak(source,b));
});
test('detects changed bytes even if parsed source rows remain identical',()=>{
  const r=auditDeferredSitrak(Buffer.concat([source,Buffer.from(' ')]),fresh());
  assert.equal(r.ok,false);
  assert.ok(r.errors.includes('source blob SHA mismatch'));
});
test('detects duplicate and omitted source rows',()=>{
  const a=fresh();a.rows.push(structuredClone(a.rows[0]));
  assert.ok(auditDeferredSitrak(source,a).errors.includes('duplicate review row'));
  const b=fresh();const removed=b.rows.pop();
  assert.ok(auditDeferredSitrak(source,b).errors.includes('missing review row '+removed.sourceRow));
});
test('detects alteration of raw identifiers and evidence requirements',()=>{
  const a=fresh();a.rows[0].rawIdentifier.fmi='20';a.rows[0].requiredEvidence=['operator_rejection'];
  const r=auditDeferredSitrak(source,a);
  assert.equal(r.ok,false);
  for(const s of ['raw identifier mismatch','reason inconsistent with raw identifier','required evidence mismatch']) assert.ok(r.errors.some(e=>e.endsWith(s)));
});
test('detects broken reciprocal links and fabricated summary',()=>{
  const a=fresh();a.rows.find((x:{reason:string})=>x.reason==='fmi_out_of_range').relatedSourceRows=[];
  a.summary.priorJournalSpnConflicts=0;
  const r=auditDeferredSitrak(source,a);
  assert.equal(r.ok,false);
  assert.ok(r.errors.some(e=>e.includes('reciprocal ZF link')));
  assert.ok(r.errors.includes('summary mismatch'));
});
test('reject_proposed cannot be used to approve or silently delete a row',()=>{
  const a=fresh();a.rows[0].status='reject_proposed';
  assert.ok(auditDeferredSitrak(source,a).errors.some(e=>e.endsWith('invalid rejection status')));
});
