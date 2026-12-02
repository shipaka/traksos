import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db,Queryable} from '../src/db/index.ts';
import {readManualInterventionInvoiceEvidence as read,type InvoiceEvidenceAuthority} from '../src/services/manualInterventionInvoiceEvidence.ts';
import type {OrderReviewEvidenceRequest} from '../src/services/manualInterventionOrderReviewEvidence.ts';
const payment='11111111-1111-4111-8111-111111111111',refund='22222222-2222-4222-8222-222222222222';
const request:OrderReviewEvidenceRequest={actorId:'33333333-3333-4333-8333-333333333333',sessionHash:'a'.repeat(64),authorityEpoch:'epoch1',scope:{scopeId:'owner-global',fromMs:100,toMs:200}};
const paid={event_id:'9007199254740993',payment_id:payment,started_ms:'100',occurred_ms:'150',
  action:'invoice.paid',method:'invoice',refund_id:null,matched_refund_id:null,actor_present:true};
const returned={...paid,event_id:'9007199254740994',action:'payment.invoice_refund_confirmed',refund_id:refund,matched_refund_id:refund};
const hidden={coverage:'unavailable',events:[]};
const authority=(overrides:Partial<InvoiceEvidenceAuthority>={}):InvoiceEvidenceAuthority=>({
  authorizeInvoiceEvidence:async()=>true,stillAuthorizedInvoiceEvidence:async()=>true,...overrides
});
function fixture(rows:unknown[]=[paid,returned],driver:Db['driver']='pg'){
  const queries:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={
    query:async<T>(sql:string,params?:unknown[])=>{
      queries.push({sql,params});return (sql.includes('from audit_log')?rows:[]) as T[];
    },one:async()=>null
  };
  const db:Db={...q,driver,tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,queries};
}
test('invoice payment and refund attestation retain distinct exact audit IDs without financial inference',async()=>{
  const {db,queries}=fixture([{...paid,amount:500,actor_id:request.actorId},{...returned,transferReference:'private'}]);
  assert.deepEqual(await read(db,request,authority()),{coverage:'partial',events:[paid,returned].map(r=>({
    source:'payments',operationId:payment,eventId:'audit:'+r.event_id,occurredAtMs:150,reason:'manual_review',result:'unknown',measuredMinutes:null
  }))});
  assert.equal(queries[0]?.sql,'set transaction isolation level repeatable read read only');
  assert.match(queries[2]!.sql,/join payment_refund_requests/);
  assert.match(queries[2]!.sql,/f\.payment_id=p\.id/);
  assert.doesNotMatch(queries[2]!.sql,/amount|transferReference|ledger_entries|order_events|select\s+\*/i);
  assert.deepEqual(queries[2]!.params,[new Date(100).toISOString(),new Date(200).toISOString(),2001]);
});
test('empty source is partial; no invented eligible operation denominator',async()=>{
  assert.deepEqual(await read(fixture([]).db,request,authority()),{coverage:'partial',events:[]});
});
test('non-PG and invalid request denied before query',async()=>{
  for(const [db,r] of [[fixture([],'mini').db,request],[fixture().db,{...request,sessionHash:'bad'}],
    [fixture().db,{...request,scope:{...request.scope,toMs:100}}],
    [fixture().db,{...request,scope:{...request.scope,toMs:32*86400000}}]] as const)
    assert.deepEqual(await read(db,r,authority({authorizeInvoiceEvidence:async()=>{throw Error('must not authorize');}})),hidden);
});
test('financial permission denied before audit query',async()=>{
  const {db,queries}=fixture();
  assert.deepEqual(await read(db,request,authority({authorizeInvoiceEvidence:async()=>false})),hidden);
  assert.equal(queries.length,2);
});
test('revocation within or after snapshot hides all evidence',async()=>{
  let checks=0;
  assert.deepEqual(await read(fixture().db,request,authority({authorizeInvoiceEvidence:async()=>++checks===1})),hidden);
  assert.deepEqual(await read(fixture().db,request,authority({stillAuthorizedInvoiceEvidence:async()=>false})),hidden);
});
test('invalid methods, identities, times, actions and missing linked refund fail closed',async()=>{
  for(const row of [{...paid,method:'card'},{...paid,payment_id:'bad'},{...paid,actor_present:false},
    {...paid,occurred_ms:'200'},{...paid,event_id:'9223372036854775808'},
    {...returned,matched_refund_id:null},{...returned,matched_refund_id:payment},
    {...returned,action:'payment.refund'},{...paid,refund_id:refund}])
    assert.deepEqual(await read(fixture([row]).db,request,authority()),hidden);
});
test('duplicate audit or canonical attestation and overflow are unavailable, not truncated',async()=>{
  for(const rows of [[paid,paid],[paid,{...paid,event_id:'9007199254740995'}],
    [returned,{...returned,event_id:'9007199254740995'}],Array.from({length:2001},()=>paid)])
    assert.deepEqual(await read(fixture(rows).db,request,authority()),hidden);
});
test('transaction and policy exceptions do not leak private details',async()=>{
  const db={...fixture().db,tx:async()=>{throw Error('private');}};
  assert.deepEqual(await read(db,request,authority()),hidden);
  assert.deepEqual(await read(fixture().db,request,authority({stillAuthorizedInvoiceEvidence:async()=>{throw Error('private');}})),hidden);
});
