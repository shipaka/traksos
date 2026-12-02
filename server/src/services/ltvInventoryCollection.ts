import type {Db} from "../db/index.ts";
import type {LtvEntry} from "../domain/customerLifetimeValue.ts";
import type {LtvCohortScope} from "./ltvCohortSnapshot.ts";
import {readLinkedFeeEvidence,type LinkedFeeRecognition} from "./ltvLinkedFeeEvidence.ts";
import {prepareLtvRelease,type LtvPreparedRelease} from "./ltvReleasePreparation.ts";
import {ltvInventoryCommitment,ltvDecisionsCommitment,reconcileLtvInventory,
  type LtvInventory,type LtvRecognitionDecision,type LtvInvoiceObservation,type LtvFinancialFact,
  type LtvInventoryDiagnostics} from "./ltvInventoryReconciliation.ts";

export interface LtvInventoryApproval {
  inventoryRevision:string;inventoryDigest:string;decisionsRevision:string;decisionsDigest:string;
}
export interface LtvInventoryAuthority {
  // Independent, already approved fixed source/decision commitments.
  // Never compute current() from the data supplied by the source being read.
  current(scope:Readonly<LtvCohortScope>):Promise<LtvInventoryApproval|null>;
}
export interface LtvInventorySource {
  inventory(scope:Readonly<LtvCohortScope>,revision:string):Promise<LtvInventory>;
  decisions(scope:Readonly<LtvCohortScope>,revision:string):Promise<readonly LtvRecognitionDecision[]>;
}
type InvoiceFact=Extract<LtvFinancialFact,{route:"linked_invoice"}>;
export interface LtvInvoiceCorroborator {
  read(scope:Readonly<LtvCohortScope>,fact:Readonly<InvoiceFact>):Promise<LtvEntry|null>;
}
export interface LtvCollectionRequest {
  scope:LtvCohortScope;minimumCustomers:number;disclosurePolicyRevision:string;validUntilMs:number;
}
export type LtvCollectionResult={status:"draft";draft:LtvPreparedRelease;diagnostics:LtvInventoryDiagnostics}|
  {status:"unavailable";reason:"approval_missing"|"approval_changed"|"source_mismatch"|"limit"};
const key=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const hash=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const approvalIdentity=(a:LtvInventoryApproval|null)=>a&&key(a.inventoryRevision)&&key(a.decisionsRevision)&&
  hash(a.inventoryDigest)&&hash(a.decisionsDigest)?
  JSON.stringify([a.inventoryRevision,a.inventoryDigest,a.decisionsRevision,a.decisionsDigest]):null;
const scopeKeys=["scopeId","releaseId","methodologyRevision","currency","cohortStart","cohortEnd","observedThrough"] as const;
const MAX_INVOICE_CORROBORATIONS=200;

/** Offline/internal collector. Read B only as additional corroboration,
 * never infer historical recognition or coverage from live payment status.
 */
export function createLinkedInvoiceCorroborator(db:Db,recognition:LinkedFeeRecognition):LtvInvoiceCorroborator{
  return {async read(scope,fact){
    const r=await readLinkedFeeEvidence(db,{paymentId:fact.paymentId,customerId:fact.row.customerId,
      observedThrough:scope.observedThrough,recognitionRevision:fact.recognitionRevision},recognition);
    return r.status==="recognized"?r.entry:null;
  }};
}
export async function collectLtvRelease(request:LtvCollectionRequest,authority:LtvInventoryAuthority,
  source:LtvInventorySource,invoice:LtvInvoiceCorroborator,now:()=>number=Date.now):Promise<LtvCollectionResult>{
  const fixed=Object.freeze({...request.scope});
  const options={minimumCustomers:request.minimumCustomers,disclosurePolicyRevision:request.disclosurePolicyRevision,
    validUntilMs:request.validUntilMs};
  const initial=await authority.current(fixed),identity=approvalIdentity(initial);
  if(!initial||!identity)return {status:"unavailable",reason:"approval_missing"};
  const a={...initial};
  let inventory:LtvInventory,decisions:readonly LtvRecognitionDecision[];
  try{
    inventory=structuredClone(await source.inventory(fixed,a.inventoryRevision));
    if(inventory.revision!==a.inventoryRevision||!scopeKeys.every(k=>inventory.scope[k]===fixed[k])||
      ltvInventoryCommitment(inventory)!==a.inventoryDigest)
      return {status:"unavailable",reason:"source_mismatch"};
    decisions=structuredClone(await source.decisions(fixed,a.decisionsRevision));
    if(ltvDecisionsCommitment(a.inventoryDigest,a.decisionsRevision,decisions)!==a.decisionsDigest)
      return {status:"unavailable",reason:"source_mismatch"};
    // Validate decision membership and exact facts before calling B.
    reconcileLtvInventory(inventory,a.decisionsRevision,decisions,[]);
  }catch{return {status:"unavailable",reason:"source_mismatch"};}
  const approved=new Set(decisions.map(d=>d.sourceRef));
  const invoices=inventory.revenue.filter((f):f is InvoiceFact=>f.route==="linked_invoice"&&approved.has(f.sourceRef));
  if(invoices.length>MAX_INVOICE_CORROBORATIONS)return {status:"unavailable",reason:"limit"};
  const observations:LtvInvoiceObservation[]=[];
  // Sequential, bounded, read-only work. No batch claim of bank confirmation.
  for(const fact of invoices){
    try{
      const entry=await invoice.read(fixed,structuredClone(fact));
      observations.push({sourceRef:fact.sourceRef,entry:entry===null?null:structuredClone(entry)});
    }catch{
      // Transport or database errors abort the draft, not a financial zero.
      return {status:"unavailable",reason:"source_mismatch"};
    }
  }
  let draft:LtvPreparedRelease,diagnostics:LtvInventoryDiagnostics;
  try{
    const reconciled=reconcileLtvInventory(inventory,a.decisionsRevision,decisions,observations);
    diagnostics=reconciled.diagnostics;
    draft=prepareLtvRelease({scope:reconciled.scope,members:reconciled.members,revenue:reconciled.revenue,
      costs:reconciled.costs,descriptors:reconciled.descriptors,...options},now());
  }catch{return {status:"unavailable",reason:"source_mismatch"};}
  const final=await authority.current(fixed);
  if(approvalIdentity(final)!==identity)return {status:"unavailable",reason:"approval_changed"};
  return {status:"draft",draft,diagnostics};
}
