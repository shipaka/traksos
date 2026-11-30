import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSupportDiagnosticContext} from '../src/domain/supportDiagnosticContext.ts';

const input={
  consent:true,screen:'order_detail',platform:'android',
  buildSha:'a'.repeat(40),capturedAt:'2026-11-30T04:00:00.000Z',
  category:'network',requestId:'12345678-1234-4123-8123-123456789abc',
};
const invalid=(value:unknown)=>assert.throws(()=>parseSupportDiagnosticContext(value),
  {message:'invalid_support_diagnostic_context'});

test('diagnostic attachment is explicit, coarse and unverified',()=>{
  const result=parseSupportDiagnosticContext(input);
  assert.deepEqual(result,{
    screen:input.screen,platform:input.platform,buildSha:input.buildSha,
    capturedAt:input.capturedAt,category:input.category,requestId:input.requestId,
    provenance:'user_reported',
  });
  assert.ok(Object.isFrozen(result));
  const {requestId,...without}=input;
  assert.equal(Object.hasOwn(parseSupportDiagnosticContext(without)!,'requestId'),false);
});

test('declining consent never retains diagnostic fields',()=>{
  assert.equal(parseSupportDiagnosticContext({consent:false}),null);
  invalid({...input,consent:false});
  invalid({...input,consent:'true'});
  invalid({});
});

test('reject raw URLs, contact/payment data, secrets and extra fields without echoing them',()=>{
  for(const key of ['url','query','headers','token','password','phone','card','screenshot','text','userId','orderId','provenance']){
    invalid({...input,[key]:'synthetic-private-marker'});
  }
  invalid({...input,screen:'/order/123?token=synthetic-private-marker'});
  invalid({...input,category:'synthetic-private-marker'});
  invalid({...input,platform:'browser-with-contact'});
});

test('reject malformed or impossible metadata rather than forwarding it',()=>{
  for(const capturedAt of ['2026-02-30T04:00:00.000Z','2026-11-30T25:00:00.000Z','2026-11-30','2026-11-30T07:00:00+03:00',123]){
    invalid({...input,capturedAt});
  }
  invalid({...input,buildSha:'abc123'});
  invalid({...input,requestId:'not-a-request'});
  invalid({...input,requestId:'12345678-1234-1123-8123-123456789abc'});
  invalid(null);
});
