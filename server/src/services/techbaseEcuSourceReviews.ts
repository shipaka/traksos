import type { Db,Queryable } from '../db/index.ts';
import { conflict,forbidden,notFound,bad } from '../http/router.ts';
import { config } from '../config.ts';
import { readEcuSnapshot } from '../domain/techbaseEcuIndex.ts';
import { ecuRowDigest,validDay,type SourceReview } from '../domain/techbaseEcuSourceRights.ts';

export type VerifiedSourceDecision={decisionId:string;rowDigest:string;evidenceId:string;expectedRevision:number}
  & ({action:'grant';snapshotId:string;reviewedOn:string;validUntil:string}|{action:'revoke'});
/** Trusted server-only authority: must independently authenticate the issuer,
 * verify rights to show these exact metadata and evidence, technical review,
 * validity, revocation and decision integrity. No user JSON adapter. */
export type VerifySourceDecision=(decisionId:string)=>Promise<VerifiedSourceDecision|null>;
const identifier=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9._:/-]{1,120}$/.test(s);
const hash=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);

export async function latestSourceReviews(q:Queryable,digests:readonly string[]):Promise<SourceReview[]>{
  if(!digests.length)return [];
  if(digests.length>1000||digests.some(d=>!hash(d)))throw bad('invalid_source_review_scope');
  return q.query<SourceReview>(
    `select distinct on(row_digest) row_digest as "rowDigest",revision,action,
      to_char(reviewed_on,'YYYY-MM-DD') as "reviewedOn",to_char(valid_until,'YYYY-MM-DD') as "validUntil"
      from techbase_ecu_source_reviews where row_digest=any($1::text[]) order by row_digest,revision desc`,
    [[...new Set(digests)]]);
}

export class TechbaseEcuSourceReviews{
  constructor(private db:Db,private verify:VerifySourceDecision,private now:()=>Date=()=>new Date()){}
  /** Internal ingestion only; do not expose as an HTTP write endpoint. */
  async ingest(decisionId:string){
    if(config.sandboxInstance||this.db.driver!=='pg'||!identifier(decisionId))throw forbidden();
    const d=await this.verify(decisionId);
    if(!d||d.decisionId!==decisionId||!hash(d.rowDigest)||!identifier(d.evidenceId)||
      !Number.isSafeInteger(d.expectedRevision)||d.expectedRevision<0||d.expectedRevision>=2147483647||
      (d.action!=='grant'&&d.action!=='revoke'))throw forbidden('Нет подтверждённого решения по источнику');
    const today=this.now().toISOString().slice(0,10);
    if(d.action==='grant'&&(!uuid(d.snapshotId)||!validDay(d.reviewedOn)||!validDay(d.validUntil)||
      d.reviewedOn>today||d.validUntil<=today||d.validUntil<=d.reviewedOn))throw bad('invalid_review_validity');
    return this.db.tx(async q=>{
      const lock=await q.one('select generation from techbase_ecu_index_state where singleton=true for update');
      if(!lock)throw Error('ecu_index_state_missing');
      const prev=await q.one<{row_digest:string;revision:number;action:string;evidence_id:string;snapshot_id:string|null;reviewed_on:string|null;valid_until:string|null}>(
        `select row_digest,revision,action,evidence_id,snapshot_id,to_char(reviewed_on,'YYYY-MM-DD') as reviewed_on,
          to_char(valid_until,'YYYY-MM-DD') as valid_until from techbase_ecu_source_reviews where decision_id=$1`,[decisionId]);
      if(prev){
        if(prev.row_digest!==d.rowDigest||prev.revision!==d.expectedRevision+1||prev.action!==d.action||
          prev.evidence_id!==d.evidenceId||prev.snapshot_id!==(d.action==='grant'?d.snapshotId:null)||
          prev.reviewed_on!==(d.action==='grant'?d.reviewedOn:null)||prev.valid_until!==(d.action==='grant'?d.validUntil:null))
          throw conflict('source_decision_reused');
        return {rowDigest:d.rowDigest,revision:prev.revision,action:d.action};
      }
      const latest=(await latestSourceReviews(q,[d.rowDigest]))[0];
      if((latest?.revision??0)!==d.expectedRevision)throw conflict('source_review_changed');
      if(d.action==='revoke'&&(!latest||latest.action==='revoke'))throw conflict('source_not_granted');
      if(d.action==='grant'){
        const s=await q.one<{payload:unknown;payload_digest:string}>('select payload,payload_digest from techbase_ecu_snapshots where id=$1',[d.snapshotId]);
        const snapshot=s&&readEcuSnapshot(s.payload,s.payload_digest,today);
        const row=snapshot&&snapshot.rows.find(r=>ecuRowDigest(r)===d.rowDigest);
        if(!row||row.reviewedOn>d.reviewedOn)throw notFound('Точная проверяемая запись не найдена');
      }
      const revision=d.expectedRevision+1;
      await q.query('insert into techbase_ecu_source_reviews(row_digest,revision,decision_id,snapshot_id,action,reviewed_on,valid_until,evidence_id) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [d.rowDigest,revision,decisionId,d.action==='grant'?d.snapshotId:null,d.action,d.action==='grant'?d.reviewedOn:null,d.action==='grant'?d.validUntil:null,d.evidenceId]);
      await q.query('insert into audit_log(actor_id,action,target,data) values(null,$1,$2,$3)',
        ['techbase.ecu_source_'+d.action,d.rowDigest,{revision,decisionId,evidenceId:d.evidenceId}]);
      return {rowDigest:d.rowDigest,revision,action:d.action};
    });
  }
}
