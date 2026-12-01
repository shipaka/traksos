import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {conflict,forbidden,type AuthUser} from '../http/router.ts';
import {partFailureCohort,type FailureCohortPolicy} from '../domain/partFailureCohort.ts';
import type {ApprovedFailureReport,FailurePublication,FailureReportResult} from './partFailurePolicyReport.ts';

export interface PublicationAuthority {
  /** Must verify live session, current owner, original historical vehicle
   * cohort, approved policy and privacy across ALL linked scopes/actors,
   * including existing reservations. All calls use the locked DB transaction.
   * For replay/finalize permit only this exact previously reserved ID.
   * Return a stable grant/cohort revision, never a bearer token. No default. */
  authorize(q:Queryable,actor:AuthUser,scopeId:string,report:ApprovedFailureReport,
    phase:'reserve'|'replay'|'finalize',publicationId:string|null):Promise<string|null>;
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const key=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=160&&x===x.trim()&&!/[\x00-\x1f\x7f]/.test(x);
const revision=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=512&&x===x.trim();
const allowed=(a:AuthUser)=>uuid(a.id)&&a.status==='active'&&a.owner_id===null&&a.roles.length===1&&a.roles[0]==='client';
const count=z.number().int().min(0).max(100000);
const part=z.object({manufacturerId:z.string(),articleId:z.string(),variantId:z.string()}).strict();
const causes=z.object({manufacturing:count,installation:count,operation:count,external:count,other:count,unknown:count}).strict();
const aggregate=z.object({part,metric:z.enum(['days','km']),threshold:z.number().int().positive(),
  installedFrom:z.string(),installedBefore:z.string(),asOf:z.string(),
  confirmedInstallations:count,earlyFailure:count,reachedThreshold:count,pendingFollowup:count,
  unknownOutcome:count,excludedUnconfirmed:count,earlyFailureCauses:causes.nullable(),
  observedBounds:z.object({minimumNumerator:count,maximumNumerator:count,denominator:count}).strict().nullable()}).strict();
const dto=z.union([
  z.object({status:z.literal('available'),report:aggregate}).strict(),
  z.object({status:z.enum(['partial','unavailable','insufficient_sample']),report:z.null()}).strict()
]);
function policyKey(p:FailureCohortPolicy){
  return JSON.stringify([p.part.manufacturerId,p.part.articleId,p.part.variantId,p.metric,p.threshold,p.installedFrom,p.installedBefore,p.asOf]);
}
export function failurePublicationHash(p:FailureCohortPolicy){
  partFailureCohort(p,[]);
  return createHash('sha256').update(policyKey(p)).digest('hex');
}
export function validateFailurePublication(value:unknown,policy:FailureCohortPolicy):FailureReportResult{
  const parsed=dto.safeParse(value);
  if(!parsed.success)throw conflict('invalid_failure_publication');
  const r=parsed.data;
  if(r.status!=='available')return r as FailureReportResult;
  const a=r.report,b=a.observedBounds;
  if(policyKey(a)!==policyKey(policy)||a.confirmedInstallations<2||
    a.confirmedInstallations+a.excludedUnconfirmed>100000||
    a.earlyFailure+a.reachedThreshold+a.pendingFollowup+a.unknownOutcome!==a.confirmedInstallations||
    !b||b.denominator!==a.confirmedInstallations||b.minimumNumerator!==a.earlyFailure||
    b.maximumNumerator!==a.earlyFailure+a.pendingFollowup+a.unknownOutcome||
    (a.earlyFailureCauses!==null&&Object.values(a.earlyFailureCauses).reduce((s,n)=>s+n,0)!==a.earlyFailure))
    throw conflict('invalid_failure_publication');
  // Strict parsing strips no hidden fields: any extra property is rejected.
  return r as FailureReportResult;
}
interface Stored {
  publication_id:string;actor_id:string;policy_hash:string;access_revision:string;
  state:'reserved'|'published';result:unknown;
}
const lock=async(q:Queryable)=>{
  // One global lock namespace for this candidate across organizations.
  // Privacy adapter must inspect the same ledger under this lock.
  await q.query('set transaction isolation level read committed');
  await q.query('select pg_advisory_xact_lock(1953653107, 913)');
};
const row=(q:Queryable,scopeId:string,reportId:string)=>q.one<Stored>(
  'select publication_id,actor_id,policy_hash,access_revision,state,result from fleet_part_failure_publications where organization_id=$1 and report_id=$2',
  [scopeId,reportId]);

/** One-shot publication. Interrupted reservations are consumed permanently.
 * No recomputation after a publication or crash. Only aggregate DTO stored.
 * No remote calls or nested pool acquisition while holding the global lock. */
export class PartFailurePublication implements FailurePublication {
  constructor(private readonly db:Db,private readonly authority:PublicationAuthority){}
  async publish(actor:AuthUser,scopeId:string,report:ApprovedFailureReport,compute:()=>Promise<FailureReportResult>){
    if(this.db.driver!=='pg'||!allowed(actor)||!uuid(scopeId)||!key(report.id))throw forbidden();
    const p={...report.policy,part:{...report.policy.part}},reportId=report.id;
    const hash=failurePublicationHash(p),approved={id:reportId,policy:p};
    const proposedId=randomUUID();
    const authorize=(q:Queryable,phase:'reserve'|'replay'|'finalize',publicationId:string|null)=>
      this.authority.authorize(q,actor,scopeId,{id:approved.id,policy:{...p,part:{...p.part}}},phase,publicationId);
    const reserved=await this.db.tx(async q=>{
      await lock(q);
      const old=await row(q,scopeId,reportId);
      if(old){
        if(old.actor_id!==actor.id||old.policy_hash!==hash||!uuid(old.publication_id))throw forbidden();
        const access=await authorize(q,'replay',old.publication_id);
        if(!revision(access)||access!==old.access_revision)throw forbidden();
        if(old.state!=='published')throw conflict('failure_publication_reserved');
        return {kind:'replay' as const,result:validateFailurePublication(old.result,p)};
      }
      const access=await authorize(q,'reserve',null);
      if(!revision(access))throw forbidden();
      const overlap=await q.one(`select publication_id from fleet_part_failure_publications
        where organization_id=$1 and manufacturer_id=$2 and article_id=$3 and variant_id=$4
        and installed_from < $6::date and installed_before > $5::date limit 1`,
        [scopeId,p.part.manufacturerId,p.part.articleId,p.part.variantId,p.installedFrom,p.installedBefore]);
      if(overlap)throw forbidden();
      const inserted=await q.one<{publication_id:string}>(`insert into fleet_part_failure_publications
        (organization_id,report_id,publication_id,actor_id,policy_hash,access_revision,manufacturer_id,article_id,variant_id,installed_from,installed_before)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11::date) returning publication_id`,
        [scopeId,reportId,proposedId,actor.id,hash,access,p.part.manufacturerId,p.part.articleId,p.part.variantId,p.installedFrom,p.installedBefore]);
      if(inserted?.publication_id!==proposedId)throw conflict('invalid_failure_publication');
      return {kind:'reserved' as const,access};
    });
    if(reserved.kind==='replay')return reserved.result;
    // Reservation is already committed. Any failure below consumes the
    // slot; never retry the computation implicitly, including after restart.
    const result=validateFailurePublication(await compute(),p);
    return this.db.tx(async q=>{
      await lock(q);
      const old=await row(q,scopeId,reportId);
      if(!old||old.publication_id!==proposedId||old.actor_id!==actor.id||old.policy_hash!==hash||
        old.access_revision!==reserved.access||old.state!=='reserved'||old.result!==null)throw forbidden();
      const access=await authorize(q,'finalize',proposedId);
      if(!revision(access)||access!==reserved.access)throw forbidden();
      const saved=await q.one<{result:unknown}>(`update fleet_part_failure_publications set state='published',
        result=$4::jsonb,published_at=clock_timestamp()
        where organization_id=$1 and report_id=$2 and publication_id=$3 and state='reserved'
        returning result`,[scopeId,reportId,proposedId,JSON.stringify(result)]);
      if(!saved)throw conflict('invalid_failure_publication');
      return validateFailurePublication(saved.result,p);
    });
  }
}
