import {assembleLtvPaymentObservation,type LtvPaymentObservation} from "./ltvPaymentObservation.ts";
import {reviewLtvPaymentObservation,type LtvObservedInvoiceReview} from "./ltvPaymentObservationReview.ts";
import {ltvObservationReviewCommitment} from "./ltvObservationReviewSource.ts";
import {ltvInventoryCommitment,ltvInventoryFactDigest,type LtvInventory,type LtvFinancialFact} from "./ltvInventoryReconciliation.ts";
type InvoiceFact=Extract<LtvFinancialFact,{route:"linked_invoice"}>;
export interface LtvObservationInventoryPins {
  observationDigest:string;reviewRevision:string;reviewDigest:string;inventoryDigest:string;
}
export interface LtvObservationInventoryComparison {
  coverage:"partial";
  observationDigest:string;reviewDigest:string;inventoryDigest:string;
  counts:{reviewedCandidates:number;inventoryInvoices:number;exactMatches:number;
    candidateMissingFromInventory:number;inventoryMissingCandidate:number;differentFact:number};
}
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const scopeKeys=["scopeId","releaseId","methodologyRevision","currency","cohortStart","cohortEnd","observedThrough"] as const;
function indexInvoices(rows:readonly LtvFinancialFact[]):Map<string,InvoiceFact>{
  const byPayment=new Map<string,InvoiceFact>();
  for(const f of rows){
    if(f.route!=="linked_invoice")continue;
    if(byPayment.has(f.paymentId))throw Error("duplicate linked invoice payment");
    byPayment.set(f.paymentId,f);
  }
  return byPayment;
}
/** Internal comparison of independently pinned immutable inputs.
 * No decisions generated, no rows inserted, no public report. Pins must
 * come from authorized independent sources, not from these input rows.
 */
export function compareLtvObservationInventory(observation:LtvPaymentObservation,
  reviews:readonly LtvObservedInvoiceReview[],inventory:LtvInventory,
  pins:LtvObservationInventoryPins):LtvObservationInventoryComparison {
  if(!hash(pins.observationDigest)||!hash(pins.reviewDigest)||!hash(pins.inventoryDigest))
    throw Error("invalid independent pins");
  if(ltvObservationReviewCommitment(observation,pins.observationDigest,pins.reviewRevision,reviews)!==pins.reviewDigest)
    throw Error("review commitment mismatch");
  if(ltvInventoryCommitment(inventory)!==pins.inventoryDigest)throw Error("inventory commitment mismatch");
  const checked=assembleLtvPaymentObservation({scope:observation.scope,members:observation.members},
    observation.todayMsk,observation.orders,observation.payments,observation.postings);
  if(checked.digest!==pins.observationDigest||!scopeKeys.every(k=>inventory.scope[k]===checked.scope[k]))
    throw Error("observation inventory scope mismatch");
  const members=new Map(inventory.members.map(f=>[f.row.id,f.row.acquiredOn]));
  if(members.size!==inventory.members.length||members.size!==checked.members.length||
    checked.members.some(m=>members.get(m.id)!==m.acquiredOn))
    throw Error("observation inventory membership mismatch");
  const review=reviewLtvPaymentObservation(checked,pins.observationDigest,reviews);
  const candidates=indexInvoices(review.invoiceFacts),expected=indexInvoices(inventory.revenue);
  if(candidates.size!==review.invoiceFacts.length)throw Error("unexpected candidate route");
  const counts={reviewedCandidates:candidates.size,inventoryInvoices:expected.size,exactMatches:0,
    candidateMissingFromInventory:0,inventoryMissingCandidate:0,differentFact:0};
  for(const [id,fact] of candidates){
    const target=expected.get(id);
    if(!target){counts.candidateMissingFromInventory++;continue;}
    const digest=(f:InvoiceFact)=>ltvInventoryFactDigest(inventory.scope,inventory.revision,{stream:"revenue",fact:f});
    if(digest(fact)===digest(target))counts.exactMatches++;
    else counts.differentFact++;
  }
  for(const id of expected.keys())if(!candidates.has(id))counts.inventoryMissingCandidate++;
  return {coverage:"partial",observationDigest:checked.digest,reviewDigest:pins.reviewDigest,
    inventoryDigest:pins.inventoryDigest,counts};
}
