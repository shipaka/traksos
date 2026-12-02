import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db} from "../src/db/index.ts";
import {assembleLtvPaymentObservation,readLtvPaymentObservation,LTV_OBSERVATION_LIMITS,
  type LtvObservationRequest,type LtvObservedOrder,type LtvObservedPayment,type LtvObservedPosting} from "../src/services/ltvPaymentObservation.ts";

const customer="00000000-0000-0000-0000-000000000001";
const order="00000000-0000-0000-0000-000000000002";
const payment="00000000-0000-0000-0000-000000000003";
const performer="00000000-0000-0000-0000-000000000004";
const other="00000000-0000-0000-0000-000000000005";
function fixture(){
  const req:LtvObservationRequest={scope:{scopeId:"scope",releaseId:"release",methodologyRevision:"v1",currency:"RUB",
    cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30"},
    members:[{id:customer,acquiredOn:"2026-10-02"},{id:other,acquiredOn:"2026-10-03"}]};
  const orders:LtvObservedOrder[]=[{orderId:order,customerId:customer,performerId:performer,status:"paid",createdOn:"2026-10-05"}];
  const payments:LtvObservedPayment[]=[{paymentId:payment,orderId:order,kind:"work",method:"invoice",provider:"invoice",
    status:"captured",total:"10000",refunded:"0",createdOn:"2026-10-05",updatedOn:"2026-10-06"}];
  const postings:LtvObservedPosting[]=[
    {orderId:order,paymentId:payment,account:"client",kind:"payment",amount:"-10000",performerId:null},
    {orderId:order,paymentId:payment,account:"performer",kind:"earning",amount:"9000",performerId:performer},
    {orderId:order,paymentId:payment,account:"platform",kind:"fee",amount:"1000",performerId:null},
  ];
  const run=()=>assembleLtvPaymentObservation(req,"2026-12-01",orders,payments,postings);
  return {req,orders,payments,postings,run};
}
test("internal invoice group retains inactive cohort members but never claims bank coverage",()=>{
  const f=fixture(),r=f.run();
  assert.equal(r.coverage,"partial");
  assert.equal(r.members.length,2);
  assert.equal(r.groups[0].classification,"internal_invoice_group");
  assert.equal(r.groups[0].invoice?.feeMinor,"1000");
  assert.equal(r.groups[0].invoice?.grossMinor,"10000");
  assert.match(r.groups[0].invoice?.groupDigest??"",/^[0-9a-f]{64}$/);
});
test("canonical ordering does not affect digest; duplicates are preserved",()=>{
  const f=fixture(),a=f.run();
  f.postings.reverse();assert.equal(f.run().digest,a.digest);
  f.postings.push({...f.postings[0]});
  const b=f.run();assert.notEqual(b.digest,a.digest);
  assert.equal(b.postings.length,4);assert.equal(b.groups[0].classification,"unallocated_or_ambiguous");
});
test("refunded or post-cutoff modified payments are excluded from invoice candidates",()=>{
  for(const patch of [{refunded:"1"},{status:"partially_refunded"},{updatedOn:"2026-12-01"}]){
    const f=fixture();Object.assign(f.payments[0],patch);
    assert.equal(f.run().groups[0].classification,"refunded_or_changed");
  }
});
test("mock, cash, unsupported kind and noncaptured payment cannot be recognized",()=>{
  for(const patch of [{provider:"mock"},{method:"cash"},{kind:"call_out"},{status:"pending"}]){
    const f=fixture();Object.assign(f.payments[0],patch);
    assert.equal(f.run().groups[0].classification,"unsupported_payment");
  }
});
test("multiple payments, no payments and unlinked postings are explicit",()=>{
  const f=fixture();f.payments.push({...f.payments[0],paymentId:other});
  assert.equal(f.run().groups[0].classification,"multiple_payments");
  const g=fixture();g.payments.length=0;g.postings.length=0;
  assert.equal(g.run().groups[0].classification,"no_payment");
  const h=fixture();h.postings[0].paymentId=null;
  assert.equal(h.run().groups[0].classification,"unallocated_or_ambiguous");
});
test("cross-linked ledger entry invalidates both affected order groups",()=>{
  const f=fixture();
  f.orders.push({...f.orders[0],orderId:other});
  f.postings.push({...f.postings[2],orderId:other});
  const r=f.run();
  assert.equal(r.groups.length,2);
  assert.ok(r.groups.every(g=>g.classification==="unallocated_or_ambiguous"));
});
test("out of acquisition period, malformed IDs and unrelated rows cannot become invoice facts",()=>{
  const f=fixture();f.orders[0].createdOn="2026-10-01";
  assert.equal(f.run().groups[0].classification,"outside_customer_period");
  const g=fixture();g.orders[0].customerId=payment;assert.throws(g.run);
  const h=fixture();h.payments.push({...h.payments[0]});assert.throws(h.run);
  const i=fixture();i.postings.push({...i.postings[0],orderId:other,paymentId:other});assert.throws(i.run);
});
test("SQL adapter uses one read-only snapshot and scans all linked payments/postings",async()=>{
  const f=fixture(),calls:{sql:string;params?:unknown[]}[]=[];
  const db={driver:"pg",async tx(fn:(q:unknown)=>unknown){return fn({
    async one(){return {todayMsk:"2026-12-01"};},
    async query(sql:string,params?:unknown[]){
      calls.push({sql,params});
      if(sql.includes("from orders"))return f.orders;
      if(sql.includes("from payments"))return f.payments;
      if(sql.includes("from ledger_entries"))return f.postings;
      return [];
    },
  });}} as unknown as Db;
  const r=await readLtvPaymentObservation(db,f.req);
  assert.equal(r.status,"observed_current_state");
  assert.match(calls[0].sql,/repeatable read read only/);
  assert.match(calls[1].sql,/statement_timeout/);
  assert.deepEqual(calls[2].params,[[customer,other],"2026-11-30",LTV_OBSERVATION_LIMITS.orders+1]);
  assert.match(calls[2].sql,/Europe\/Moscow/);
  assert.deepEqual(calls[3].params,[[order],LTV_OBSERVATION_LIMITS.payments+1]);
  assert.match(calls[4].sql,/order_id=any.*or payment_id=any/);
  assert.deepEqual(calls[4].params,[[order],[payment],LTV_OBSERVATION_LIMITS.postings+1]);
});
test("unclosed day, mini driver and limit do not return a truncated observation",async()=>{
  const f=fixture();
  const mini={driver:"mini",async tx(){throw Error("unexpected");}} as unknown as Db;
  assert.deepEqual(await readLtvPaymentObservation(mini,f.req),{status:"unavailable",reason:"unsupported"});
  const closed={driver:"pg",async tx(fn:(q:unknown)=>unknown){return fn({
    async one(){return {todayMsk:"2026-11-30"};},async query(sql:string){assert.match(sql,/^set /);return [];},
  });}} as unknown as Db;
  assert.deepEqual(await readLtvPaymentObservation(closed,f.req),{status:"unavailable",reason:"unclosed_day"});
  const large={driver:"pg",async tx(fn:(q:unknown)=>unknown){return fn({
    async one(){return {todayMsk:"2026-12-01"};},
    async query(sql:string){if(sql.includes("from orders"))return Array(LTV_OBSERVATION_LIMITS.orders+1).fill(f.orders[0]);
      assert.match(sql,/^set /);return [];},
  });}} as unknown as Db;
  assert.deepEqual(await readLtvPaymentObservation(large,f.req),{status:"unavailable",reason:"limit"});
});
