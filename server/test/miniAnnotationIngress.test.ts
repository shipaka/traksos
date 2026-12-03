import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectMiniAnnotationIngress} from '../src/http/miniAnnotationIngress.ts';
import type {MiniAdmissionAction} from '../src/services/miniAnnotationAdmission.ts';

const id='00000000-0000-4000-8000-000000000001';
const root='/api/mini/private-reports/'+id;
const key=['X-Mini-Subscription-Key','a'.repeat(64)];
const post=[...key,'Content-Type','application/json; charset=utf-8','Content-Length','100'];
function setup(){
  let ready=true;let allowed=true;const calls:MiniAdmissionAction[]=[];
  return {calls,disable:()=>{ready=false;},reject:()=>{allowed=false;},
    run:(method:string,rawTarget:string,rawHeaders:string[]=key)=>inspectMiniAnnotationIngress(
      {method,rawTarget,rawHeaders},'192.0.2.1',()=>ready,{
        async admitBeforeBody(action){calls.push(action);return allowed;}
      })};
}
test('only five exact annotation methods map to bounded lanes',async()=>{
  const h=setup();
  for(const [method,path,action,maxBytes] of [
    ['POST',root+'/annotations','append',16384],
    ['GET',root+'/annotations','history',0],
    ['POST',root+'/annotation-photos','upload',900000],
    ['GET',root+'/annotation-photos/'+id,'read',0],
    ['DELETE',root+'/annotation-photos/'+id,'revoke',0],
  ] as const){
    assert.deepEqual(await h.run(method,path,method==='POST'?post:key),{kind:'allow',action,maxBytes});
  }
  assert.deepEqual(h.calls,['append','history','upload','read','revoke']);
});
test('unrelated canonical Mini routes are untouched',async()=>{
  const h=setup();
  for(const p of ['/api/mini/subscription','/api/mini/garage','/api/mini/private-reports',root])
    assert.deepEqual(await h.run('POST',p,[]),{kind:'outside'});
  assert.deepEqual(h.calls,[]);
});
test('wrong method and alternate route spellings are denied',async()=>{
  const h=setup();
  for(const p of [root+'/annotations/',root+'/annotations?x=1',root+'/%61nnotations',root+'/ANNOTATIONS'])
    assert.deepEqual(await h.run('GET',p),{kind:'deny',status:404});
  assert.deepEqual(await h.run('PUT',root+'/annotations'),{kind:'deny',status:404});
  assert.deepEqual(h.calls,[]);
});
test('anonymous exact-route attempts consume network budget before credential syntax',async()=>{
  const h=setup();
  assert.deepEqual(await h.run('GET',root+'/annotations',[]),{kind:'deny',status:404});
  assert.deepEqual(h.calls,['history']);
  h.reject();
  assert.deepEqual(await h.run('GET',root+'/annotations'),{kind:'deny',status:429});
});
test('duplicate critical headers and ambiguous framing never reach body',async()=>{
  const h=setup();
  for(const headers of [[...post,...key],[...post,'content-length','100'],
    [...post,'Transfer-Encoding','chunked'],[...post,'Content-Encoding','gzip'],
    [...post,'Expect','100-continue']]){
    assert.deepEqual(await h.run('POST',root+'/annotations',headers),{kind:'deny',status:400});
  }
  assert.deepEqual(await h.run('GET',root+'/annotations',[...key,'Content-Length','1']),{kind:'deny',status:400});
});
test('body limits, content type and disabled state fail closed',async()=>{
  const h=setup();
  assert.deepEqual(await h.run('POST',root+'/annotations',[...key,'Content-Length','16385','Content-Type','application/json']),{kind:'deny',status:413});
  assert.deepEqual(await h.run('POST',root+'/annotations',[...key,'Content-Length','1','Content-Type','text/plain']),{kind:'deny',status:415});
  h.disable();assert.deepEqual(await h.run('GET',root+'/annotations'),{kind:'deny',status:404});
});
