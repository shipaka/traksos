import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewDocumentPages} from '../src/services/documentDuplicateCoverage.ts';
import {scanDocumentDuplicates,type FinancialDocumentEvidence} from '../src/domain/documentDuplicateReview.ts';
const row=(recordId:string,patch:Partial<FinancialDocumentEvidence>={}):FinancialDocumentEvidence=>({
  scopeId:'scope',recordId,issuerId:'issuer',recipientId:'recipient',kind:'invoice',
  number:'42',issuedOn:'2026-11-29',currency:'RUB',totalMinor:100,provider:null,verifiedRevisionOf:null,...patch,
});
const page=(rows:FinancialDocumentEvidence[],last=false)=>({scopeId:'scope',snapshotId:'s1',rows,last});
test('matches across page boundaries including provider-only and revision relationships',()=>{
  const rows=[row('a'),row('b',{number:'43',provider:{namespace:'bank',documentId:'id'}}),
    row('c'),row('d',{number:'44',provider:{namespace:'bank',documentId:'id'}}),
    row('e',{number:'45',verifiedRevisionOf:'a'})];
  const output=reviewDocumentPages('scope',[page(rows.slice(0,2)),page(rows.slice(2),true)]);
  assert.equal(output.coverage,'complete');
  assert.deepEqual(output.pairs,scanDocumentDuplicates('scope',rows).pairs);
  assert.equal(output.comparedPairs,3);
  assert.equal(output.pairs.some(p=>p.status==='related_revision'),true);
});
test('overlapping candidate indexes do not compare a pair twice',()=>{
  const provider={namespace:'bank',documentId:'id'};
  const output=reviewDocumentPages('scope',[page([row('a',{provider}),row('b',{provider})],true)]);
  assert.equal(output.comparedPairs,1);assert.equal(output.observedMatchedPairs,1);
});
test('partial source and missing fields are explicitly reported',()=>{
  const r=reviewDocumentPages('scope',[page([row('a',{totalMinor:null}),row('b')])]);
  assert.deepEqual(r.reasons,['source_not_exhausted','missing_fields']);
  assert.equal(r.coverage,'partial');
});
test('rejects mixed snapshot, duplicate record and premature terminal page',()=>{
  const a=page([row('a')]),b=page([row('b')],true);
  assert.throws(()=>reviewDocumentPages('scope',[a,{...b,snapshotId:'s2'}]));
  assert.throws(()=>reviewDocumentPages('scope',[a,page([row('a')],true)]));
  assert.throws(()=>reviewDocumentPages('scope',[{...a,last:true},b]));
});
test('comparison and result limits explicitly mark partial coverage',()=>{
  const rows=Array.from({length:500},(_,i)=>row(String(i)));
  const r=reviewDocumentPages('scope',[page(rows.slice(0,250)),page(rows.slice(250),true)]);
  assert.equal(r.comparedPairs,100000);assert.equal(r.pairs.length,1000);
  assert.deepEqual(r.reasons,['comparison_limit','result_limit']);
});
