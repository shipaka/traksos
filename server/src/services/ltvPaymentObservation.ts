import {createHash} from "node:crypto";
import type {Db} from "../db/index.ts";
import type {AcquiredCustomer} from "../domain/customerLifetimeValue.ts";
import type {LtvCohortScope} from "./ltvCohortSnapshot.ts";

export const LTV_OBSERVATION_LIMITS={members:5000,orders:2000,payments:5000,postings:15000} as const;
export interface LtvObservationRequest {scope:LtvCohortScope;members:readonly AcquiredCustomer[]}
export interface LtvObservedOrder {
  orderId:string;customerId:string;performerId:string|null;status:string;createdOn:string;
}
export interface LtvObservedPayment {
  paymentId:string;orderId:string;kind:string;method:string;provider:string;status:string;
  total:string;refunded:string;createdOn:string;updatedOn:string;
}
export interface LtvObservedPosting {
  orderId:string|null;paymentId:string|null;account:string;kind:string;amount:string;performerId:string|null;
}
export interface LtvInvoiceGroup {
  orderId:string;paymentId:string;customerId:string;grossMinor:string;feeMinor:string;groupDigest:string;
}
export type LtvOrderObservation={
  orderId:string;paymentIds:string[];postingCount:number;
  classification:"internal_invoice_group"|"no_payment"|"multiple_payments"|"unsupported_payment"|
    "refunded_or_changed"|"unallocated_or_ambiguous"|"outside_customer_period";
  invoice:LtvInvoiceGroup|null;
};
export interface LtvPaymentObservation {
  // Current-state observations are never historical or bank evidence.
  status:"observed_current_state";coverage:"partial";scope:LtvCohortScope;todayMsk:string;
  members:AcquiredCustomer[];orders:LtvObservedOrder[];payments:LtvObservedPayment[];
  postings:LtvObservedPosting[];groups:LtvOrderObservation[];digest:string;
}
export type LtvPaymentObservationResult=LtvPaymentObservation|
  {status:"unavailable";reason:"unsupported"|"unclosed_day"|"limit"|"invalid_rows"};
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const key=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const date=(v:unknown):v is string=>{
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const n=Date.parse(v+"T00:00:00.000Z");
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
};
const amount=(v:unknown):v is string=>typeof v==="string"&&/^(?:0|-?[1-9][0-9]{0,17})$/.test(v);
const positive=(v:string)=>/^[1-9][0-9]{0,17}$/.test(v);
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const scopeTuple=(s:LtvCohortScope)=>[s.scopeId,s.releaseId,s.methodologyRevision,s.currency,s.cohortStart,s.cohortEnd,s.observedThrough];
const memberTuple=(r:AcquiredCustomer)=>[r.id,r.acquiredOn];
const orderTuple=(r:LtvObservedOrder)=>[r.orderId,r.customerId,r.performerId,r.status,r.createdOn];
const paymentTuple=(r:LtvObservedPayment)=>[r.paymentId,r.orderId,r.kind,r.method,r.provider,r.status,r.total,r.refunded,r.createdOn,r.updatedOn];
const postingTuple=(r:LtvObservedPosting)=>[r.orderId,r.paymentId,r.account,r.kind,r.amount,r.performerId];
function normalizeRequest(req:LtvObservationRequest){
  const s=req.scope;
  if(!key(s.scopeId)||!key(s.releaseId)||!key(s.methodologyRevision)||s.currency!=="RUB"||
    !date(s.cohortStart)||!date(s.cohortEnd)||!date(s.observedThrough)||s.cohortStart>=s.cohortEnd||
    s.cohortEnd>s.observedThrough||!Array.isArray(req.members)||req.members.length>LTV_OBSERVATION_LIMITS.members)
    throw Error("invalid observation scope");
  const ids=new Set<string>();
  const members=req.members.map(m=>{
    if(!uuid(m.id)||ids.has(m.id)||!date(m.acquiredOn)||m.acquiredOn<s.cohortStart||m.acquiredOn>=s.cohortEnd)
      throw Error("invalid observation member");
    ids.add(m.id);return {id:m.id,acquiredOn:m.acquiredOn};
  }).sort((a,b)=>cmp(a.id,b.id));
  const scope={scopeId:s.scopeId,releaseId:s.releaseId,methodologyRevision:s.methodologyRevision,currency:s.currency,
    cohortStart:s.cohortStart,cohortEnd:s.cohortEnd,observedThrough:s.observedThrough};
  return {scope,members};
}
function classify(o:LtvObservedOrder,ps:LtvObservedPayment[],ls:LtvObservedPosting[],member:AcquiredCustomer,through:string):LtvOrderObservation{
  const base={orderId:o.orderId,paymentIds:ps.map(p=>p.paymentId),postingCount:ls.length};
  const no=(classification:LtvOrderObservation["classification"]):LtvOrderObservation=>({...base,classification,invoice:null});
  if(o.createdOn<member.acquiredOn)return no("outside_customer_period");
  if(ps.length===0)return no(ls.length?"unallocated_or_ambiguous":"no_payment");
  if(ps.length!==1)return no("multiple_payments");
  const p=ps[0];
  if(p.refunded!=="0"||p.createdOn>through||p.updatedOn>through||/refund/.test(p.status))
    return no("refunded_or_changed");
  if(p.method!=="invoice"||p.provider!=="invoice"||p.kind!=="work"||p.status!=="captured"||
    !positive(p.total)||!o.performerId)return no("unsupported_payment");
  if(ls.length!==3||ls.some(r=>r.orderId!==o.orderId||r.paymentId!==p.paymentId))
    return no("unallocated_or_ambiguous");
  const client=ls.filter(r=>r.account==="client"&&r.kind==="payment"&&r.performerId===null);
  const performer=ls.filter(r=>r.account==="performer"&&r.kind==="earning"&&r.performerId===o.performerId);
  const fee=ls.filter(r=>r.account==="platform"&&r.kind==="fee"&&r.performerId===null);
  if(client.length!==1||performer.length!==1||fee.length!==1||client[0].amount!=="-"+p.total||
    !positive(performer[0].amount)||!positive(fee[0].amount)||
    BigInt(performer[0].amount)+BigInt(fee[0].amount)!==BigInt(p.total))
    return no("unallocated_or_ambiguous");
  const groupDigest=hash(["ltv-invoice-group-v1",p.paymentId,o.orderId,o.customerId,o.performerId,
    p.method,p.provider,p.status,p.total,p.refunded,client[0].amount,performer[0].amount,fee[0].amount]);
  return {...base,classification:"internal_invoice_group",invoice:{orderId:o.orderId,paymentId:p.paymentId,
    customerId:o.customerId,grossMinor:p.total,feeMinor:fee[0].amount,groupDigest}};
}
/** Validate/normalize observations; duplicates of equal postings are retained.
 * Cross-linked postings are associated with BOTH known orders, never hidden.
 */
export function assembleLtvPaymentObservation(req:LtvObservationRequest,todayMsk:string,
  rawOrders:readonly LtvObservedOrder[],rawPayments:readonly LtvObservedPayment[],
  rawPostings:readonly LtvObservedPosting[]):LtvPaymentObservation{
  const {scope,members}=normalizeRequest(req);
  if(!date(todayMsk)||todayMsk<=scope.observedThrough)throw Error("unclosed observation day");
  if(rawOrders.length>LTV_OBSERVATION_LIMITS.orders||rawPayments.length>LTV_OBSERVATION_LIMITS.payments||
    rawPostings.length>LTV_OBSERVATION_LIMITS.postings)throw Error("observation limit");
  const byMember=new Map(members.map(m=>[m.id,m]));
  const byOrder=new Map<string,LtvObservedOrder>(),byPayment=new Map<string,LtvObservedPayment>();
  const orders=rawOrders.map(r=>{
    if(!uuid(r.orderId)||byOrder.has(r.orderId)||!byMember.has(r.customerId)||
      !(r.performerId===null||uuid(r.performerId))||!key(r.status)||!date(r.createdOn)||r.createdOn>scope.observedThrough)
      throw Error("invalid order observation");
    const x={orderId:r.orderId,customerId:r.customerId,performerId:r.performerId,status:r.status,createdOn:r.createdOn};
    byOrder.set(x.orderId,x);return x;
  }).sort((a,b)=>cmp(a.orderId,b.orderId));
  const psByOrder=new Map<string,LtvObservedPayment[]>(),lsByOrder=new Map<string,LtvObservedPosting[]>();
  const payments=rawPayments.map(r=>{
    if(!uuid(r.paymentId)||byPayment.has(r.paymentId)||!byOrder.has(r.orderId)||!key(r.kind)||
      !key(r.method)||!key(r.provider)||!key(r.status)||!amount(r.total)||!amount(r.refunded)||
      !date(r.createdOn)||!date(r.updatedOn)||r.updatedOn<r.createdOn||r.updatedOn>todayMsk)
      throw Error("invalid payment observation");
    const x={paymentId:r.paymentId,orderId:r.orderId,kind:r.kind,method:r.method,provider:r.provider,
      status:r.status,total:r.total,refunded:r.refunded,createdOn:r.createdOn,updatedOn:r.updatedOn};
    byPayment.set(x.paymentId,x);return x;
  }).sort((a,b)=>cmp(a.paymentId,b.paymentId));
  for(const p of payments){const list=psByOrder.get(p.orderId)??[];list.push(p);psByOrder.set(p.orderId,list);}
  const postings=rawPostings.map(r=>{
    if(!(r.orderId===null||uuid(r.orderId))||!(r.paymentId===null||uuid(r.paymentId))||
      !key(r.account)||!key(r.kind)||!amount(r.amount)||!(r.performerId===null||uuid(r.performerId)))
      throw Error("invalid posting observation");
    const linked=new Set<string>();
    if(r.orderId&&byOrder.has(r.orderId))linked.add(r.orderId);
    if(r.paymentId&&byPayment.has(r.paymentId))linked.add(byPayment.get(r.paymentId)!.orderId);
    if(!linked.size)throw Error("unrelated posting observation");
    const x={orderId:r.orderId,paymentId:r.paymentId,account:r.account,kind:r.kind,amount:r.amount,performerId:r.performerId};
    for(const id of linked){const list=lsByOrder.get(id)??[];list.push(x);lsByOrder.set(id,list);}
    return x;
  }).sort((a,b)=>cmp(JSON.stringify(postingTuple(a)),JSON.stringify(postingTuple(b))));
  const groups=orders.map(o=>classify(o,psByOrder.get(o.orderId)??[],lsByOrder.get(o.orderId)??[],
    byMember.get(o.customerId)!,scope.observedThrough));
  const digest=hash(["ltv-current-observation-v1",scopeTuple(scope),todayMsk,members.map(memberTuple),
    orders.map(orderTuple),payments.map(paymentTuple),postings.map(postingTuple)]);
  return {status:"observed_current_state",coverage:"partial",scope,todayMsk,members,orders,payments,postings,groups,digest};
}
/** Internal bounded scan of actual tables. No authorization/public route.
 * The caller must independently verify the cohort membership. SQL includes
 * all current payments/postings for scoped orders, even post-cutoff changes.
 * Does not claim completeness of deleted rows, other revenue streams or costs.
 */
export async function readLtvPaymentObservation(db:Db,req:LtvObservationRequest):Promise<LtvPaymentObservationResult>{
  const fixed=normalizeRequest(req);
  if(db.driver!=="pg")return {status:"unavailable",reason:"unsupported"};
  return db.tx(async q=>{
    await q.query("set transaction isolation level repeatable read read only");
    await q.query("set local statement_timeout = '10s'");
    const day=await q.one<{todayMsk:string}>("select to_char(transaction_timestamp() at time zone 'Europe/Moscow','YYYY-MM-DD') as \"todayMsk\"");
    if(!day||!date(day.todayMsk)||day.todayMsk<=fixed.scope.observedThrough)
      return {status:"unavailable",reason:"unclosed_day"};
    const ids=fixed.members.map(m=>m.id);
    const orders=await q.query<LtvObservedOrder>(`
      select id::text as "orderId",client_id::text as "customerId",performer_id::text as "performerId",status,
        to_char(created_at at time zone 'Europe/Moscow','YYYY-MM-DD') as "createdOn"
      from orders where client_id=any($1::uuid[])
        and created_at< (($2::date+1)::timestamp at time zone 'Europe/Moscow')
      order by id limit $3`,[ids,fixed.scope.observedThrough,LTV_OBSERVATION_LIMITS.orders+1]);
    if(orders.length>LTV_OBSERVATION_LIMITS.orders)return {status:"unavailable",reason:"limit"};
    const orderIds=orders.map(o=>o.orderId);
    const payments=await q.query<LtvObservedPayment>(`
      select id::text as "paymentId",order_id::text as "orderId",kind,method,provider,status,
        total::text as total,refunded_amount::text as refunded,
        to_char(created_at at time zone 'Europe/Moscow','YYYY-MM-DD') as "createdOn",
        to_char(updated_at at time zone 'Europe/Moscow','YYYY-MM-DD') as "updatedOn"
      from payments where order_id=any($1::uuid[]) order by id limit $2`,[orderIds,LTV_OBSERVATION_LIMITS.payments+1]);
    if(payments.length>LTV_OBSERVATION_LIMITS.payments)return {status:"unavailable",reason:"limit"};
    const postings=await q.query<LtvObservedPosting>(`
      select order_id::text as "orderId",payment_id::text as "paymentId",account,kind,
        amount::text as amount,performer_id::text as "performerId"
      from ledger_entries where order_id=any($1::uuid[]) or payment_id=any($2::uuid[])
      limit $3`,[orderIds,payments.map(p=>p.paymentId),LTV_OBSERVATION_LIMITS.postings+1]);
    if(postings.length>LTV_OBSERVATION_LIMITS.postings)return {status:"unavailable",reason:"limit"};
    try{return assembleLtvPaymentObservation(fixed,day.todayMsk,orders,payments,postings);}
    catch{return {status:"unavailable",reason:"invalid_rows"};}
  });
}
