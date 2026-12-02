import {createHash} from "node:crypto";
import {calculateObservedLtv,type AcquiredCustomer,type EvidenceCoverage,type LtvEntry} from "../domain/customerLifetimeValue.ts";
import {ltvStreamDigest,type LtvCohortScope,type LtvStreamManifest} from "./ltvCohortSnapshot.ts";
import {LTV_PUBLISHED_ENTRY_LIMIT,LTV_PUBLISHED_MEMBER_LIMIT,LTV_PUBLISHED_PAYLOAD_BYTES,
  type LtvPreparationInput} from "./ltvReleasePreparation.ts";

type Descriptor=Omit<LtvStreamManifest,"count"|"digest">;
export type LtvInventoryStream="membership"|"revenue"|"costs";
export interface LtvMemberFact {sourceRef:string;row:AcquiredCustomer}
export type LtvFinancialFact={sourceRef:string;row:LtvEntry}&(
  {route:"reviewed_finance"}|{route:"linked_invoice";paymentId:string;recognitionRevision:string});
export interface LtvInventory {
  scope:LtvCohortScope;
  revision:string;
  descriptors:Record<LtvInventoryStream,Descriptor>;
  members:readonly LtvMemberFact[];
  revenue:readonly LtvFinancialFact[];
  costs:readonly LtvFinancialFact[];
}
export interface LtvRecognitionDecision {
  sourceRef:string;factDigest:string;inventoryDigest:string;
  // Unique allocation-level review, not merely a statement/transfer ID.
  evidenceRef:string;
  outcome:"verified";
}
export interface LtvInvoiceObservation {sourceRef:string;entry:LtvEntry|null}
export interface LtvInventoryDiagnostics {
  expected:Record<LtvInventoryStream,number>;
  accepted:Record<LtvInventoryStream,number>;
  coverage:Record<LtvInventoryStream,EvidenceCoverage>;
  missingDecision:number;
  missingMembership:number;
  invoiceUnavailable:number;
}
export interface LtvReconciledInventory {
  scope:LtvCohortScope;inventoryDigest:string;
  members:AcquiredCustomer[];revenue:LtvEntry[];costs:LtvEntry[];
  descriptors:LtvPreparationInput["descriptors"];
  diagnostics:LtvInventoryDiagnostics;
}
const key=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const streams=["membership","revenue","costs"] as const;
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const scopeTuple=(s:LtvCohortScope)=>[s.scopeId,s.releaseId,s.methodologyRevision,s.currency,s.cohortStart,s.cohortEnd,s.observedThrough];
const entryTuple=(r:LtvEntry)=>[r.id,r.customerId,r.currency,r.recognizedOn,r.kind,r.minor,r.originalFeeId??null];
const copyEntry=(r:LtvEntry):LtvEntry=>({id:r.id,customerId:r.customerId,currency:r.currency,
  recognizedOn:r.recognizedOn,kind:r.kind,minor:r.minor,...(r.originalFeeId===undefined?{}:{originalFeeId:r.originalFeeId})});
type Fact={stream:"membership";fact:LtvMemberFact}|{stream:"revenue"|"costs";fact:LtvFinancialFact};
function factTuple(f:Fact){
  if(!key(f.fact.sourceRef))throw new Error("invalid inventory source reference");
  if(f.stream==="membership")return [f.stream,f.fact.sourceRef,f.fact.row.id,f.fact.row.acquiredOn];
  const {fact}=f;
  if(fact.route==="linked_invoice"){
    if(f.stream!=="revenue"||fact.row.kind!=="platform_fee"||!uuid(fact.paymentId)||
      !uuid(fact.row.customerId)||!key(fact.recognitionRevision)||fact.row.id!=="invoice-fee:"+fact.paymentId)
      throw new Error("invalid invoice inventory fact");
    return [f.stream,fact.sourceRef,entryTuple(fact.row),fact.route,fact.paymentId,fact.recognitionRevision];
  }
  if(fact.route!=="reviewed_finance"||fact.row.id.startsWith("invoice-fee:"))
    throw new Error("invalid finance inventory route");
  return [f.stream,fact.sourceRef,entryTuple(fact.row),fact.route];
}
function facts(i:LtvInventory):Fact[]{
  return [...i.members.map(fact=>({stream:"membership" as const,fact})),
    ...i.revenue.map(fact=>({stream:"revenue" as const,fact})),
    ...i.costs.map(fact=>({stream:"costs" as const,fact}))];
}
export function ltvInventoryFactDigest(scope:LtvCohortScope,revision:string,fact:Fact):string{
  return digest(["ltv-inventory-fact-v1",scopeTuple(scope),revision,factTuple(fact)]);
}
/** Commitment over the independent inventory, not over successful resolutions.
 * Expected facts must come from the authoritative frozen source inventory.
 * Unknown identities/amounts belong in its coverage assessment, not guessed rows.
 */
export function ltvInventoryCommitment(i:LtvInventory):string{
  if(!key(i.revision)||i.scope.currency!=="RUB"||!Array.isArray(i.members)||!Array.isArray(i.revenue)||
    !Array.isArray(i.costs)||i.members.length>LTV_PUBLISHED_MEMBER_LIMIT||
    i.revenue.length+i.costs.length>LTV_PUBLISHED_ENTRY_LIMIT)throw new Error("invalid LTV inventory");
  if(Buffer.byteLength(JSON.stringify(i),"utf8")>LTV_PUBLISHED_PAYLOAD_BYTES)throw new Error("inventory too large");
  const descriptors=streams.map(k=>{
    const d=i.descriptors[k];
    const rows=(k==="membership"?i.members:k==="revenue"?i.revenue:i.costs).map(x=>x.row)
      .sort((a,b)=>order(a.id,b.id));
    const m={sourceId:d.sourceId,revision:d.revision,coverage:d.coverage,count:rows.length};
    return [k,m.sourceId,m.revision,m.coverage,m.count,ltvStreamDigest(i.scope,k,m,rows)];
  });
  const all=facts(i).sort((a,b)=>order(a.fact.sourceRef,b.fact.sourceRef));
  const refs=new Set<string>();
  const tuples=all.map(f=>{
    if(refs.has(f.fact.sourceRef))throw new Error("duplicate inventory source reference");
    refs.add(f.fact.sourceRef);return factTuple(f);
  });
  // Validate all expected rows, including unconfirmed ones, so malformed
  // entries cannot hide by being left without a recognition decision.
  calculateObservedLtv({...i.scope,members:i.members.map(f=>f.row),entries:[...i.revenue,...i.costs].map(f=>f.row),
    membershipCoverage:i.descriptors.membership.coverage,revenueCoverage:i.descriptors.revenue.coverage,
    costCoverage:i.descriptors.costs.coverage});
  return digest(["ltv-inventory-v1",scopeTuple(i.scope),i.revision,descriptors,tuples]);
}
export function ltvDecisionsCommitment(inventoryDigest:string,revision:string,rows:readonly LtvRecognitionDecision[]):string{
  if(!hash(inventoryDigest)||!key(revision)||!Array.isArray(rows)||
    rows.length>LTV_PUBLISHED_MEMBER_LIMIT+LTV_PUBLISHED_ENTRY_LIMIT||
    Buffer.byteLength(JSON.stringify(rows),"utf8")>LTV_PUBLISHED_PAYLOAD_BYTES)
    throw new Error("invalid recognition inventory");
  const refs=new Set<string>(),evidence=new Set<string>();
  const tuples=[...rows].sort((a,b)=>order(a.sourceRef,b.sourceRef)).map(r=>{
    if(!key(r.sourceRef)||!key(r.evidenceRef)||!hash(r.factDigest)||r.inventoryDigest!==inventoryDigest||
      r.outcome!=="verified"||refs.has(r.sourceRef)||evidence.has(r.evidenceRef))
      throw new Error("invalid or duplicate recognition decision");
    refs.add(r.sourceRef);evidence.add(r.evidenceRef);
    return [r.sourceRef,r.factDigest,r.evidenceRef,r.outcome];
  });
  return digest(["ltv-recognition-v1",inventoryDigest,revision,tuples]);
}
function degraded(c:EvidenceCoverage,expected:number,accepted:number):EvidenceCoverage{
  return c==="complete"&&expected!==accepted?"partial":c;
}
/** Reconcile exact expected identities against separate affirmative reviews.
 * Missing reviews degrade coverage, never turn into zero or a new approved fact.
 */
export function reconcileLtvInventory(i:LtvInventory,decisionsRevision:string,
  decisions:readonly LtvRecognitionDecision[],invoices:readonly LtvInvoiceObservation[]):LtvReconciledInventory{
  const inventoryDigest=ltvInventoryCommitment(i);
  ltvDecisionsCommitment(inventoryDigest,decisionsRevision,decisions);
  const all=facts(i),byRef=new Map(all.map(f=>[f.fact.sourceRef,f]));
  const approved=new Set<string>();
  for(const d of decisions){
    const f=byRef.get(d.sourceRef);
    if(!f||d.factDigest!==ltvInventoryFactDigest(i.scope,i.revision,f))throw new Error("recognition does not match inventory");
    approved.add(d.sourceRef);
  }
  const observations=new Map<string,LtvEntry|null>();
  for(const o of invoices){
    const f=byRef.get(o.sourceRef);
    if(!f||f.stream==="membership"||f.fact.route!=="linked_invoice"||!approved.has(o.sourceRef)||
      observations.has(o.sourceRef))throw new Error("unexpected invoice observation");
    observations.set(o.sourceRef,o.entry===null?null:copyEntry(o.entry));
  }
  const members=i.members.filter(f=>approved.has(f.sourceRef)).map(f=>({id:f.row.id,acquiredOn:f.row.acquiredOn}));
  const memberIds=new Set(members.map(r=>r.id));
  let missingMembership=0,invoiceUnavailable=0;
  const accepted=(rows:readonly LtvFinancialFact[])=>rows.flatMap(f=>{
    if(!approved.has(f.sourceRef))return [];
    if(!memberIds.has(f.row.customerId)){missingMembership++;return [];}
    if(f.route==="linked_invoice"){
      const observed=observations.get(f.sourceRef);
      if(!observed||JSON.stringify(entryTuple(observed))!==JSON.stringify(entryTuple(f.row))){
        invoiceUnavailable++;return [];
      }
    }
    return [copyEntry(f.row)];
  });
  const revenue=accepted(i.revenue),costs=accepted(i.costs);
  const expected={membership:i.members.length,revenue:i.revenue.length,costs:i.costs.length};
  const counts={membership:members.length,revenue:revenue.length,costs:costs.length};
  const coverage={membership:degraded(i.descriptors.membership.coverage,expected.membership,counts.membership),
    revenue:degraded(i.descriptors.revenue.coverage,expected.revenue,counts.revenue),
    costs:degraded(i.descriptors.costs.coverage,expected.costs,counts.costs)};
  return {scope:{...i.scope},inventoryDigest,members,revenue,costs,
    descriptors:{membership:{...i.descriptors.membership,coverage:coverage.membership},
      revenue:{...i.descriptors.revenue,coverage:coverage.revenue},costs:{...i.descriptors.costs,coverage:coverage.costs}},
    diagnostics:{expected,accepted:counts,coverage,missingDecision:all.length-approved.size,missingMembership,invoiceUnavailable}};
}
