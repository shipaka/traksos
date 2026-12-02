import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeIncidentBatch,incidentBatchGrant,IncidentBatchCoordinator,type BatchDependencies} from '../../web/src/screens/adminOwnerIncidentBatchView.ts';
const actorId='11111111-1111-1111-1111-111111111111',id='22222222-2222-2222-2222-222222222222';
const grant={actorId,generation:'g1'};
const next={correlationId:id,consumedAtMs:1000};
const input={limit:5,cursor:null};
const counts={notified:1,alreadyNotified:1,notDue:3,stale:0,unavailable:0,uncertain:0};
const partial={status:'partial',observed:5,counts,next,scanExhausted:false};
const done={status:'complete_page',observed:0,counts:{...counts,notified:0,alreadyNotified:0,notDue:0},next:null,scanExhausted:true};
function fixture(overrides:Partial<BatchDependencies>={}){
  const sent:unknown[]=[],settled:unknown[]=[],reserved:unknown[]=[];
  const deps:BatchDependencies={isCurrent:()=>true,reserve:async(g,i)=>{reserved.push([g,i]);return {id:'r1'};},
    settle:async(r,v)=>{settled.push([r,v]);return true;},send:async(g,i)=>{sent.push([g,i]);return sent.length===1?partial:done;},...overrides};
  return {c:new IncidentBatchCoordinator(grant,deps),sent,settled,reserved};
}
test('exact explicit parent grant only',()=>{
  assert.deepEqual(incidentBatchGrant(grant,actorId),grant);
  for(const g of [{...grant,actorId:id},{...grant,token:'secret'},{...grant,generation:''},null])assert.equal(incidentBatchGrant(g,actorId),null);
});
test('closed DTO rejects extra fields, inconsistent counts and nonadvancing cursors',()=>{
  assert.deepEqual(decodeIncidentBatch(partial,input),partial);
  assert.deepEqual(decodeIncidentBatch(done,input),done);
  for(const v of [{...partial,secret:'x'},{...partial,observed:4},{...partial,counts:{...counts,notified:-1}},
    {...partial,next:null},{...partial,status:'complete_page'},{...partial,scanExhausted:true},{...done,status:'partial'}])
    assert.throws(()=>decodeIncidentBatch(v,input));
  assert.throws(()=>decodeIncidentBatch(partial,{limit:5,cursor:next}));
  assert.throws(()=>decodeIncidentBatch({status:'uncertain',counts},input));
});
test('each page requires explicit consent and exact previous cursor; no automatic continuation',async()=>{
  const f=fixture();
  assert.equal((await f.c.dispatch(false,5)).status,'ready');assert.equal(f.sent.length,0);
  assert.equal((await f.c.dispatch(true,5)).status,'ready');assert.equal(f.sent.length,1);
  assert.deepEqual(f.sent[0],[grant,input]);
  assert.equal((await f.c.dispatch(false,5)).status,'ready');
  assert.equal((await f.c.dispatch(true,10)).status,'done');
  assert.deepEqual(f.sent[1],[grant,{limit:10,cursor:next}]);
  await f.c.dispatch(true,5);assert.equal(f.sent.length,2);assert.equal(f.settled.length,2);
});
test('root single flight holds during async reservation and blocks a second click',async()=>{
  let release!:(v:{id:string})=>void;
  const f=fixture({reserve:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.c.dispatch(true,5);
  assert.equal((await f.c.dispatch(true,5)).status,'busy');assert.equal(f.sent.length,0);
  release({id:'r1'});await pending;assert.equal(f.sent.length,1);
});
test('revocation before dispatch settles only known not-dispatched reservation',async()=>{
  let live=true;
  const f=fixture({isCurrent:()=>live,reserve:async()=>{live=false;return {id:'r1'};}});
  assert.equal((await f.c.dispatch(true,5)).status,'blocked');
  assert.equal(f.sent.length,0);assert.deepEqual(f.settled,[[{id:'r1'},{status:'not_dispatched'}]]);
});
test('unknown, unavailable, malformed and partial uncertain responses retain reservation',async()=>{
  for(const response of [{status:'uncertain'},{status:'unavailable'},{bad:true},
    {...partial,counts:{...counts,notified:0,uncertain:1}}]){
    const f=fixture({send:async()=>response});
    assert.equal((await f.c.dispatch(true,5)).status,'blocked');
    assert.equal(f.settled.length,0);await f.c.dispatch(true,5);assert.equal(f.reserved.length,1);
  }
  const f=fixture({send:async()=>{throw Error('network');}});
  assert.equal((await f.c.dispatch(true,5)).status,'blocked');assert.equal(f.settled.length,0);
});
test('late response after invalidation cannot disclose or settle unknown dispatch',async()=>{
  let release!:(v:unknown)=>void;
  const f=fixture({send:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.c.dispatch(true,5);await Promise.resolve();
  f.c.invalidate();release(partial);
  assert.deepEqual(await pending,{status:'blocked',page:null});assert.equal(f.settled.length,0);
});
test('durable reservation denial and failed settlement prevent any next page',async()=>{
  const denied=fixture({reserve:async()=>null});
  assert.equal((await denied.c.dispatch(true,5)).status,'blocked');assert.equal(denied.sent.length,0);
  const failed=fixture({settle:async()=>false});
  assert.equal((await failed.c.dispatch(true,5)).status,'blocked');assert.equal(failed.sent.length,1);
  await failed.c.dispatch(true,5);assert.equal(failed.sent.length,1);
});

test('remounted observer receives terminal state of root-owned flight',async()=>{
  let release!:(v:unknown)=>void;
  const f=fixture({send:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.c.dispatch(true,5);await Promise.resolve();
  const states:string[]=[];const off=f.c.subscribe(()=>states.push(f.c.snapshot().status));
  assert.equal(f.c.snapshot().status,'busy');release(partial);await pending;off();
  assert.deepEqual(states,['ready']);assert.equal(f.sent.length,0);
});
