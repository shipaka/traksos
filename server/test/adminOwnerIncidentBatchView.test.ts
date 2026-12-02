import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeIncidentBatch,decodeBatchReceipt,incidentBatchGrant,IncidentBatchCoordinator,sameBatchInput,type BatchInput,type BatchDependencies} from '../../web/src/screens/adminOwnerIncidentBatchView.ts';
const actorId='11111111-1111-1111-1111-111111111111',id='22222222-2222-2222-2222-222222222222',id2='33333333-3333-3333-3333-333333333333';
const grant={actorId,generation:'g1'},next={correlationId:id,consumedAtMs:1000};
const input={requestId:id,limit:5,cursor:null};
const counts={notified:1,alreadyNotified:1,notDue:3,stale:0,unavailable:0,uncertain:0};
const partial={status:'partial',observed:5,counts,next,scanExhausted:false};
const done={status:'complete_page',observed:0,counts:{...counts,notified:0,alreadyNotified:0,notDue:0},next:null,scanExhausted:true};
function fixture(overrides:Partial<BatchDependencies>={}){
  const sent:BatchInput[]=[],cleared:BatchInput[]=[],reserved:BatchInput[]=[],receipts:BatchInput[]=[];
  let pending:BatchInput|null=null,ids=0;
  const deps:BatchDependencies={isCurrent:()=>true,newRequestId:()=>++ids===1?id:id2,
    reserve:async(_g,i)=>{reserved.push(i);if(pending)return false;pending=i;return true;},
    pending:async()=>pending,clear:async(_g,i)=>{if(!pending||!sameBatchInput(i,pending))return false;cleared.push(i);pending=null;return true;},
    send:async(_g,i)=>{sent.push(i);return sent.length===1?partial:done;},
    receipt:async(_g,i)=>{receipts.push(i);return {status:'confirmed',requestId:i.requestId,page:partial};},...overrides};
  return {c:new IncidentBatchCoordinator(grant,deps),deps,sent,cleared,reserved,receipts};
}
test('exact explicit parent grant only',()=>{
  assert.deepEqual(incidentBatchGrant(grant,actorId),grant);
  for(const g of [{...grant,actorId:id},{...grant,token:'secret'},{...grant,generation:''},null])assert.equal(incidentBatchGrant(g,actorId),null);
});
test('closed DTO rejects extra fields, inconsistent counts and nonadvancing cursors',()=>{
  assert.deepEqual(decodeIncidentBatch(partial,input),partial);
  assert.deepEqual(decodeIncidentBatch(done,input),done);
  for(const v of [{...partial,secret:'x'},{...partial,observed:4},{...partial,counts:{...counts,notified:-1}},
    {...partial,next:null},{...partial,status:'complete_page'},{...partial,scanExhausted:true},{...done,status:'partial'}])assert.throws(()=>decodeIncidentBatch(v,input));
  assert.throws(()=>decodeIncidentBatch(partial,{...input,cursor:next}));
});
test('receipt binds exact request and known page only',()=>{
  assert.deepEqual(decodeBatchReceipt({status:'confirmed',requestId:id,page:partial},input),{status:'confirmed',page:partial});
  for(const v of [{status:'confirmed',requestId:id2,page:partial},{status:'confirmed',requestId:id,page:{...partial,counts:{...counts,notified:0,uncertain:1}}},
    {status:'unconfirmed',page:partial},{status:'confirmed',requestId:id,page:partial,digest:'x'}])assert.throws(()=>decodeBatchReceipt(v,input));
});
test('each page persists exact new ID before one explicit send',async()=>{
  const f=fixture();
  assert.equal((await f.c.dispatch(false,5)).status,'ready');assert.equal(f.sent.length,0);
  assert.equal((await f.c.dispatch(true,5)).status,'ready');assert.deepEqual(f.reserved[0],input);assert.deepEqual(f.sent[0],input);
  assert.equal((await f.c.dispatch(true,10)).status,'done');assert.deepEqual(f.sent[1],{requestId:id2,limit:10,cursor:next});
  await f.c.dispatch(true,5);assert.equal(f.sent.length,2);
});
test('single flight prevents second click during reservation',async()=>{
  let release!:(v:boolean)=>void;
  const f=fixture({reserve:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.c.dispatch(true,5);assert.equal((await f.c.dispatch(true,5)).status,'busy');release(false);await pending;
  assert.equal(f.sent.length,0);
});
test('known pre-send invalidation clears local reservation, not server state',async()=>{
  let live=true,cleared=0,sent=0;
  const f=fixture({isCurrent:()=>live,reserve:async()=>{live=false;return true;},clear:async()=>{cleared++;return true;},send:async()=>{sent++;return partial;}});
  assert.equal((await f.c.dispatch(true,5)).status,'blocked');assert.equal(cleared,1);assert.equal(sent,0);
});
test('unknown or malformed responses keep pending; manual receipt never sends again',async()=>{
  for(const response of [{status:'uncertain'},{status:'unavailable'},{bad:true}]){
    let sends=0;const f=fixture({send:async()=>{sends++;return response;}});
    assert.equal((await f.c.dispatch(true,5)).status,'blocked');assert.equal(f.cleared.length,0);
    await f.c.dispatch(true,5);assert.equal(sends,1);
    assert.equal((await f.c.recover()).status,'ready');assert.deepEqual(f.receipts,[input]);assert.equal(sends,1);
  }
});
test('unconfirmed receipt retains pending across new coordinator and generation',async()=>{
  const f=fixture({send:async()=>{throw Error('network');},receipt:async()=>({status:'unconfirmed'})});
  await f.c.dispatch(true,5);assert.equal((await f.c.recover()).status,'blocked');
  const second=new IncidentBatchCoordinator({...grant,generation:'g2'},f.deps);
  assert.equal((await second.dispatch(true,5)).status,'blocked');assert.equal((await second.recover()).status,'blocked');assert.equal(f.cleared.length,0);
});
test('late response after invalidation cannot clear or disclose pending',async()=>{
  let release!:(v:unknown)=>void;
  const f=fixture({send:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.c.dispatch(true,5);await Promise.resolve();f.c.invalidate();release(partial);
  assert.deepEqual(await pending,{status:'blocked',page:null});assert.equal(f.cleared.length,0);
});
test('confirmed receipt recovery cannot advance until exact clear succeeds',async()=>{
  const f=fixture({send:async()=>({status:'uncertain'}),clear:async()=>false});
  await f.c.dispatch(true,5);assert.equal((await f.c.recover()).status,'blocked');assert.equal(f.receipts.length,1);
});
test('not dispatched receipt ends scan without restarting',async()=>{
  const f=fixture({send:async()=>({status:'uncertain'}),receipt:async()=>({status:'not_dispatched'})});
  await f.c.dispatch(true,5);assert.deepEqual(await f.c.recover(),{status:'done',page:null});assert.equal(f.cleared.length,1);
});
test('root observer receives terminal state after remount',async()=>{
  let release!:(v:unknown)=>void;
  const f=fixture({send:()=>new Promise(resolve=>{release=resolve;})});
  const pending=f.c.dispatch(true,5);await Promise.resolve();
  const states:string[]=[];const off=f.c.subscribe(()=>states.push(f.c.snapshot().status));
  assert.equal(f.c.snapshot().status,'busy');release(partial);await pending;off();assert.deepEqual(states,['ready']);
});
