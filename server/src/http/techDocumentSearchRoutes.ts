import {Router,HttpError,bad,forbidden,notFound,type AuthedCtx} from './router.ts';
import {sha256} from '../util.ts';
import type {AuthService} from '../services/auth.ts';
import {parseTechDocumentSearch,type TechDocumentSearchService} from '../services/techDocumentSearchService.ts';
import type {TechRevisionActor} from '../services/techRevisionStore.ts';

export interface TechDocumentSearchGate{
  enabled():boolean;
  /** Shared persistent account/global budget, not an in-memory per-order counter. */
  admit(actor:TechRevisionActor):Promise<boolean>;
}
/** Explicitly registered only with real revision rights and live policy.
 * POST avoids putting search terms into URL history and common access logs.
 * Do not log request bodies; this endpoint is read-only. */
export function registerTechDocumentSearchRoutes(r:Router,auth:Pick<AuthService,'authenticate'>,
  search:Pick<TechDocumentSearchService,'search'>,gate:TechDocumentSearchGate){
  if(typeof gate?.enabled!=='function'||typeof gate?.admit!=='function')throw Error('technical search gate required');
  r.post('/api/techbase/documents/search',true,async(c:AuthedCtx)=>{
    if(gate.enabled()!==true)throw notFound();
    const token=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(typeof c.headers.authorization==='string'?c.headers.authorization:'')?.[1];
    if(!token||!c.user||c.query.toString())throw forbidden();
    if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>4096)throw new HttpError(413,'too_large');
    if(typeof c.headers['content-type']!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(c.headers['content-type']))throw bad('tech_document_search_media');
    const user=await auth.authenticate(token);
    if(!user||user.id!==c.user.id||user.status!=='active'||user.roles.length!==1)throw forbidden();
    const actor={userId:user.id,sessionId:sha256(token)};
    if(await gate.admit(actor)!==true)throw new HttpError(429,'tech_document_search_limit');
    const cmd=parseTechDocumentSearch(c.body);
    const result=await search.search(actor,user,cmd);
    const live=await auth.authenticate(token);
    if(gate.enabled()!==true||!live||live.id!==user.id||live.status!=='active'||live.roles.length!==1||
      live.roles[0]!==user.roles[0])throw forbidden();
    return result;
  });
}
