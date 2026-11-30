import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
const path='/api/admin/tochka-document-review';

test('invoice review decision is an append-only observation with exact retry, stale checks and no financial action',{timeout:60000},async()=>{
  const t=await setup({tochkaDocumentReviewEnabled:true});
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79996669991');
    const worker=await t.login('+79996669992','master');
    const order=await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,performer_id,service,zone_id,status) values ($1,$1,$2,'electric','spb','completed') returning id",[customer.id,worker.id]);
    assert.ok(order);
    const payment=await t.db.one<{id:string}>(
      "insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key) values ($1,'work','invoice',1000000,50000,1050000,'pending','invoice',$2) returning id",[order.id,'decision-test-'+order.id]);
    assert.ok(payment);
    await t.db.query("insert into tochka_invoice_documents(payment_id,order_id,invoice_number,buyer_inn,total_kopecks,status,created_by) values ($1,$2,$3,'7701234567',1050000,'needs_review',$4)",[payment.id,order.id,'TS-'+payment.id,admin.id]);
    const url=path+'/'+payment.id;
    assert.equal((await t.api('GET',url+'/history',undefined,customer.token)).status,403);
    const first=ok(await t.api('GET',url+'/history',undefined,admin.token));
    assert.deepEqual(first.reasons,['issuance_unknown']);
    assert.equal(first.latestDecisionId,null);
    assert.equal(JSON.stringify(first).includes('7701234567'),false);
    const input={requestId:randomUUID(),evidenceVersion:first.evidenceVersion,expectedLastDecisionId:null,decision:'investigate'};
    assert.equal((await t.api('POST',url+'/decision',input,customer.token)).status,403);
    const results=await Promise.all(Array.from({length:6},()=>t.api('POST',url+'/decision',input,admin.token)));
    assert.ok(results.every(r=>r.status===200),JSON.stringify(results));
    assert.equal(results.filter(r=>!r.body.replayed).length,1);
    assert.equal(new Set(results.map(r=>r.body.decision.id)).size,1);
    assert.equal((await t.api('POST',url+'/decision',{...input,decision:'escalate_bank'},admin.token)).status,409);
    assert.equal((await t.api('POST',url+'/decision',{...input,requestId:randomUUID()},admin.token)).body.error,'review_history_changed');
    const history=ok(await t.api('GET',url+'/history?limit=1',undefined,admin.token));
    assert.equal(history.history.length,1);
    const next={...input,requestId:randomUUID(),expectedLastDecisionId:history.latestDecisionId,decision:'escalate_bank'};
    await t.db.query("update tochka_invoice_documents set updated_at=updated_at+interval '1 second' where payment_id=$1",[payment.id]);
    assert.equal((await t.api('POST',url+'/decision',next,admin.token)).body.error,'review_evidence_changed');
    const fresh=ok(await t.api('GET',url+'/history',undefined,admin.token));
    ok(await t.api('POST',url+'/decision',{...next,evidenceVersion:fresh.evidenceVersion},admin.token));
    const latest=ok(await t.api('GET',url+'/history?limit=1',undefined,admin.token));
    assert.equal(latest.historyTruncated,true);
    assert.equal(latest.history[0].decision,'escalate_bank');
    assert.equal(latest.automaticResolution,false);
    assert.equal((await t.db.one<{status:string}>('select status from payments where id=$1',[payment.id]))?.status,'pending');
    assert.equal((await t.db.one<{status:string}>('select status from tochka_invoice_documents where payment_id=$1',[payment.id]))?.status,'needs_review');
    assert.equal((await t.db.query('select id from ledger_entries where payment_id=$1',[payment.id])).length,0);
    assert.equal((await t.db.query("select id from audit_log where action='tochka.invoice.review_observation.v1' and target=$1",[payment.id])).length,2);
  }finally{await t.close();}
});

test('disabled review never exposes history or accepts a decision',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const url=path+'/'+randomUUID();
    assert.equal((await t.api('GET',url+'/history',undefined,admin.token)).status,403);
    assert.equal((await t.api('POST',url+'/decision',{},admin.token)).status,403);
  }finally{await t.close();}
});
