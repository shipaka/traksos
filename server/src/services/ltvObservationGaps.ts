import {assembleLtvPaymentObservation,type LtvPaymentObservation} from "./ltvPaymentObservation.ts";
import {reviewLtvPaymentObservation,type LtvObservedInvoiceReview} from "./ltvPaymentObservationReview.ts";

/** Internal diagnostics only, not a financial report or authorization decision. */
export interface LtvObservationGaps {
  coverage:"partial";
  observationDigest:string;
  observedMembers:number;
  membersWithoutObservedOrders:number;
  observedOrders:number;
  counts:{
    reviewedInvoiceCandidate:number;
    invoiceAwaitingIndependentReview:number;
    noPayment:number;
    multiplePayments:number;
    unsupportedPayment:number;
    refundedOrChanged:number;
    unallocatedOrAmbiguous:number;
    outsideCustomerPeriod:number;
  };
  ordersWithoutReviewedCandidate:number;
}
export function summarizeLtvObservationGaps(observation:LtvPaymentObservation,
  expectedDigest:string,reviews:readonly LtvObservedInvoiceReview[]):LtvObservationGaps {
  // The existing review bridge validates the independent pin and every review.
  const verified=reviewLtvPaymentObservation(observation,expectedDigest,reviews);
  // Never rely on cached derived classifications or caller-provided counts.
  const checked=assembleLtvPaymentObservation({scope:observation.scope,members:observation.members},
    observation.todayMsk,observation.orders,observation.payments,observation.postings);
  if(checked.digest!==verified.observationDigest)throw Error("observation changed");
  const reviewed=new Set(verified.invoiceFacts.flatMap(f=>f.route==="linked_invoice"?[f.paymentId]:[]));
  const counts:LtvObservationGaps["counts"]={
    reviewedInvoiceCandidate:0,invoiceAwaitingIndependentReview:0,noPayment:0,
    multiplePayments:0,unsupportedPayment:0,refundedOrChanged:0,
    unallocatedOrAmbiguous:0,outsideCustomerPeriod:0
  };
  for(const g of checked.groups){
    switch(g.classification){
      case "internal_invoice_group":
        if(!g.invoice)throw Error("missing invoice group");
        if(reviewed.has(g.invoice.paymentId))counts.reviewedInvoiceCandidate++;
        else counts.invoiceAwaitingIndependentReview++;
        break;
      case "no_payment":counts.noPayment++;break;
      case "multiple_payments":counts.multiplePayments++;break;
      case "unsupported_payment":counts.unsupportedPayment++;break;
      case "refunded_or_changed":counts.refundedOrChanged++;break;
      case "unallocated_or_ambiguous":counts.unallocatedOrAmbiguous++;break;
      case "outside_customer_period":counts.outsideCustomerPeriod++;break;
      default:throw Error("unknown observation classification");
    }
  }
  if(Object.values(counts).reduce((a,b)=>a+b,0)!==checked.orders.length||
    counts.reviewedInvoiceCandidate!==verified.invoiceFacts.length)
    throw Error("inconsistent observation coverage");
  const membersWithOrders=new Set(checked.orders.map(o=>o.customerId));
  return {coverage:"partial",observationDigest:checked.digest,
    observedMembers:checked.members.length,
    membersWithoutObservedOrders:checked.members.length-membersWithOrders.size,
    observedOrders:checked.orders.length,counts,
    ordersWithoutReviewedCandidate:checked.orders.length-counts.reviewedInvoiceCandidate};
}
