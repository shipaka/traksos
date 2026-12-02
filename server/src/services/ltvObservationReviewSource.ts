import {createHash} from "node:crypto";
import {reviewLtvPaymentObservation,type LtvObservedInvoiceReview,type LtvObservationReviewResult} from "./ltvPaymentObservationReview.ts";
import {assembleLtvPaymentObservation,LTV_OBSERVATION_LIMITS,type LtvPaymentObservation} from "./ltvPaymentObservation.ts";
import {summarizeLtvObservationGaps,type LtvObservationGaps} from "./ltvObservationGaps.ts";
import type {LtvCohortScope} from "./ltvCohortSnapshot.ts";

export interface LtvObservationReviewPin {
  observationDigest:string;revision:string;generation:string;reviewDigest:string;count:number;
}
export interface LtvObservationReviewAuthority {
  /** Independent, already approved pin. Must not derive approval from source rows. */
  current(scope:Readonly<LtvCohortScope>,observationDigest:string):Promise<LtvObservationReviewPin|null>;
}
export interface LtvObservationReviewSource {
  read(scope:Readonly<LtvCohortScope>,revision:string,observationDigest:string,limit:number):
    Promise<readonly LtvObservedInvoiceReview[]>;
}
export type LtvObservationReviewCollection=
  {status:"collected";review:LtvObservationReviewResult;gaps:LtvObservationGaps}|
  {status:"unavailable";reason:"invalid_observation"|"approval_missing"|"source_mismatch"|"approval_changed"|"source_unavailable"};
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const key=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const scopeTuple=(s:LtvCohortScope)=>[s.scopeId,s.releaseId,s.methodologyRevision,s.currency,s.cohortStart,s.cohortEnd,s.observedThrough];
const tuple=(r:LtvObservedInvoiceReview)=>[r.observationDigest,r.paymentId,r.orderId,r.customerId,
  r.groupDigest,r.grossMinor,r.feeMinor,r.currency,r.recognizedOn,r.recognitionRevision,r.evidenceRef,r.outcome];
/** A commitment, not an approval. The existing L bridge validates each review. */
export function ltvObservationReviewCommitment(observation:LtvPaymentObservation,
  expectedDigest:string,revision:string,rows:readonly LtvObservedInvoiceReview[]):string {
  if(!key(revision)||!hash(expectedDigest)||!Array.isArray(rows)||rows.length>LTV_OBSERVATION_LIMITS.orders)
    throw Error("invalid review manifest");
  reviewLtvPaymentObservation(observation,expectedDigest,rows);
  return createHash("sha256").update(JSON.stringify(["ltv-observation-review-v1",
    scopeTuple(observation.scope),expectedDigest,revision,[...rows].sort((a,b)=>cmp(a.paymentId,b.paymentId)).map(tuple)])).digest("hex");
}
function pinIdentity(pin:LtvObservationReviewPin|null,digest:string):string|null {
  if(!pin||pin.observationDigest!==digest||!key(pin.revision)||!key(pin.generation)||
    !hash(pin.reviewDigest)||!Number.isSafeInteger(pin.count)||pin.count<0||
    pin.count>LTV_OBSERVATION_LIMITS.orders)return null;
  return JSON.stringify([pin.observationDigest,pin.revision,pin.generation,pin.reviewDigest,pin.count]);
}
/** Internal-only collection. No financial posting, publication or grant issuance.
 * Requires an independent live authority and a bounded immutable source.
 */
export async function collectLtvObservationReviews(observation:LtvPaymentObservation,
  expectedDigest:string,authority:LtvObservationReviewAuthority,source:LtvObservationReviewSource):Promise<LtvObservationReviewCollection> {
  let checked:LtvPaymentObservation;
  try {
    if(observation.status!=="observed_current_state"||observation.coverage!=="partial"||
      !hash(expectedDigest)||observation.digest!==expectedDigest)throw Error("invalid observation");
    checked=assembleLtvPaymentObservation({scope:observation.scope,members:observation.members},
      observation.todayMsk,observation.orders,observation.payments,observation.postings);
    if(checked.digest!==expectedDigest)throw Error("changed observation");
  } catch {return {status:"unavailable",reason:"invalid_observation"};}
  const scope=Object.freeze({...checked.scope});
  let initial:LtvObservationReviewPin|null;
  try {initial=await authority.current(scope,expectedDigest);}
  catch {return {status:"unavailable",reason:"source_unavailable"};}
  const identity=pinIdentity(initial,expectedDigest);
  if(!initial||!identity)return {status:"unavailable",reason:"approval_missing"};
  const pin={...initial};
  const candidates=checked.groups.filter(g=>g.invoice!==null).length;
  if(pin.count>candidates)return {status:"unavailable",reason:"source_mismatch"};
  let rows:readonly LtvObservedInvoiceReview[];
  try {
    const raw=await source.read(scope,pin.revision,expectedDigest,pin.count+1);
    if(!Array.isArray(raw)||raw.length!==pin.count)return {status:"unavailable",reason:"source_mismatch"};
    rows=raw.map(r=>({observationDigest:r.observationDigest,paymentId:r.paymentId,orderId:r.orderId,
      customerId:r.customerId,groupDigest:r.groupDigest,grossMinor:r.grossMinor,feeMinor:r.feeMinor,
      currency:r.currency,recognizedOn:r.recognizedOn,recognitionRevision:r.recognitionRevision,
      evidenceRef:r.evidenceRef,outcome:r.outcome}));
  } catch {return {status:"unavailable",reason:"source_unavailable"};}
  let review:LtvObservationReviewResult,gaps:LtvObservationGaps;
  try {
    if(ltvObservationReviewCommitment(checked,expectedDigest,pin.revision,rows)!==pin.reviewDigest)
      return {status:"unavailable",reason:"source_mismatch"};
    review=reviewLtvPaymentObservation(checked,expectedDigest,rows);
    gaps=summarizeLtvObservationGaps(checked,expectedDigest,rows);
  } catch {return {status:"unavailable",reason:"source_mismatch"};}
  try {
    if(pinIdentity(await authority.current(scope,expectedDigest),expectedDigest)!==identity)
      return {status:"unavailable",reason:"approval_changed"};
  } catch {return {status:"unavailable",reason:"source_unavailable"};}
  return {status:"collected",review,gaps};
}
