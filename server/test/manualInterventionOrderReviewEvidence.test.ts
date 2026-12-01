import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db,Queryable} from '../src/db/index.ts';
import {readManualInterventionOrderReviewEvidence as read,type OrderReviewEvidenceAuthority,type OrderReviewEvidenceRequest} from '../src/services/manualInterventionOrderReviewEvidence.ts';

const actorId='11111111-1111-4111-8111-111111111111',orderId='22222222-2222-4222-8222-222222222222';
const request:OrderReviewEvidenceRequest={actorId,sessionHash:'a'.repeat(64),authorityEpoch:'epoch1',scope:{scopeId:'owner-global',fromMs:100,toMs:200}};
const row={event_id:'9007199254740993',order_id:orderId,started_ms:'100',occurred_ms:'150',audit_action:'ops.review',review_state:'resolved',resolution_action:null,actor_present:true};
const hidden={coverage:'unavailable',events:[]};
const authority=(overrides:Partial<OrderReviewEvidenceAuthority>={}):OrderReviewEvidenceAuthority=>({
  authorize:async()=>true,stillAuthorized:async()=>true,...overrides
});
function fixture(rows:unknown[]=[row],driver:Db['driver']='pg'){
  const queries:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={
    query:async<T>(sql:string,params?:unknown[])=>{
      queries.push({sql,params});return (sql.includes('from audit_log')?rows:[]) as T[];
    },
    one:async()=>null
  };
  const db:Db={...q,driver,tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,queries};
}
test('real source query projects only explicit review evidence, no recovery or elapsed-time inference',async()=>{
  const {db,queries}=fixture([{...row,note:'not disclosed',actor_id:actorId}]);
  assert.deepEqual(await read(db,request,authority()),{coverage:'partial',events:[{
    source:'orders',operationId:orderId,eventId:'audit:9007199254740993',occurredAtMs:150,reason:'manual_review',result:'unknown',measuredMinutes:null
  }]});
  assert.equal(queries[0]?.sql,'set transaction isolation level repeatable read read only');
  assert.match(queries[2]!.sql,/a\.action in \('ops\.review','order\.resolve'\)/);
  assert.match(queries[2]!.sql,/join orders/);
  assert.doesNotMatch(queries[2]!.sql,/note|a\.data\s+as|select\s+\*/i);
  assert.deepEqual(queries[2]!.params,[new Date(100).toISOString(),new Date(200).toISOString(),2001]);
});
test('empty retained source remains partial, never complete',async()=>{
  assert.deepEqual(await read(fixture([]).db,request,authority()),{coverage:'partial',events:[]});
});
test('invalid request or unsupported driver does not query',async()=>{
  for(const [db,r] of [[fixture('' as unknown as unknown[],'mini').db,request],
    [fixture().db,{...request,sessionHash:'bad'}],[fixture().db,{...request,scope:{...request.scope,toMs:100}}],
    [fixture().db,{...request,scope:{...request.scope,toMs:32*86400000}}]] as const)
    assert.deepEqual(await read(db,r,authority({authorize:async()=>{throw Error('must not authorize');}})),hidden);
});
test('initial authority denial prevents access to audit rows',async()=>{
  const {db,queries}=fixture();
  assert.deepEqual(await read(db,request,authority({authorize:async()=>false})),hidden);
  assert.equal(queries.length,2);
});
test('late authority revocation in snapshot or after transaction hides all evidence',async()=>{
  let checks=0;
  assert.deepEqual(await read(fixture().db,request,authority({authorize:async()=>++checks===1})),hidden);
  assert.deepEqual(await read(fixture().db,request,authority({stillAuthorized:async()=>false})),hidden);
});
test('corrupt identity, event time, actor, state, duplicate or overflow hide all evidence',async()=>{
  for(const rows of [[{...row,event_id:'9223372036854775808'}],[{...row,order_id:'foreign'}],
    [{...row,occurred_ms:'200'}],[{...row,started_ms:'151'}],[{...row,actor_present:false}],
    [{...row,review_state:'unknown'}],[row,row],Array.from({length:2001},()=>row)])
    assert.deepEqual(await read(fixture(rows).db,request,authority()),hidden);
});
test('transaction and live authority exceptions do not leak data or errors',async()=>{
  const db={...fixture().db,tx:async()=>{throw Error('private data');}};
  assert.deepEqual(await read(db,request,authority()),hidden);
  assert.deepEqual(await read(fixture().db,request,authority({stillAuthorized:async()=>{throw Error('private data');}})),hidden);
});

test('explicit admin close and cancel are exceptions, not confirmed recovery or payment',async()=>{
  const rows=[row,{...row,event_id:'9007199254740994',audit_action:'order.resolve',review_state:null,resolution_action:'complete'},
    {...row,event_id:'9007199254740995',audit_action:'order.resolve',review_state:null,resolution_action:'cancel'}];
  const {db,queries}=fixture(rows);
  const result=await read(db,request,authority());
  assert.equal(result.coverage,'partial');
  assert.deepEqual(result.events.map(e=>[e.eventId,e.reason,e.result,e.measuredMinutes]),[
    ['audit:9007199254740993','manual_review','unknown',null],
    ['audit:9007199254740994','exception','unknown',null],
    ['audit:9007199254740995','exception','unknown',null]]);
  assert.doesNotMatch(queries[2]!.sql,/order_events|payments|workAmount|bank/i);
});
test('unknown or conflicting action metadata cannot be classified',async()=>{
  for(const r of [{...row,audit_action:'admin.case_view'},
    {...row,audit_action:'order.resolve',review_state:null,resolution_action:'refund'},
    {...row,audit_action:'order.resolve',review_state:'resolved',resolution_action:'complete'},
    {...row,resolution_action:'cancel'}])
    assert.deepEqual(await read(fixture([r]).db,request,authority()),hidden);
});
test('same canonical audit id across action categories fails closed',async()=>{
  assert.deepEqual(await read(fixture([row,{...row,audit_action:'order.resolve',review_state:null,resolution_action:'complete'}]).db,request,authority()),hidden);
});
