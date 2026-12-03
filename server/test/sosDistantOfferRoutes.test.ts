import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,type AuthedCtx} from '../src/http/router.ts';
import {registerSosDistantOfferRoutes} from '../src/http/sosDistantOfferRoutes.ts';
import type {SosDistantOfferStore} from '../src/services/sosDistantOfferStore.ts';

const listPath='/api/orders/order-fixture/distant-offers';
const decisionPath=listPath+'/decision';
test('disabled registrar exposes neither list nor decision nor publish',()=>{
  const router=new Router();
  registerSosDistantOfferRoutes(router);
  assert.equal(router.match('GET',listPath),null);
  assert.equal(router.match('POST',decisionPath),null);
  assert.equal(router.match('POST',listPath),null);
});
test('enabled routes use authenticated identity and only exact order path',async()=>{
  const calls:unknown[][]=[];
  const store={list:async(...args:unknown[])=>{calls.push(args);return {offers:[]};},
    decide:async(...args:unknown[])=>{calls.push(args);return {kind:'accepted_intent'};}} as unknown as SosDistantOfferStore;
  const router=new Router();
  registerSosDistantOfferRoutes(router,{enabled:true,store});
  const get=router.match('GET',listPath),post=router.match('POST',decisionPath);
  assert.ok(get&&post);
  assert.equal(get.route.auth,true);
  assert.equal(post.route.auth,true);
  const ctx={params:{orderId:'order-fixture'},user:{id:'session-owner'},query:new URLSearchParams(),
    body:{fixture:true},rawBody:'{"fixture":true}',headers:{'content-type':'application/json'}} as unknown as AuthedCtx;
  await get.route.handler(ctx);
  await post.route.handler(ctx);
  assert.deepEqual(calls,[['session-owner','order-fixture'],['session-owner','order-fixture',{fixture:true}]]);
  await assert.rejects(async()=>post.route.handler({...ctx,query:new URLSearchParams('actorId=other')}),{status:400});
  await assert.rejects(async()=>post.route.handler({...ctx,rawBody:'x'.repeat(4097)}),{status:400});
  await assert.rejects(async()=>post.route.handler({...ctx,headers:{'content-type':'text/plain'}}),{status:400});
  assert.equal(calls.length,2);
  assert.equal(router.match('POST',listPath),null);
});
