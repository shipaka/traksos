import {Router,HttpError,bad,forbidden,notFound,type AuthedCtx} from './router.ts';
import {sha256} from '../util.ts';
import type {AuthService} from '../services/auth.ts';
import {parseTechDocumentSource,type TechDocumentSourceService} from '../services/techDocumentSourceService.ts';
import type {TechDocumentSearchGate} from './techDocumentSearchRoutes.ts';

export function registerTechDocumentSourceRoutes(r:Router,auth:Pick<AuthService,'authenticate'>,
  source:Pick<TechDocumentSourceService,'read'>,gate:TechDocumentSearchGate){
  if(typeof gate?.enabled!=='function'||typeof gate?.admit!=='function')throw Error('technical source gate required');
  r.post('/api/techbase/documents/source',true,async(c:AuthedCtx)=>{
    if(gate.enabled()!==true)throw notFound();
    const token=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(typeof c.headers.authorization==='string'?c.headers.authorization:'')?.[1];
    if(!token||!c.user||c.query.toString())throw forbidden();
    if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>1024)throw new HttpError(413,'too_large');
    if(typeof c.headers['content-type']!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(c.headers['content-type']))throw bad('tech_document_source_media');
    const user=await auth.authenticate(token);
    if(!user||user.id!==c.user.id||user.status!=='active'||user.roles.length!==1)throw forbidden();
    const actor={userId:user.id,sessionId:sha256(token)};
    if(await gate.admit(actor)!==true)throw new HttpError(429,'tech_document_search_limit');
    const result=await source.read(actor,user,parseTechDocumentSource(c.body));
    const live=await auth.authenticate(token);
    if(gate.enabled()!==true||!live||live.id!==user.id||live.status!=='active'||live.roles.length!==1||
      live.roles[0]!==user.roles[0])throw forbidden();
    return result;
  });
}
