import {calculateObservedLtv,type AcquiredCustomer,type LtvEntry} from "../domain/customerLifetimeValue.ts";
import {ltvStreamDigest,type LtvCohortScope,type LtvSnapshotManifest,type LtvStreamManifest} from "./ltvCohortSnapshot.ts";
import {ltvManifestCommitment,ltvOutputCommitment,projectLtvFixedReport,type LtvFixedPlan,type LtvFixedReport} from "./ltvFixedReport.ts";

export const LTV_PUBLISHED_MEMBER_LIMIT=5000;
export const LTV_PUBLISHED_ENTRY_LIMIT=20000;
export const LTV_PUBLISHED_PAYLOAD_BYTES=6*1024*1024;
type Descriptor=Omit<LtvStreamManifest,"count"|"digest">;
export interface LtvPreparationInput {
  scope:LtvCohortScope;
  members:readonly AcquiredCustomer[];
  revenue:readonly LtvEntry[];
  costs:readonly LtvEntry[];
  descriptors:{membership:Descriptor;revenue:Descriptor;costs:Descriptor};
  minimumCustomers:number;
  disclosurePolicyRevision:string;
  validUntilMs:number;
}
export interface LtvPreparedRelease {
  // Draft only. Independent reviewers must reconstruct and verify these values.
  status:"review_required"|"not_publishable";
  scope:LtvCohortScope;
  payload:{members:AcquiredCustomer[];revenue:LtvEntry[];costs:LtvEntry[]};
  manifest:LtvSnapshotManifest;
  manifestDigest:string;
  proposedPlan:LtvFixedPlan|null;
  proposedReport:LtvFixedReport|null;
}
const key=(s:string)=>typeof s==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(s);
const sortId=(a:{id:string},b:{id:string})=>a.id<b.id?-1:a.id>b.id?1:0;
const dateMsk=(now:number)=>{
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(now));
  return ["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value).join("-");
};
const entry=(r:LtvEntry):LtvEntry=>({id:r.id,customerId:r.customerId,currency:r.currency,
  recognizedOn:r.recognizedOn,kind:r.kind,minor:r.minor,
  ...(r.originalFeeId===undefined?{}:{originalFeeId:r.originalFeeId})});
/** Build deterministic review material, NEVER a publication/approval.
 * The upstream inventory, recognition, costs and coverage must be verified
 * independently; digesting supplied data does not turn it into bank evidence.
 */
export function prepareLtvRelease(input:LtvPreparationInput,now:number):LtvPreparedRelease{
  const {scope:s}=input;
  const scope:LtvCohortScope={scopeId:s.scopeId,releaseId:s.releaseId,methodologyRevision:s.methodologyRevision,
    currency:s.currency,cohortStart:s.cohortStart,cohortEnd:s.cohortEnd,observedThrough:s.observedThrough};
  if(scope.currency!=="RUB"||!Number.isSafeInteger(now)||now<0||now>8640000000000000||
    scope.observedThrough>=dateMsk(now)||!Number.isSafeInteger(input.validUntilMs)||
    input.validUntilMs<=now||input.validUntilMs>8640000000000000||
    !Number.isSafeInteger(input.minimumCustomers)||input.minimumCustomers<5||
    input.minimumCustomers>LTV_PUBLISHED_MEMBER_LIMIT||!key(input.disclosurePolicyRevision)||
    !Array.isArray(input.members)||!Array.isArray(input.revenue)||!Array.isArray(input.costs)||
    input.members.length>LTV_PUBLISHED_MEMBER_LIMIT||
    input.revenue.length+input.costs.length>LTV_PUBLISHED_ENTRY_LIMIT)
    throw new Error("invalid LTV publication draft");
  const payload={
    members:input.members.map(r=>({id:r.id,acquiredOn:r.acquiredOn})).sort(sortId),
    revenue:input.revenue.map(entry).sort(sortId),
    costs:input.costs.map(entry).sort(sortId),
  };
  if(Buffer.byteLength(JSON.stringify(payload),"utf8")>LTV_PUBLISHED_PAYLOAD_BYTES)
    throw new Error("LTV publication payload too large");
  const stream=(kind:"membership"|"revenue"|"costs",rows:readonly(AcquiredCustomer|LtvEntry)[]):LtvStreamManifest=>{
    const d=input.descriptors[kind];
    const m={sourceId:d.sourceId,revision:d.revision,coverage:d.coverage,count:rows.length};
    return {...m,digest:ltvStreamDigest(scope,kind,m,rows)};
  };
  const manifest:LtvSnapshotManifest={...scope,membership:stream("membership",payload.members),
    revenue:stream("revenue",payload.revenue),costs:stream("costs",payload.costs)};
  const manifestDigest=ltvManifestCommitment(manifest);
  const observed=calculateObservedLtv({...scope,members:payload.members,entries:[...payload.revenue,...payload.costs],
    membershipCoverage:manifest.membership.coverage,revenueCoverage:manifest.revenue.coverage,
    costCoverage:manifest.costs.coverage});
  const base={scope,manifestDigest,minimumCustomers:input.minimumCustomers,
    disclosurePolicyRevision:input.disclosurePolicyRevision,validUntilMs:input.validUntilMs};
  const proposedReport=projectLtvFixedReport(base,observed);
  return {status:proposedReport?"review_required":"not_publishable",scope,payload,manifest,manifestDigest,
    proposedPlan:proposedReport?{...base,approvedOutputDigest:ltvOutputCommitment(base,proposedReport)}:null,proposedReport};
}
