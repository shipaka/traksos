import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {IncomingMessage} from 'node:http';
import {parseContactDriverBody,verifyContactDriverIngress,isContactDriverPath} from '../src/http/orderContactDriverIngress.ts';
function req(method:string,rawHeaders:string[],headers:Record<string,string>){
  return {method,rawHeaders,headers} as unknown as IncomingMessage;
}
test('contact parser accepts flat exact values and escaped string content',()=>{
  const parsed=parseContactDriverBody(' { "action":"propose","expectedRevision":0,"x":"a\\\"b","expiresAt":2000 } ');
  assert.deepEqual({...parsed},{action:'propose',expectedRevision:0,x:'a"b',expiresAt:2000});
  assert.equal(Object.getPrototypeOf(parsed),null);
});
test('reject duplicate decoded keys, nested objects, invalid JSON, prototype names and oversized input',()=>{
  for(const raw of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"x":{}}','{"x":[]}',
    '{"x":01}','{"x":1e999}','{"x":1,}','{"__proto__":1}','{"x":"\\z"}','{}{}',' '.repeat(4097)])
    assert.throws(()=>parseContactDriverBody(raw));
});
test('reject duplicate header, unsupported content, body on GET and oversized declaration',()=>{
  assert.doesNotThrow(()=>verifyContactDriverIngress(req('POST',['Content-Type','application/json'],{'content-type':'application/json'})));
  for(const r of [
    req('GET',['Authorization','x','authorization','y'],{authorization:'x'}),
    req('POST',[],{'content-type':'text/plain'}),req('POST',[],{'content-type':'application/json','content-length':'4097'}),
    req('POST',[],{'content-type':'application/json','content-encoding':'gzip'}),
    req('GET',[],{'content-length':'1'}),req('GET',[],{'transfer-encoding':'chunked'}),
    req('POST',[],{'content-type':'application/json','content-length':'2','transfer-encoding':'chunked'})])
    assert.throws(()=>verifyContactDriverIngress(r));
});
test('ingress path is narrow and leaves unrelated API routes unchanged',()=>{
  assert.equal(isContactDriverPath('/api/orders/abc/contact-driver/'),true);
  assert.equal(isContactDriverPath('/api/me/contact-driver-invitations'),true);
  for(const p of ['/api/orders/abc','/api/orders/abc/photos','/api/me','/api/me/contact-driver-invitations/extra'])
    assert.equal(isContactDriverPath(p),false);
});
