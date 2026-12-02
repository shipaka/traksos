import type {Db} from "../db/index.ts";
import type {AcquiredCustomer,LtvEntry} from "../domain/customerLifetimeValue.ts";
import type {LtvCohortScope,LtvSnapshotManifest,LtvStreamManifest,LtvSnapshotApproval,LtvSnapshotSource} from "./ltvCohortSnapshot.ts";
import {ltvManifestCommitment,type LtvFixedPlan,type LtvFixedProvider,type LtvReadAuthority} from "./ltvFixedReport.ts";
import {LTV_PUBLISHED_ENTRY_LIMIT,LTV_PUBLISHED_MEMBER_LIMIT,LTV_PUBLISHED_PAYLOAD_BYTES} from "./ltvReleasePreparation.ts";

export interface SharedAnalyticsReadBudget { reserve(actorId:string):Promise<boolean> }
type CurrentRow={
  scopeId:string;releaseId:string;cohortStart:string;cohortEnd:string;observedThrough:string;
  currency:string;methodologyRevision:string;manifest:unknown;manifestDigest:string;
  minimumCustomers:number;policyRevision:string;approvedOutputDigest:string;validUntilMs:string;
};
type Current={plan:LtvFixedPlan;manifest:LtvSnapshotManifest};
const key=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
const date=(v:unknown):v is string=>{
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const n=Date.parse(v+"T00:00:00.000Z");
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
};
function exact(v:unknown,keys:readonly string[]):v is Record<string,unknown>{
  return !!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&
    keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
}
const scopeKeys=["scopeId","releaseId","cohortStart","cohortEnd","observedThrough","currency","methodologyRevision"] as const;
function sameScope(a:LtvCohortScope,b:Readonly<LtvCohortScope>){
  return scopeKeys.every(k=>a[k]===b[k]);
}
function stream(v:unknown,limit:number):LtvStreamManifest|null{
  if(!exact(v,["sourceId","revision","coverage","count","digest"])||
    !key(v.sourceId)||!key(v.revision)||!hash(v.digest)||
    (v.coverage!=="complete"&&v.coverage!=="partial"&&v.coverage!=="unknown")||
    typeof v.count!=="number"||!Number.isSafeInteger(v.count)||v.count<0||v.count>limit)return null;
  return {sourceId:v.sourceId,revision:v.revision,coverage:v.coverage,count:v.count,digest:v.digest};
}
function sameStream(a:LtvStreamManifest,b:Readonly<LtvStreamManifest>){
  return a.sourceId===b.sourceId&&a.revision===b.revision&&a.coverage===b.coverage&&a.count===b.count&&a.digest===b.digest;
}
function current(row:CurrentRow|null,scopeId:string):Current|null{
  if(!row||row.scopeId!==scopeId||!key(row.releaseId)||!key(row.methodologyRevision)||row.currency!=="RUB"||
    !date(row.cohortStart)||!date(row.cohortEnd)||!date(row.observedThrough)||
    row.cohortStart>=row.cohortEnd||row.cohortEnd>row.observedThrough||
    !hash(row.manifestDigest)||!hash(row.approvedOutputDigest)||!key(row.policyRevision)||
    !Number.isSafeInteger(row.minimumCustomers)||row.minimumCustomers<5||
    row.minimumCustomers>LTV_PUBLISHED_MEMBER_LIMIT||typeof row.validUntilMs!=="string"||
    !/^[1-9][0-9]{0,15}$/.test(row.validUntilMs))return null;
  const validUntilMs=Number(row.validUntilMs);
  if(!Number.isSafeInteger(validUntilMs)||validUntilMs>8640000000000000)return null;
  const scope:LtvCohortScope={scopeId,releaseId:row.releaseId,cohortStart:row.cohortStart,cohortEnd:row.cohortEnd,
    observedThrough:row.observedThrough,currency:row.currency,methodologyRevision:row.methodologyRevision};
  const m=row.manifest;
  if(!exact(m,[...scopeKeys,"membership","revenue","costs"])||!scopeKeys.every(k=>m[k]===scope[k]))return null;
  const membership=stream(m.membership,LTV_PUBLISHED_MEMBER_LIMIT),revenue=stream(m.revenue,LTV_PUBLISHED_ENTRY_LIMIT),
    costs=stream(m.costs,LTV_PUBLISHED_ENTRY_LIMIT);
  if(!membership||!revenue||!costs||revenue.count+costs.count>LTV_PUBLISHED_ENTRY_LIMIT)return null;
  const manifest:LtvSnapshotManifest={...scope,membership,revenue,costs};
  if(ltvManifestCommitment(manifest)!==row.manifestDigest)return null;
  return {manifest,plan:{scope,manifestDigest:row.manifestDigest,minimumCustomers:row.minimumCustomers,
    disclosurePolicyRevision:row.policyRevision,approvedOutputDigest:row.approvedOutputDigest,validUntilMs}};
}
const currentSql=`
  select scope_id as "scopeId",release_id as "releaseId",
    to_char(cohort_start,'YYYY-MM-DD') as "cohortStart",to_char(cohort_end,'YYYY-MM-DD') as "cohortEnd",
    to_char(observed_through,'YYYY-MM-DD') as "observedThrough",currency,
    methodology_revision as "methodologyRevision",manifest,manifest_digest as "manifestDigest",
    minimum_customers as "minimumCustomers",policy_revision as "policyRevision",
    approved_output_digest as "approvedOutputDigest",valid_until_ms::text as "validUntilMs"
  from ltv_security.current_ltv_release where scope_id=$1`;

/** PG implementation of C/D. Reads only current independently approved
 * immutable releases. No financial writes, fallback, direct live ledger
 * aggregation, or generation of approvals from data on a request.
 */
export class LtvPublishedReleaseStore implements LtvFixedProvider {
  readonly approval:LtvSnapshotApproval;
  readonly source:LtvSnapshotSource;
  constructor(private db:Db,private budget:SharedAnalyticsReadBudget){
    this.approval={current:async scope=>{
      const r=await this.read(scope.scopeId);
      return r&&sameScope(r.plan.scope,scope)?r.manifest:null;
    }};
    this.source={
      members:async(scope,m)=>this.readRows(scope,"membership",m) as Promise<AcquiredCustomer[]>,
      entries:async(scope,kind,m)=>this.readRows(scope,kind,m) as Promise<LtvEntry[]>,
    };
  }
  private async read(scopeId:string):Promise<Current|null>{
    if(this.db.driver!=="pg"||!key(scopeId))return null;
    return current(await this.db.one<CurrentRow>(currentSql,[scopeId]),scopeId);
  }
  async selected(scopeId:string):Promise<LtvFixedPlan|null>{return (await this.read(scopeId))?.plan??null;}
  async reserveRead(a:Readonly<LtvReadAuthority>):Promise<boolean>{
    if(this.db.driver!=="pg"||a.permission!=="financial_analytics_ltv"||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(a.actorId))return false;
    return (await this.budget.reserve(a.actorId))===true;
  }
  async authorizeDisclosure(input:Parameters<LtvFixedProvider["authorizeDisclosure"]>[0]):Promise<boolean>{
    const r=await this.read(input.scopeId);
    return !!r&&r.plan.scope.releaseId===input.releaseId&&r.plan.manifestDigest===input.manifestDigest&&
      r.plan.disclosurePolicyRevision===input.policyRevision&&r.plan.approvedOutputDigest===input.outputDigest;
  }
  private async readRows(scope:Readonly<LtvCohortScope>,kind:"membership"|"revenue"|"costs",
    m:Readonly<LtvStreamManifest>):Promise<unknown[]>{
    const r=await this.read(scope.scopeId);
    if(!r||!sameScope(r.plan.scope,scope)||!sameStream(r.manifest[kind],m))throw new Error("LTV release unavailable");
    // Literal column selection only; no client-supplied SQL identifiers.
    const column=kind==="membership"?"members":kind==="revenue"?"revenue":"costs";
    const payload=await this.db.one<{rows:unknown}>(`
      select p.${column} as rows
      from ltv_security.current_ltv_release c
      join ltv_security.ltv_frozen_payloads p on p.release_id=c.release_id and p.scope_id=c.scope_id
      where c.scope_id=$1 and c.release_id=$2 and c.manifest_digest=$3
        and octet_length(p.${column}::text)<=8388608`,[scope.scopeId,scope.releaseId,r.plan.manifestDigest]);
    if(!payload||!Array.isArray(payload.rows)||payload.rows.length!==m.count||
      Buffer.byteLength(JSON.stringify(payload.rows),"utf8")>LTV_PUBLISHED_PAYLOAD_BYTES)
      throw new Error("LTV frozen payload mismatch");
    // Do not accept extra data fields from the publisher. C independently
    // verifies canonical ordering, types, row digest and all arithmetic.
    const rows=payload.rows.map((v:unknown)=>{
      if(kind==="membership"){
        if(!exact(v,["id","acquiredOn"]))throw new Error("unexpected member fields");
      }else if(!exact(v,["id","customerId","currency","recognizedOn","kind","minor",
        ...((v as Record<string,unknown>|null)?.kind==="fee_refund"?["originalFeeId"]:[])]))
        throw new Error("unexpected financial fields");
      return {...v};
    });
    return rows;
  }
}
