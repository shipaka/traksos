import {test} from 'node:test';
import assert from 'node:assert/strict';
import {consultTariffOriginAllowed,createConsultTariffSecurePost} from '../../web/src/screens/consultTariffSecurePost.ts';
const origin='https://example.test',path='/api/admin/consult/tariff/confirm';
function fixture(){
  let token='A'.repeat(43),sandbox=false,base=origin,redirected=false,after=()=>{};
  const calls:{url:string;init:RequestInit}[]=[];
  const post=createConsultTariffSecurePost({origin:()=>origin,apiBase:()=>base,sandbox:()=>sandbox,token:()=>token,
    async fetch(url,init){calls.push({url,init});after();return {ok:true,redirected,json:async()=>({kind:'confirmation'})} as Response;}});
  return {post,calls,change:()=>{token='B'.repeat(43);},redirect:()=>{redirected=true;},after:(f:()=>void)=>{after=f;},sandbox:()=>{sandbox=true;},base:(v:string)=>{base=v;}};
}
test('secure origin rejects HTTP, cross-origin, credential URLs, non-root paths and sandbox',()=>{
  assert.equal(consultTariffOriginAllowed(origin,origin,false),true);
  for(const url of ['http://example.test','https://foreign.test','https://u:p@example.test','https://example.test/api','https://example.test/?x=1'])assert.equal(consultTariffOriginAllowed(origin,url,false),false);
  assert.equal(consultTariffOriginAllowed(origin,origin,true),false);
});
test('fixed path, no cookie, redirect or cache; arbitrary path never sent',async()=>{
  const f=fixture();assert.equal(await f.post('/other',{}),null);
  assert.deepEqual(await f.post(path,{password:'synthetic'}),{kind:'confirmation'});assert.equal(f.calls.length,1);
  const {url,init}=f.calls[0];assert.equal(url,origin+path);assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
});
test('scope change, redirect response and sandbox fail closed',async()=>{
  const f=fixture();f.after(f.change);assert.equal(await f.post(path,{}),null);
  const g=fixture();g.redirect();assert.equal(await g.post(path,{}),null);
  const h=fixture();h.sandbox();assert.equal(await h.post(path,{}),null);assert.equal(h.calls.length,0);
});
