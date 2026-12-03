import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {IncomingMessage} from 'node:http';
import {leaseOwnerIngress,parseLeaseOwnerIngressBody} from '../src/http/fleetLeaseOwnerIngress.ts';

const prefs='/api/fleet/lease-reminder-preferences',calendar='/api/fleet/lease-calendar';
function check(method:string,path:string,headers:Record<string,string>={},rawHeaders:string[]=Object.entries(headers).flat()){
  return leaseOwnerIngress({method,url:path,headers,rawHeaders} as IncomingMessage,new URL(path,'http://test'));
}
test('only exact lease paths are affected, including trailing slash',()=>{
  assert.equal(check('GET','/api/fleet/staff',{ 'content-length':'100'}),false);
  assert.equal(check('GET',calendar),true);assert.equal(check('GET',calendar+'/'),true);
  assert.equal(check('GET',calendar+'-other'),false);
});
test('GET rejects body framing and repeated security-sensitive headers',()=>{
  assert.throws(()=>check('GET',calendar,{'content-length':'1'}),{status:400});
  assert.throws(()=>check('GET',calendar,{'transfer-encoding':'chunked'}),{status:400});
  assert.throws(()=>check('GET',calendar,{authorization:'Bearer a'},['Authorization','Bearer a','authorization','Bearer b']),{status:400});
  assert.throws(()=>check('GET',calendar+'?from='+'x'.repeat(600)),{status:400});
});
test('POST limits, content type and framing checked before generic parser',()=>{
  assert.equal(check('POST',prefs,{'content-length':'100','content-type':'application/json; charset=utf-8'}),true);
  assert.equal(check('POST',prefs,{'transfer-encoding':'chunked','content-type':'application/json'}),true);
  for(const h of [{'content-length':'0'},{'content-length':'12','transfer-encoding':'chunked'},{'content-length':'abc'}])
    assert.throws(()=>check('POST',prefs,h as Record<string,string>),{status:400});
  assert.throws(()=>check('POST',prefs,{'content-length':'4097'}),{status:413});
  assert.throws(()=>check('POST',prefs,{'content-length':'12','content-type':'text/plain'}),{status:415});
  assert.throws(()=>check('POST',prefs,{'content-length':'12','content-encoding':'gzip'}),{status:415});
  assert.throws(()=>check('POST',prefs+'?org=x',{'content-length':'12','content-type':'application/json'}),{status:400});
});
test('duplicate decoded property spellings and nested objects denied',()=>{
  assert.throws(()=>parseLeaseOwnerIngressBody('{"enabled":false,"enabled":true}'),{status:400,code:'lease_duplicate_key'});
  assert.throws(()=>parseLeaseOwnerIngressBody('{"enabled":false,"enab\\u006ced":true}'),{status:400,code:'lease_duplicate_key'});
  assert.throws(()=>parseLeaseOwnerIngressBody('{"leadDays":[{"a":1}]}'),{status:400});
  assert.throws(()=>parseLeaseOwnerIngressBody('['),{status:400});
  assert.throws(()=>parseLeaseOwnerIngressBody('{"intent":"'+'x'.repeat(4096)+'"}'),{status:413});
});
test('valid flat JSON does not treat string punctuation or array numbers as keys',()=>{
  const body={intent:'literal "x": { }',expectedRevision:null,enabled:true,leadDays:[0,7,30]};
  assert.deepEqual(parseLeaseOwnerIngressBody(JSON.stringify(body)),body);
});
