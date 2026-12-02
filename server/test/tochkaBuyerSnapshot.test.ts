import test from 'node:test';
import assert from 'node:assert/strict';
import { captureTochkaBuyer, sameTochkaBuyerSnapshot } from '../src/payments/tochkaBuyerSnapshot.ts';
import { TochkaInvoiceWorkflow } from '../src/payments/tochkaInvoiceWorkflow.ts';
import { TochkaInvoiceClient } from '../src/payments/tochkaInvoices.ts';
import { readTochkaCounterpartyReview } from '../src/services/tochkaCounterpartyReview.ts';
import type { AuthUser } from '../src/http/router.ts';
import { setup } from './helpers.ts';
import { config } from '../src/config.ts';

const buyer = {type:'company' as const,taxCode:'7701234567',secondSideName:'ООО Тест',
  kpp:'770101001',accountId:'12345678901234567890/123456789'};
test('exact canonical snapshot preserves submitted fields and distinguishes changed VAT or buyer',()=>{
  const snap=captureTochkaBuyer(buyer,'without_nds','nds_22',50000);
  assert.equal(sameTochkaBuyerSnapshot({...snap,buyer:{...buyer}},snap),true);
  assert.equal(sameTochkaBuyerSnapshot({...snap,serviceVat:'nds_7'},snap),false);
  assert.equal(sameTochkaBuyerSnapshot({...snap,buyer:{...buyer,kpp:'770101002'}},snap),false);
  assert.throws(()=>captureTochkaBuyer({...buyer,taxCode:'123456789012'},'without_nds','nds_22',50000));
});

async function fixture(t:Awaited<ReturnType<typeof setup>>) {
  // Session authorization uses PostgreSQL's live clock; keep fixture clock aligned.
  t.clock.set(new Date().toISOString());
  const admin=await t.login('+79990000001');
  const customer=await t.login('+79996669991');
  const worker=await t.login('+79996669992','master');
  const order=await t.db.one<{id:string}>(
    "insert into orders(client_id,created_by,performer_id,service,zone_id,status) values ($1,$1,$2,'electric','spb','completed') returning id",[customer.id,worker.id]); assert.ok(order);
  const payment=await t.db.one<{id:string}>(
    "insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key) values ($1,'work','invoice',1000000,50000,1050000,'pending','invoice',$2) returning id",[order.id,'snapshot-'+order.id]); assert.ok(payment);
  const actor=await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[admin.id]); assert.ok(actor);
  return {actor,adminToken:admin.token,paymentId:payment.id,orderId:order.id,payerId:customer.id};
}

test('snapshot commits before the bank request and stays immutable on replay', {timeout:60000},async()=>{
  const oldAdminPhones=config.adminPhones.slice();
  config.adminPhones.splice(0,config.adminPhones.length,'+79990000001');
  const t=await setup();
  try{
    const {actor,adminToken,paymentId,orderId,payerId}=await fixture(t);
    assert.ok(actor.roles.includes('admin'),'fixture must authenticate an allowlisted administrator');
    let calls=0;
    const transport=(async (_input:unknown,init?:RequestInit)=>{
      calls++;
      const row=await t.db.one<{buyer_snapshot:unknown;snapshot_payer_id:string;status:string}>(
        'select buyer_snapshot,snapshot_payer_id,status from tochka_invoice_documents where payment_id=$1',[paymentId]);
      assert.ok(row);
      assert.equal(row.status,'sending');
      assert.equal(row.snapshot_payer_id,payerId);
      assert.equal(sameTochkaBuyerSnapshot(row.buyer_snapshot,captureTochkaBuyer(buyer,'without_nds','nds_22',50000)),true);
      assert.deepEqual(JSON.parse(String(init?.body)).Data.SecondSide,buyer);
      return Response.json({Data:{documentId:'1cf95c4f-e794-4407-bac4-0829f19bd2be'}});
    }) as typeof fetch;
    const workflow=new TochkaInvoiceWorkflow(t.db,new TochkaInvoiceClient('test-token','300000092','40817810802000000008/044525104',transport));
    assert.equal((await workflow.issue(paymentId,actor.id,buyer,'without_nds','nds_22')).reused,false);
    assert.equal((await workflow.issue(paymentId,actor.id,buyer,'without_nds','nds_22')).reused,true);
    await assert.rejects(workflow.issue(paymentId,actor.id,{...buyer,secondSideName:'Другая организация'},'without_nds','nds_22'),/Нельзя изменить/);
    await assert.rejects(workflow.issue(paymentId,actor.id,buyer,'without_nds','nds_7'),/Нельзя изменить/);
    assert.equal(calls,1);
    await assert.rejects(t.db.query('update tochka_invoice_documents set buyer_snapshot=null,snapshot_payer_id=null where payment_id=$1',[paymentId]),/historical snapshot/);
    assert.equal((await t.db.one<{status:string}>('select status from payments where id=$1',[paymentId]))?.status,'pending');
    const now='2026-12-01T10:00:00.000Z';
    const result=await readTochkaCounterpartyReview(t.db,actor,paymentId,{
      now:()=>new Date(now),readTimeoutMs:1000,
      // Synthetic independent grant provider for this historical snapshot test only.
      readGrant:async(_q,request)=>{
        assert.equal(request.actorId,actor.id);assert.equal(request.paymentId,paymentId);
        assert.equal(request.orderId,orderId);assert.equal(request.scopeId,payerId);
        assert.equal(request.counterpartyId,'tochka-invoice:'+paymentId);
        return {...request,epoch:'1'};
      },
      policy:{requiredFields:['inn','kpp','legalName','bankDetails'],sources:[{sourceId:'registry',fields:['inn','kpp','legalName'],maxAgeMs:1000}]},
      readEvidence:async ({scopeId,counterpartyId})=>({coverage:'complete',observations:[{
        scopeId,counterpartyId,sourceId:'registry',evidenceId:'synthetic',observedAt:now,
        values:{inn:buyer.taxCode,kpp:buyer.kpp,legalName:buyer.secondSideName}}]}),
    },adminToken);
    assert.equal(result.status,'requires_review');
    assert.deepEqual(result.missingHistoricalFields,['bankDetails']);
    assert.equal(result.fields[2].status,'matched');
    assert.equal(result.paymentAuthorized,false);
    assert.equal(JSON.stringify(result).includes(buyer.accountId),false);
  }finally{config.adminPhones.splice(0,config.adminPhones.length,...oldAdminPhones);await t.close();}
});

test('legacy invoice has no invented snapshot, including after attempted backfill',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const {actor,paymentId,orderId,payerId}=await fixture(t);
    await t.db.query("insert into tochka_invoice_documents(payment_id,order_id,invoice_number,buyer_inn,total_kopecks,status,created_by) values ($1,$2,$3,$4,1050000,'sending',$5)",
      [paymentId,orderId,'TS-'+paymentId,buyer.taxCode,actor.id]);
    await assert.rejects(t.db.query('update tochka_invoice_documents set buyer_snapshot=$2::jsonb,snapshot_payer_id=$3 where payment_id=$1',
      [paymentId,JSON.stringify(captureTochkaBuyer(buyer,'without_nds','nds_22',50000)),payerId]),/historical snapshot/);
    const row=await t.db.one<{buyer_snapshot:unknown}>('select buyer_snapshot from tochka_invoice_documents where payment_id=$1',[paymentId]);
    assert.equal(row?.buyer_snapshot,null);
  }finally{await t.close();}
});
