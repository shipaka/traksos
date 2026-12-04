import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeSupportDiagnosticDraft,supportDiagnosticPayload} from '../../web/src/screens/supportDiagnosticDraft.ts';
import {parseSupportDiagnosticContext} from '../src/domain/supportDiagnosticContext.ts';

const sample={screen:'order_detail',platform:'web',buildSha:'a'.repeat(40),
  capturedAt:'2026-11-30T04:00:00.000Z',category:'network',
  requestId:'12345678-1234-4123-8123-123456789abc'};

test('default decline, exact opt-in and revoke match server contract',()=>{
  const draft=makeSupportDiagnosticDraft(sample)!;
  assert.ok(draft && Object.isFrozen(draft));
  assert.deepEqual(supportDiagnosticPayload(draft,null),{consent:false});
  assert.equal(parseSupportDiagnosticContext(supportDiagnosticPayload(draft,null)),null);
  const payload=supportDiagnosticPayload(draft,draft);
  assert.deepEqual(payload,{consent:true,...sample});
  assert.deepEqual(parseSupportDiagnosticContext(payload),{...sample,provenance:'user_reported'});
  assert.deepEqual(supportDiagnosticPayload(draft,null),{consent:false});
});
test('new snapshot, even with identical values, requires new consent',()=>{
  const a=makeSupportDiagnosticDraft(sample)!;
  const b=makeSupportDiagnosticDraft(sample)!;
  assert.notEqual(a,b);
  assert.deepEqual(supportDiagnosticPayload(b,a),{consent:false});
  assert.deepEqual(supportDiagnosticPayload(null,a),{consent:false});
  assert.equal(supportDiagnosticPayload(b,b).consent,true);
});
test('unsafe or malformed data cannot enter the preview or attachment',()=>{
  for(const x of [
    {...sample,url:'https://example.invalid/?token=secret'},
    {...sample,screen:'/orders/123'}, {...sample,requestId:'secret'},
    {...sample,category:'phone'}, {...sample,buildSha:'abc'},
    {...sample,capturedAt:'2026-02-30T04:00:00.000Z'},
    {...sample,screenshot:'private'}, {...sample,phone:'private'}, null, [],
  ]) assert.equal(makeSupportDiagnosticDraft(x),null);
  const forged=Object.freeze({...sample,token:'private'}) as never;
  assert.deepEqual(supportDiagnosticPayload(forged,forged),{consent:false});
});
test('optional correlation is omitted and later input mutation cannot change preview',()=>{
  const {requestId,...input}=sample;
  const draft=makeSupportDiagnosticDraft(input)!;
  input.category='timeout';
  const payload=supportDiagnosticPayload(draft,draft);
  assert.equal(Object.hasOwn(payload,'requestId'),false);
  assert.equal(parseSupportDiagnosticContext(payload)?.category,'network');
});
