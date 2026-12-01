import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import { techBaseForRoles, type TechDocument } from '../domain/techbase.ts';
import { projectTechRevisions, type TechRevisionRecord } from '../domain/techRevisionAudit.ts';
import { readTechRevisionHistory, type TechRevisionActor } from './techRevisionStore.ts';

/** Explicit versioned canonical serialization. Any visible metadata change needs review. */
export function techLinkDigest(doc:TechDocument):string {
  const fields=['tech-link-v1',doc.id,doc.title,doc.audience,doc.kind,doc.vehicleMake,
    [...doc.models],doc.modelYearFrom??null,doc.modelYearTo??null,doc.componentMake,doc.system,
    doc.type,doc.language,doc.source,doc.url,doc.access,doc.applicability,doc.warning,doc.reviewedOn];
  return createHash('sha256').update(JSON.stringify(fields),'utf8').digest('hex');
}
export interface TechLinkReadAuthority {
  /** Live authenticated actor + existing canonical role/entitlement lookup in transaction.
   * Return null for revoked, expired, inactive or preview-only session. */
  roles(q:Queryable,actor:TechRevisionActor):Promise<readonly string[]|null>;
  /** Must verify actual current source and rights, exact revision/digest, session and
   * entitlement under compatible locks. Never infer permission from stored IDs alone. */
  authorizeCurrent(q:Queryable,input:{actor:TechRevisionActor;document:TechDocument;
    record:TechRevisionRecord;digest:string}):Promise<boolean>;
}
export type TechLinkReadResult={document:TechDocument;revisionId:string;sequence:number}|null;

/** Unmounted candidate; never fall back to static links when this gate is enabled. */
export class TechRevisionReadGate {
  constructor(private db:Db,private authority:TechLinkReadAuthority) {
    if(db.driver!=='pg'||typeof authority?.roles!=='function'||
      typeof authority?.authorizeCurrent!=='function') throw new Error('canonical read authority required');
  }
  async read(actor:TechRevisionActor,documentId:string):Promise<TechLinkReadResult> {
    if(typeof documentId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(documentId)||
      typeof actor?.userId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(actor.userId)||
      typeof actor?.sessionId!=='string'||!actor.sessionId||actor.sessionId.length>256) return null;
    return this.db.tx(async q=>{
      // Lock order matches the writer: document, then canonical authority.
      await q.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['tech-revision:'+documentId]);
      const roles=await this.authority.roles(q,actor);
      if(!roles) return null;
      const doc=techBaseForRoles(roles).find(d=>d.id===documentId);
      if(!doc) return null;
      const {history}=await readTechRevisionHistory(q,documentId);
      const projection=projectTechRevisions(documentId,history);
      if(!projection.ok||!projection.currentRevisionId) return null;
      const record=projection.history.find(r=>r.submission.revisionId===projection.currentRevisionId);
      const digest=techLinkDigest(doc);
      if(!record||record.state!=='published'||record.submission.rightsMode!=='link_only'||
        record.submission.metadataDigest!==digest||
        record.submission.sourceReviewedOn!==doc.reviewedOn) return null;
      if(await this.authority.authorizeCurrent(q,{actor,document:doc,record,digest})!==true) return null;
      const finalRoles=await this.authority.roles(q,actor);
      if(!finalRoles||!techBaseForRoles(finalRoles).some(d=>d.id===documentId)) return null;
      // Do not return actor/reviewer/evidence identifiers or earlier editions.
      return {document:{...doc,models:[...doc.models]},revisionId:record.submission.revisionId,
        sequence:projection.lastSequence};
    });
  }
}
