import {HttpError,notFound,forbidden} from './router.ts';
export type TechDocumentIngressLane='search'|'source';
export type TechDocumentIngress={lane:TechDocumentIngressLane;bodyLimit:number};
export function classifyTechDocumentIngress(method:string,path:string):TechDocumentIngress|null{
  if(method!=='POST')return null;
  if(/^\/api\/techbase\/documents\/search\/?$/.test(path))return {lane:'search',bodyLimit:4096};
  if(/^\/api\/techbase\/documents\/source\/?$/.test(path))return {lane:'source',bodyLimit:1024};
  return null;
}
export interface TechDocumentIngressGate{
  enabled():boolean;
  /** Real global and trusted network admission, before body consumption.
   * Must not use untrusted forwarded headers as network identity. */
  admitBeforeBody(lane:TechDocumentIngressLane):Promise<boolean>;
}
export async function guardTechDocumentIngress(method:string,path:string,headers:{authorization?:unknown;
  'content-length'?:unknown;'content-type'?:unknown;'transfer-encoding'?:unknown},gate:TechDocumentIngressGate):Promise<TechDocumentIngress|null>{
  if(!/^\/api\/techbase\/documents(?:\/|$)/.test(path))return null;
  const r=classifyTechDocumentIngress(method,path);
  if(!r||gate.enabled()!==true)throw notFound();
  if(typeof headers.authorization!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(headers.authorization))throw forbidden();
  const length=headers['content-length'];
  if(length!==undefined&&(typeof length!=='string'||!/^\d{1,10}$/.test(length)||Number(length)>r.bodyLimit))throw new HttpError(413,'too_large');
  if(typeof headers['content-type']!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type']))
    throw new HttpError(415,'unsupported_media_type');
  if(length!==undefined&&headers['transfer-encoding']!==undefined)throw new HttpError(400,'ambiguous_body');
  if(await gate.admitBeforeBody(r.lane)!==true)throw new HttpError(429,'tech_document_search_limit');
  if(gate.enabled()!==true)throw notFound();
  return r;
}
