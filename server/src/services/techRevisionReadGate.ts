import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import { TECHBASE_CATALOG, techBaseAudience, techBaseForRoles, type TechAudience, type TechDocument } from '../domain/techbase.ts';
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
export type TechLinkCatalog={audiences:readonly TechAudience[];documents:TechDocument[]};

// This legacy gate authorizes external link-only revisions. First-party
// inline cards have their own exact-version reader and no link-only history.
const isLinkOnlyDocument=(doc:TechDocument)=>doc.illustratedMaterial===undefined;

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
      const doc=techBaseForRoles(roles).find(d=>d.id===documentId&&isLinkOnlyDocument(d));
      if(!doc) return null;
      const candidate=await this.current(q,actor,doc);
      if(!candidate.value)return null;
      const finalRoles=await this.authority.roles(q,actor);
      if(!finalRoles||!techBaseForRoles(finalRoles).some(d=>d.id===documentId&&isLinkOnlyDocument(d))) return null;
      // Do not return actor/reviewer/evidence identifiers or earlier editions.
      return candidate.value.result;
    });
  }

  private async current(q:Queryable,actor:TechRevisionActor,doc:TechDocument) {
    const {history,bytes}=await readTechRevisionHistory(q,doc.id);
    const projection=projectTechRevisions(doc.id,history);
    if(!projection.ok||!projection.currentRevisionId)return {bytes,value:null};
    const record=projection.history.find(r=>r.submission.revisionId===projection.currentRevisionId);
    const digest=techLinkDigest(doc);
    if(!record||record.state!=='published'||record.submission.rightsMode!=='link_only'||
      record.submission.metadataDigest!==digest||record.submission.sourceReviewedOn!==doc.reviewedOn)return {bytes,value:null};
    if(await this.authority.authorizeCurrent(q,{actor,document:doc,record,digest})!==true)return {bytes,value:null};
    return {bytes,value:{result:{document:{...doc,models:[...doc.models]},revisionId:record.submission.revisionId,
      sequence:projection.lastSequence},record,digest}};
  }
  async list(actor:TechRevisionActor,requested?:TechAudience):Promise<TechLinkCatalog|null>{
    if(requested!==undefined&&requested!=='driver'&&requested!=='master')return null;
    if(typeof actor?.userId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(actor.userId)||
      typeof actor?.sessionId!=='string'||!actor.sessionId||actor.sessionId.length>256)return null;
    // Lock the fixed catalog in deterministic order BEFORE taking any user/session locks.
    // Never accept client-controlled document lists. Bound the total candidate catalog.
    const allIds=TECHBASE_CATALOG.map(d=>d.id);
    const ids=TECHBASE_CATALOG.filter(isLinkOnlyDocument).map(d=>d.id).sort();
    if(ids.length>128||new Set(allIds).size!==allIds.length)throw Error('invalid TechBase catalog scope');
    return this.db.tx(async q=>{
      for(const id of ids)await q.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['tech-revision:'+id]);
      const roles=await this.authority.roles(q,actor);
      if(!roles)return null;
      const allowed=techBaseAudience(roles);
      if(!allowed.length||(requested&&!allowed.includes(requested)))return null;
      const candidates:NonNullable<Awaited<ReturnType<TechRevisionReadGate['current']>>['value']>[]=[];
      let bytes=0;
      for(const doc of techBaseForRoles(roles,requested).filter(isLinkOnlyDocument)){
        const candidate=await this.current(q,actor,doc);
        bytes+=candidate.bytes;
        if(bytes>8_000_000)throw Error('TechBase catalog history limit');
        if(candidate.value)candidates.push(candidate.value);
      }
      const documents:TechDocument[]=[];
      // Check rights again close to response construction, including time-limited evidence.
      for(const candidate of candidates){
        const {document}=candidate.result;
        if(await this.authority.authorizeCurrent(q,{actor,document,record:candidate.record,digest:candidate.digest})===true)
          documents.push(document);
      }
      const finalRoles=await this.authority.roles(q,actor);
      if(!finalRoles)return null;
      const audiences=techBaseAudience(finalRoles);
      if(!audiences.length||(requested&&!audiences.includes(requested)))return null;
      const finalIds=new Set(techBaseForRoles(finalRoles,requested).filter(isLinkOnlyDocument).map(d=>d.id));
      return {audiences,documents:documents.filter(d=>finalIds.has(d.id))};
    });
  }
}
