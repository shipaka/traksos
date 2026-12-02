import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createConsultSpecialtyReviewPost} from '../../web/src/screens/consultSpecialtyReviewTransport.ts';
const origin='https://example.test',token=Buffer.alloc(32,7).toString('base64url');
function fixture(){
  let count=0,current=token,active=true,base=origin,sandbox=false,raw='{"kind":"quote"}';
  const post=createConsultSpecialtyReviewPost({origin:()=>origin,apiBase:()=>base,sandbox:()=>sandbox,token:()=>current,active:()=>active,
    async fetch(url,init){count++;assert.equal(url,origin+'/api/consult/specialty/quote');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
      assert.equal(init.cache,'no-store');assert.equal((init.headers as Record<string,string>).authorization,'Bearer '+token);
      return new Response(raw,{headers:{'content-type':'application/json'}});}});
  return {post,get count(){return count;},remote:()=>{base='https://other.test';},sandbox:()=>{sandbox=true;},raw:(s:string)=>{raw=s;},off:()=>{active=false;}};
}
test('only fixed review paths and bounded request are sent',async()=>{
  const f=fixture();
  for(const path of ['/api/orders','/api/consult/specialty/consent','/api/consult/specialty/quote?x=1'])assert.equal(await f.post(path,{}),null);
  assert.equal(await f.post('/api/consult/specialty/quote',{x:'a'.repeat(2048)}),null);
  assert.equal(f.count,0);assert.deepEqual(await f.post('/api/consult/specialty/quote',{}),{kind:'quote'});
});
test('remote, sandbox or inactive session cannot send',async()=>{
  for(const mode of ['remote','sandbox','off'] as const){const f=fixture();f[mode]();assert.equal(await f.post('/api/consult/specialty/quote',{}),null);assert.equal(f.count,0);}
});
test('malformed or oversized response never surfaces payload',async()=>{
  const f=fixture();f.raw('{');assert.equal(await f.post('/api/consult/specialty/quote',{}),null);
  f.raw(JSON.stringify({x:'a'.repeat(16384)}));assert.equal(await f.post('/api/consult/specialty/quote',{}),null);
});
test('aborted external signal cannot dispatch',async()=>{
  const f=fixture(),abort=new AbortController();abort.abort();
  assert.equal(await f.post('/api/consult/specialty/quote',{},abort.signal),null);assert.equal(f.count,0);
});
