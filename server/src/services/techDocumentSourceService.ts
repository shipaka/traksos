import {z} from 'zod';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {TECHBASE_CATALOG,techBaseAudience} from '../domain/techbase.ts';
import {safeTechDocumentLink} from '../domain/techDocumentSearch.ts';
import {techLinkDigest,type TechRevisionReadGate} from './techRevisionReadGate.ts';
import type {TechRevisionActor} from './techRevisionStore.ts';
import type {TechDocumentSearchPolicy} from './techDocumentSearchService.ts';

const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/);
const schema=z.object({audience:z.enum(['driver','master']),documentId:id}).strict();
export function parseTechDocumentSource(raw:unknown){
  const v=schema.safeParse(raw);
  if(!v.success)throw bad('tech_document_source_invalid','Проверьте выбранный документ');
  return v.data;
}
/** Re-resolve the current permitted link rather than trust stale search metadata.
 * Revision ID is the TechBase record identity, not the OEM document edition.
 * No document bytes, evidence references, reviewer IDs or VIN are returned. */
export class TechDocumentSourceService{
  constructor(private revisions:Pick<TechRevisionReadGate,'read'>,private policy:TechDocumentSearchPolicy){
    if(typeof revisions?.read!=='function'||typeof policy?.authorize!=='function')throw Error('canonical source authority required');
  }
  async read(actor:TechRevisionActor,user:AuthUser,raw:unknown){
    const c=parseTechDocumentSource(raw);
    if(actor.userId!==user.id||!/^[a-f0-9]{64}$/.test(actor.sessionId)||user.status!=='active'||
      user.roles.length!==1||!techBaseAudience(user.roles).includes(c.audience)||
      await this.policy.authorize(actor,user,c.audience)!==true)throw forbidden();
    const known=TECHBASE_CATALOG.find(d=>d.id===c.documentId&&d.audience===c.audience);
    if(!known)throw notFound();
    const current=await this.revisions.read(actor,c.documentId);
    if(!current||current.document.id!==known.id||techLinkDigest(current.document)!==techLinkDigest(known)||
      !id.safeParse(current.revisionId).success||!Number.isSafeInteger(current.sequence)||current.sequence<1||current.sequence>10000)throw notFound();
    const link=safeTechDocumentLink(current.document.url);
    if(!link||await this.policy.authorize(actor,user,c.audience)!==true)throw notFound();
    return {documentId:known.id,title:known.title,source:known.source,reviewedOn:known.reviewedOn,
      techbaseRevision:current.revisionId,recordSequence:current.sequence,documentRevision:null,license:null,
      rights:'current_link_gate' as const,access:known.access,link,
      vinCompatibility:'unknown' as const,ecuCompatibility:'unknown' as const};
  }
}
