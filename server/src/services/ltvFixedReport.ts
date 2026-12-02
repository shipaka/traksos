import { createHash } from "node:crypto";
import { readLtvCohortSnapshot, type LtvCohortScope, type LtvSnapshotManifest,
  type LtvSnapshotApproval, type LtvSnapshotSource } from "./ltvCohortSnapshot.ts";
import type { ObservedLtv } from "../domain/customerLifetimeValue.ts";

export interface LtvReadAuthority {
  actorId:string; sessionId:string; authorityEpoch:string; scopeId:string;
  permission:"financial_analytics_ltv";
}
export interface LtvFixedPlan {
  scope:LtvCohortScope;
  manifestDigest:string;
  minimumCustomers:number;
  disclosurePolicyRevision:string;
  validUntilMs:number;
  approvedOutputDigest:string;
}
export interface LtvFixedReport {
  status:"observed";
  methodology:"observed-ltv-v1";
  releaseId:string;
  currency:string;
  cohortStart:string; cohortEnd:string; observedThrough:string;
  customers:number;
  confirmedFeesMinor:string; confirmedRefundsMinor:string; netRevenueMinor:string;
  observedLtv:{numeratorMinor:string;denominator:number};
  attributableCostsMinor:string|null; contributionMinor:string|null;
}
export interface LtvFixedProvider {
  source:LtvSnapshotSource;
  approval:LtvSnapshotApproval;
  // Only the current, independently selected immutable release for this authority.
  selected(scopeId:string):Promise<LtvFixedPlan|null>;
  // Shared durable actor AND global budget before any release/source read.
  reserveRead(authority:Readonly<LtvReadAuthority>):Promise<boolean>;
  // Separate, cross-report disclosure authority: minimum size alone is insufficient.
  // Must account for dominant contributors, overlapping cohorts, complements,
  // historical releases, and exact metric combinations across all reports.
  authorizeDisclosure(input:Readonly<{scopeId:string;releaseId:string;manifestDigest:string;
    policyRevision:string;outputDigest:string}>):Promise<boolean>;
}
export interface LtvPresentationCapability {
  status:"available"; scopeKey:string; generation:string; releaseId:string;
  cohortStart:string; cohortEnd:string; observedThrough:string; validUntilMs:number;
}
export interface LtvExpectedBinding {
  scopeKey:string; generation:string;
}
export type LtvFixedRead={status:"ok";report:LtvFixedReport;presentation:LtvPresentationCapability}|
  {status:"unavailable"|"denied"|"limited"};
const key=(s:string)=>typeof s==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s);
const hash=(s:string)=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
function digest(value:unknown):string {return createHash("sha256").update(JSON.stringify(value)).digest("hex");}
function scopeTuple(s:LtvCohortScope) {
  return [s.scopeId,s.cohortStart,s.cohortEnd,s.observedThrough,s.currency,s.methodologyRevision,s.releaseId];
}
export function ltvManifestCommitment(m:LtvSnapshotManifest):string {
  const stream=(s:LtvSnapshotManifest["membership"])=>[s.sourceId,s.revision,s.coverage,s.count,s.digest];
  return digest(["ltv-manifest-v1",scopeTuple(m),stream(m.membership),stream(m.revenue),stream(m.costs)]);
}
function planTuple(p:Omit<LtvFixedPlan,"approvedOutputDigest">) {
  return [scopeTuple(p.scope),p.manifestDigest,p.minimumCustomers,p.disclosurePolicyRevision,p.validUntilMs];
}
export function ltvOutputCommitment(p:Omit<LtvFixedPlan,"approvedOutputDigest">,report:LtvFixedReport):string {
  return digest(["ltv-disclosure-v1",planTuple(p),report]);
}
function planIdentity(p:LtvFixedPlan):string {return JSON.stringify([planTuple(p),p.approvedOutputDigest]);}
function authorityIdentity(a:LtvReadAuthority|null):string|null {
  if(!a||![a.actorId,a.sessionId,a.authorityEpoch,a.scopeId].every(key)||a.permission!=="financial_analytics_ltv")return null;
  return JSON.stringify([a.actorId,a.sessionId,a.authorityEpoch,a.scopeId,a.permission]);
}
const msk=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"});
function closedDay(ms:number,through:string):boolean {
  if(!Number.isSafeInteger(ms)||ms<0||ms>8640000000000000||!/^\d{4}-\d{2}-\d{2}$/.test(through))return false;
  const n=Date.parse(through+"T00:00:00.000Z");
  if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==through)return false;
  const parts=msk.formatToParts(new Date(ms));
  const part=(type:string)=>parts.find(p=>p.type===type)?.value;
  return through < [part("year"),part("month"),part("day")].join("-");
}
function validPlan(p:LtvFixedPlan,scopeId:string,now:number):boolean {
  return p.scope.scopeId===scopeId&&key(p.scope.releaseId)&&key(p.scope.methodologyRevision)&&
    hash(p.manifestDigest)&&hash(p.approvedOutputDigest)&&key(p.disclosurePolicyRevision)&&
    Number.isSafeInteger(p.minimumCustomers)&&p.minimumCustomers>=5&&p.minimumCustomers<=100000&&
    Number.isSafeInteger(p.validUntilMs)&&p.validUntilMs>now&&closedDay(now,p.scope.observedThrough);
}
export function projectLtvFixedReport(p:Pick<LtvFixedPlan,"scope"|"minimumCustomers">,r:ObservedLtv):LtvFixedReport|null {
  const s=p.scope;
  if(r.status!=="observed"||r.customers===null||r.customers<p.minimumCustomers||
    r.currency!==s.currency||r.cohortStart!==s.cohortStart||r.cohortEnd!==s.cohortEnd||
    r.observedThrough!==s.observedThrough||r.confirmedFeesMinor===null||r.confirmedRefundsMinor===null||
    r.netRevenueMinor===null||r.observedLtv===null||r.observedLtv.denominator!==r.customers||
    r.observedLtv.numeratorMinor!==r.netRevenueMinor)return null;
  return {status:"observed",methodology:"observed-ltv-v1",releaseId:s.releaseId,currency:r.currency,
    cohortStart:r.cohortStart,cohortEnd:r.cohortEnd,observedThrough:r.observedThrough,
    customers:r.customers,confirmedFeesMinor:r.confirmedFeesMinor,confirmedRefundsMinor:r.confirmedRefundsMinor,
    netRevenueMinor:r.netRevenueMinor,observedLtv:{...r.observedLtv},
    attributableCostsMinor:r.attributableCostsMinor,contributionMinor:r.contributionMinor};
}
export async function readLtvFixedReport(provider:LtvFixedProvider,
  liveAuthority:()=>Promise<LtvReadAuthority|null>,now:()=>number=Date.now,
  expected?:Readonly<LtvExpectedBinding>):Promise<LtvFixedRead> {
  const binding=expected?{scopeKey:expected.scopeKey,generation:expected.generation}:null;
  if(binding&&(!hash(binding.scopeKey)||!hash(binding.generation)))return {status:"unavailable"};
  const initial=await liveAuthority();
  const identity=authorityIdentity(initial);
  if(!initial||!identity)return {status:"denied"};
  const a=Object.freeze({...initial});
  const stillAuthorized=async()=>authorityIdentity(await liveAuthority())===identity;
  if(await provider.reserveRead(a)!==true)return {status:"limited"};
  if(!await stillAuthorized())return {status:"denied"};
  const selection=await provider.selected(a.scopeId);
  if(!selection)return {status:"unavailable"};
  const p={...selection,scope:Object.freeze({...selection.scope})};
  const started=now();
  if(!validPlan(p,a.scopeId,started))return {status:"unavailable"};
  const pinned=planIdentity(p);
  const scopeKey=digest(["ltv-view-scope-v1",a.actorId,a.sessionId,a.scopeId]);
  const generation=digest(["ltv-view-generation-v1",identity,pinned]);
  // This is a consistency fence, not authorization or proof of prior discovery.
  // Never choose a different scope/plan from client input.
  if(binding&&(binding.scopeKey!==scopeKey||binding.generation!==generation))
    return {status:"unavailable"};
  const pinnedApproval:LtvSnapshotApproval={
    async current(scope){
      const m=await provider.approval.current(scope);
      return m&&ltvManifestCommitment(m)===p.manifestDigest?m:null;
    },
  };
  if(!await stillAuthorized())return {status:"denied"};
  const snapshot=await readLtvCohortSnapshot(p.scope,pinnedApproval,provider.source);
  if(snapshot.status!=="calculated")return {status:"unavailable"};
  if(!await stillAuthorized())return {status:"denied"};
  const report=projectLtvFixedReport(p,snapshot.report);
  if(!report)return {status:"unavailable"};
  const outputDigest=ltvOutputCommitment(p,report);
  if(outputDigest!==p.approvedOutputDigest)return {status:"unavailable"};
  if(await provider.authorizeDisclosure(Object.freeze({scopeId:a.scopeId,releaseId:p.scope.releaseId,
    manifestDigest:p.manifestDigest,policyRevision:p.disclosurePolicyRevision,outputDigest}))!==true)
    return {status:"unavailable"};
  const current=await provider.selected(a.scopeId);
  if(!current||planIdentity(current)!==pinned||!await pinnedApproval.current(p.scope))return {status:"unavailable"};
  if(!await stillAuthorized())return {status:"denied"};
  const finished=now();
  if(finished<started||!validPlan(p,a.scopeId,finished))return {status:"unavailable"};
  // Discovery emits metadata only; the bound report route echoes the exact
  // checked identifiers with the report. Never echo unverified client values.
  const presentation:LtvPresentationCapability={
    status:"available",
    scopeKey,generation,
    releaseId:report.releaseId,cohortStart:report.cohortStart,cohortEnd:report.cohortEnd,
    observedThrough:report.observedThrough,validUntilMs:Math.min(p.validUntilMs,finished+60_000),
  };
  return {status:"ok",report,presentation};
}
