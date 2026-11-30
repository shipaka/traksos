import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probeExternalTechnical, advanceExternalState, initialExternalState, type ExternalObservation } from '../src/ops/externalTechnicalProbe.ts';

const origin='https://monitor-target.example';
const html=()=>new Response('<html></html>',{headers:{'content-type':'text/html; charset=utf-8'}});
const health=(db=true,sandbox=false)=>new Response(JSON.stringify({ok:true,db,sandbox}),{headers:{'content-type':'application/json'}});
const healthy:typeof fetch=async url=>String(url).endsWith('/api/health')?health():html();

test('public HTML and API/DB checked separately without credentials or redirects',async()=>{
  const calls:string[]=[];
  const fake:typeof fetch=async(url,options)=>{
    calls.push(String(url));
    assert.equal(options?.redirect,'manual');
    assert.equal(options?.method,'GET');
    assert.equal(options?.cache,'no-store');
    return healthy(url,options);
  };
  assert.deepEqual(await probeExternalTechnical(origin,100,fake,()=>1000),
    {atMs:1000,web:'available',api:'available',database:'available'});
  assert.deepEqual(calls.sort(),[origin+'/',origin+'/api/health']);
});
test('database false, redirect, and sandbox response are never global healthy',async()=>{
  const dbDown:typeof fetch=async url=>String(url).endsWith('/api/health')?health(false):html();
  assert.equal((await probeExternalTechnical(origin,100,dbDown)).database,'unavailable');
  const redirect:typeof fetch=async()=>new Response(null,{status:302,headers:{location:'https://other.example'}});
  assert.deepEqual(await probeExternalTechnical(origin,100,redirect,()=>1000),
    {atMs:1000,web:'http_error',api:'http_error',database:'unknown'});
  const sandbox:typeof fetch=async url=>String(url).endsWith('/api/health')?health(true,true):html();
  assert.equal((await probeExternalTechnical(origin,100,sandbox)).api,'invalid_response');
});
test('invalid content, oversized response and network failure stay distinguishable',async()=>{
  const big:typeof fetch=async url=>String(url).endsWith('/api/health')
    ?new Response('x'.repeat(4097),{headers:{'content-type':'application/json'}}):html();
  assert.equal((await probeExternalTechnical(origin,100,big)).api,'invalid_response');
  const network:typeof fetch=async()=>{throw new Error('private network details');};
  assert.deepEqual(await probeExternalTechnical(origin,100,network,()=>1),
    {atMs:1,web:'network_error',api:'network_error',database:'unknown'});
  const wrong:typeof fetch=async()=>new Response('{}',{headers:{'content-type':'application/json'}});
  const result=await probeExternalTechnical(origin,100,wrong);
  assert.equal(result.web,'invalid_response');
  assert.equal(result.api,'invalid_response');
});
test('abort reaches transport on timeout and reports no database knowledge',async()=>{
  const slow:typeof fetch=async(_url,opts)=>new Promise<Response>((_,reject)=>{
    opts?.signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
  });
  assert.deepEqual(await probeExternalTechnical(origin,10,slow,()=>1000),
    {atMs:1000,web:'timeout',api:'timeout',database:'unknown'});
});
test('explicit origin and timeout validation prevents accidental alternate targets',async()=>{
  for(const value of ['http://monitor-target.example','https://user:pass@monitor-target.example','https://monitor-target.example/path','https://monitor-target.example/?a=1'])
    await assert.rejects(probeExternalTechnical(value,100,healthy),RangeError);
  await assert.rejects(probeExternalTechnical(origin,0,healthy),RangeError);
});
test('external alarm requires consecutive failures and observed recovery, gaps reset streaks',()=>{
  let state=initialExternalState();
  const policy={failureCount:2,recoveryCount:2,maxGapMs:1000};
  function step(atMs:number,ok:boolean){
    const obs:ExternalObservation={atMs,web:'available',api:ok?'available':'timeout',database:ok?'available':'unknown'};
    const r=advanceExternalState(state,obs,policy);state=r.state;return r.event;
  }
  assert.equal(step(1000,false),null);
  assert.equal(step(3000,false),null);
  assert.equal(step(4000,false),'opened');
  assert.equal(step(4000,true),null);
  assert.equal(step(5000,true),null);
  assert.equal(step(7000,true),null);
  assert.equal(state.active,true);
  assert.equal(step(8000,true),'recovered');
  assert.equal(step(9000,true),null);
});
