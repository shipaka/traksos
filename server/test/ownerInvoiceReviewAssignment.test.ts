import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readTochkaDecisionHistory} from '../src/services/tochkaDocumentDecision.ts';
import {readInvoiceReviewAssignment,setInvoiceReviewAssignment,readInvoiceReviewAssignmentQueue} from '../src/services/ownerInvoiceReviewAssignment.ts';

test('invoice assignment shares the decision evidence, preserves source and rejects stale versions',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[client.id]))!;
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,service,zone_id,status) values($1,$1,'electric','spb','searching') returning id",[client.id]))!;
    const make=async(status:string)=>{
      const p=(await t.db.one<{id:string}>("insert into payments(order_id,kind,method,amount,client_fee,total,provider,idempotency_key) values($1,'call_out','card',10000,500,10500,'mock',$2) returning id",[order.id,randomUUID()]))!;
      await t.db.query("insert into tochka_invoice_documents(payment_id,order_id,invoice_number,buyer_inn,total_kopecks,status) values($1,$2,$3,'780000000002',10500,$4)",[p.id,order.id,randomUUID(),status]);
      return p.id;
    };
    const id=await make('needs_review');
    const before=await t.db.one('select * from tochka_invoice_documents where payment_id=$1',[id]);
    const s=await readInvoiceReviewAssignment(t.db,actor,id);
    assert.equal(s.evidenceVersion,(await readTochkaDecisionHistory(t.db,actor,id)).evidenceVersion);
    const input={requestId:randomUUID(),evidenceVersion:s.evidenceVersion!,expectedLastAssignmentId:null,assigneeId:admin.id};
    await assert.rejects(readInvoiceReviewAssignmentQueue(t.db,outsider),{status:403});
    const results=await Promise.all(Array.from({length:4},()=>setInvoiceReviewAssignment(t.db,actor,id,input)));
    assert.equal(results.filter(r=>!r.replayed).length,1);
    assert.deepEqual(await t.db.one('select * from tochka_invoice_documents where payment_id=$1',[id]),before);
    const mine=await readInvoiceReviewAssignmentQueue(t.db,actor);
    assert.equal(mine.items[0].paymentId,id);
    assert.equal(JSON.stringify(mine).includes('780000000002'),false);
    assert.equal(mine.settlementConfirmed,false);
    await make('issued');
    assert.equal((await readInvoiceReviewAssignment(t.db,actor,id)).routing,'admin_queue');
    await assert.rejects(setInvoiceReviewAssignment(t.db,actor,id,{...input,requestId:randomUUID()}),{status:409});
    assert.equal((await setInvoiceReviewAssignment(t.db,actor,id,input)).replayed,true);
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(readInvoiceReviewAssignmentQueue(t.db,actor),{status:403});
  }finally{await t.close();}
});

test('source-first queue reports truncation, even if filtered personal sample is empty',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    for(let i=0;i<2;i++){
      const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,service,zone_id,status) values($1,$1,'electric','spb','searching') returning id",[client.id]))!;
      const p=(await t.db.one<{id:string}>("insert into payments(order_id,kind,method,amount,client_fee,total,provider,idempotency_key) values($1,'call_out','card',10000,500,10500,'mock',$2) returning id",[order.id,randomUUID()]))!;
      await t.db.query("insert into tochka_invoice_documents(payment_id,order_id,invoice_number,buyer_inn,total_kopecks,status) values($1,$2,$3,'780000000002',10500,'sending')",[p.id,order.id,randomUUID()]);
    }
    const mine=await readInvoiceReviewAssignmentQueue(t.db,actor,'mine',1);
    assert.equal(mine.items.length,0);assert.equal(mine.sourceScanTruncated,true);assert.equal(mine.coverage,'partial');
  }finally{await t.close();}
});
