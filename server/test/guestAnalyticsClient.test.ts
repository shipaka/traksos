import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createGuestAnalytics} from '../../web/src/guestAnalytics.ts';

function fixture(){
  let eligible=true,now=1000,failEvents=false,failRevoke=false;
  const calls:{action:string;body:any}[]=[];
  const sessionId=randomUUID();
  const client=createGuestAnalytics({
    eligible:()=>eligible,now:()=>now,randomId:randomUUID,
    post:async(action,body)=>{
      calls.push({action,body});
      if(action==='consent')return {sessionId,expiresAt:new Date(now+1000).toISOString(),policyRevision:'v1'};
      if(action==='events'){if(failEvents)throw Error('offline');return {status:'stored'};}
      if(failRevoke)throw Error('offline');
      return {ok:true};
    },
  });
  return {client,calls,sessionId,setEligible:(v:boolean)=>{eligible=v;},advance:()=>{now+=2000;},failEvents:(v:boolean)=>{failEvents=v;},failRevoke:(v:boolean)=>{failRevoke=v;}};
}
test('guest client sends no traffic before explicit consent or after eligibility/expiry ends',async()=>{
  const f=fixture();
  assert.equal(f.client.newChain(),null);
  assert.equal(f.client.observe('electric','click',randomUUID()),false);
  assert.equal(await f.client.flush(),false);
  assert.equal(f.calls.length,0);
  f.setEligible(false);
  assert.equal(await f.client.consent('v1'),false);
  assert.equal(f.calls.length,0);
  f.setEligible(true);
  assert.equal(await f.client.consent('v1'),true);
  const chain=f.client.newChain()!;
  assert.ok(chain);
  assert.equal(f.client.observe('electric','click',chain),true);
  assert.equal(await f.client.flush(),true);
  assert.deepEqual(Object.keys(f.calls[1].body.events[0]).sort(),['chainId','eventId','kind','serviceId']);
  f.advance();
  assert.equal(f.client.observe('electric','view',chain),false);
  assert.equal(await f.client.flush(),false);
  assert.equal(await f.client.stop(),true);
  assert.equal(f.calls.at(-1)?.action,'revoke');
});
test('failed batch retries identical event identifiers; failed revoke remains retryable',async()=>{
  const f=fixture();
  assert.equal(await f.client.consent('v1'),true);
  const chain=f.client.newChain()!;
  for(let i=0;i<21;i++)assert.equal(f.client.observe('tow','click',chain),true);
  f.failEvents(true);
  assert.equal(await f.client.flush(),false);
  f.failEvents(false);
  assert.equal(await f.client.flush(),true);
  assert.deepEqual(f.calls[1].body,f.calls[2].body);
  assert.equal(f.calls[2].body.events.length,20);
  assert.equal(await f.client.flush(),true);
  assert.equal(f.calls[3].body.events.length,1);
  f.failRevoke(true);
  assert.equal(await f.client.stop(),false);
  assert.equal(f.client.newChain(),null);
  f.failRevoke(false);
  assert.equal(await f.client.stop(),true);
  assert.deepEqual(f.calls.at(-1)?.body,{sessionId:f.sessionId});
});
test('late consent response after stop is revoked instead of enabling collection',async()=>{
  const sessionId=randomUUID(),calls:string[]=[];
  let resolve!:(v:unknown)=>void;
  const answer=new Promise<unknown>(r=>{resolve=r;});
  const client=createGuestAnalytics({eligible:()=>true,now:()=>1000,randomId:randomUUID,
    post:async(action)=>{calls.push(action);return action==='consent'?answer:{ok:true};}});
  const start=client.consent('v1');
  await Promise.resolve();
  assert.deepEqual(calls,['consent']);
  await client.stop();
  resolve({sessionId,expiresAt:new Date(5000).toISOString(),policyRevision:'v1'});
  assert.equal(await start,false);
  assert.deepEqual(calls,['consent','revoke']);
  assert.equal(client.newChain(),null);
});
