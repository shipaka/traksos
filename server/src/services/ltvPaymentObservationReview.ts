import type {LtvFinancialFact} from "./ltvInventoryReconciliation.ts";
import {assembleLtvPaymentObservation,type LtvPaymentObservation,type LtvInvoiceGroup} from "./ltvPaymentObservation.ts";

/** Independent recognition is mandatory even for an internally balanced
 * invoice. An approval from this interface must come from a separately
 * reviewed financial source, not a reconstruction of current DB rows.
 */
export interface LtvObservedInvoiceReview {
  observationDigest:string;
  paymentId:string;orderId:string;customerId:string;groupDigest:string;
  grossMinor:string;feeMinor:string;currency:"RUB";
  recognizedOn:string;recognitionRevision:string;
  evidenceRef:string;
  outcome:"reconciled_real_bank_fee";
}
export interface LtvObservationReviewResult {
  scope:LtvPaymentObservation["scope"];
  observationDigest:string;
  coverage:"partial";
  invoiceFacts:LtvFinancialFact[];
  diagnostics:{orders:number;candidateInvoices:number;reviewedInvoices:number;unreviewedOrders:number};
}
const key=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const date=(v:unknown):v is string=>{
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const n=Date.parse(v+"T00:00:00.000Z");
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
};
function matches(r:LtvObservedInvoiceReview,g:LtvInvoiceGroup){
  return r.paymentId===g.paymentId&&r.orderId===g.orderId&&r.customerId===g.customerId&&
    r.groupDigest===g.groupDigest&&r.grossMinor===g.grossMinor&&r.feeMinor===g.feeMinor;
}
/** Prepare only a subset of K inventory facts for independent review.
 * Not a K recognition decision, source approval or complete inventory.
 * Cannot promote coverage even if every observed order has a review.
 */
export function reviewLtvPaymentObservation(observation:LtvPaymentObservation,expectedDigest:string,
  reviews:readonly LtvObservedInvoiceReview[]):LtvObservationReviewResult{
  if(observation.status!=="observed_current_state"||observation.coverage!=="partial"||
    !/^[0-9a-f]{64}$/.test(expectedDigest)||observation.digest!==expectedDigest)
    throw Error("unapproved observation");
  const checked=assembleLtvPaymentObservation({scope:observation.scope,members:observation.members},
    observation.todayMsk,observation.orders,observation.payments,observation.postings);
  if(checked.digest!==expectedDigest)throw Error("observation changed");
  const groups=new Map(checked.groups.flatMap(g=>g.invoice?[[g.invoice.paymentId,g.invoice] as const]:[]));
  const members=new Map(checked.members.map(m=>[m.id,m]));
  if(!Array.isArray(reviews)||reviews.length>groups.size)throw Error("invalid invoice reviews");
  const seen=new Set<string>(),evidence=new Set<string>(),facts:LtvFinancialFact[]=[];
  for(const r of reviews){
    const g=groups.get(r.paymentId);
    if(!g||seen.has(r.paymentId)||evidence.has(r.evidenceRef)||!key(r.evidenceRef)||
      !key(r.recognitionRevision)||r.observationDigest!==expectedDigest||r.currency!=="RUB"||
      r.outcome!=="reconciled_real_bank_fee"||!matches(r,g)||!date(r.recognizedOn)||
      r.recognizedOn<members.get(g.customerId)!.acquiredOn||r.recognizedOn>checked.scope.observedThrough||
      r.recognizedOn<checked.orders.find(o=>o.orderId===g.orderId)!.createdOn||
      r.recognizedOn<checked.payments.find(p=>p.paymentId===g.paymentId)!.createdOn)
      throw Error("invoice review does not match observation");
    seen.add(r.paymentId);evidence.add(r.evidenceRef);
    facts.push({sourceRef:"payment:"+g.paymentId,route:"linked_invoice",paymentId:g.paymentId,
      recognitionRevision:r.recognitionRevision,row:{id:"invoice-fee:"+g.paymentId,customerId:g.customerId,
        currency:"RUB",kind:"platform_fee",minor:g.feeMinor,recognizedOn:r.recognizedOn}});
  }
  facts.sort((a,b)=>a.sourceRef<b.sourceRef?-1:a.sourceRef>b.sourceRef?1:0);
  return {scope:{...checked.scope},observationDigest:checked.digest,coverage:"partial",invoiceFacts:facts,
    diagnostics:{orders:checked.orders.length,candidateInvoices:groups.size,reviewedInvoices:facts.length,
      unreviewedOrders:checked.orders.length-facts.length}};
}
