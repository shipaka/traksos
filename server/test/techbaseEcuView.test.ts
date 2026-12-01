import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeEcuResult,ecuRequest } from '../../web/src/screens/techbaseEcuView.ts';
const form={manufacturer:'Haldex',partNumber:'SYN-001',revision:'A'};
const doc={id:'fixture',title:'Catalogue',audience:'master',kind:'component',componentMake:'Haldex',
  url:'https://example.invalid/document',source:'fixture',warning:'unknown',access:'open',language:'EN'};
const candidate={document:{id:doc.id,url:'https://example.invalid/wrong'},manufacturer:'Haldex',
  partNumber:'SYN-001',revision:'A',match:'exact',evidenceReference:'fixture',reviewedOn:'2026-11-18'};
const result={status:'identifier_match',compatibility:'unknown',coverage:'partial',candidates:[candidate]};
test('search form preserves identifiers and current catalogue owns links',()=>{
  assert.equal(ecuRequest({...form,partNumber:'SYN-0001'})?.partNumber,'SYN-0001');
  assert.equal(ecuRequest({...form,partNumber:'СYN-001'}),null);
  assert.equal(decodeEcuResult(result,form,[doc])?.candidates[0]?.document.url,doc.url);
});
test('decoder rejects missing catalogue rights, wrong revision and incompatible result',()=>{
  assert.equal(decodeEcuResult(result,form,[]),null);
  assert.equal(decodeEcuResult(result,{...form,revision:'B'},[doc]),null);
  assert.equal(decodeEcuResult({...result,compatibility:'confirmed'},form,[doc]),null);
  assert.equal(decodeEcuResult({...result,status:'unknown'},form,[doc]),null);
  assert.equal(decodeEcuResult({...result,candidates:[candidate,candidate]},form,[doc]),null);
});
test('unknown and unavailable are separate and do not display documents',()=>{
  assert.equal(decodeEcuResult({status:'unknown',compatibility:'unknown',coverage:'partial',candidates:[]},form,[doc])?.status,'unknown');
  assert.equal(decodeEcuResult({status:'unavailable',compatibility:'unknown',coverage:'unavailable',candidates:[]},form,[doc])?.status,'unavailable');
});
