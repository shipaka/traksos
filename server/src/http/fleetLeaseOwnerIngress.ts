import type {IncomingMessage} from 'node:http';
import {bad,HttpError} from './router.ts';

export const LEASE_OWNER_BODY_LIMIT=4096;
const paths=new Set(['/api/fleet/lease-calendar','/api/fleet/lease-calendar-capability',
  '/api/fleet/lease-reminder-capability','/api/fleet/lease-reminder-preferences']);
function repeated(req:IncomingMessage,name:string){
  let count=0;
  for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()===name)count++;
  return count>1;
}
/** Called before generic body parsing, only after an exact mounted route
 * match. Never changes unrelated routes. Proxy framing/timeouts still needed. */
export function leaseOwnerIngress(req:IncomingMessage,url:URL):boolean{
  const path=url.pathname.replace(/\/$/,'');
  if(!paths.has(path))return false;
  if((req.url?.length??0)>512)throw bad('lease_request_target');
  for(const header of ['authorization','x-traksos-lease-binding','content-length','transfer-encoding','content-type','content-encoding'])
    if(repeated(req,header))throw bad('lease_request_headers');
  const length=req.headers['content-length'],transfer=req.headers['transfer-encoding'],encoding=req.headers['content-encoding'];
  if(length!==undefined&&(typeof length!=='string'||! /^(0|[1-9][0-9]{0,9})$/.test(length)))throw bad('lease_request_framing');
  if(transfer!==undefined&&(transfer!=='chunked'||length!==undefined))throw bad('lease_request_framing');
  if(encoding!==undefined&&encoding!=='identity')throw new HttpError(415,'lease_request_encoding');
  if(req.method==='GET'){
    if(transfer!==undefined||(length!==undefined&&length!=='0'))throw bad('lease_request_body');
    return true;
  }
  if(req.method!=='POST'||path!=='/api/fleet/lease-reminder-preferences')throw bad('lease_request_method');
  if(url.search)throw bad('lease_preference_query');
  if(length!==undefined&&Number(length)>LEASE_OWNER_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(length==='0'||(length===undefined&&transfer===undefined))throw bad('lease_preference_edit');
  const type=req.headers['content-type'];
  if(typeof type!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type))throw new HttpError(415,'lease_request_media');
  return true;
}
/** JSON.parse establishes grammar; token scanner rejects repeated DECODED
 * property names including escaped spellings before any auth/budget/write.
 * Only flat object + scalar array is later accepted by the existing schema. */
export function parseLeaseOwnerIngressBody(raw:string):unknown{
  if(typeof raw!=='string'||Buffer.byteLength(raw)>LEASE_OWNER_BODY_LIMIT)throw new HttpError(413,'too_large');
  let body:unknown;
  try{body=JSON.parse(raw);}catch{throw bad('bad_json','Тело запроса — JSON');}
  if(!body||typeof body!=='object'||Array.isArray(body))throw bad('lease_preference_edit');
  // JSON strings are atomic tokens, so braces/colons within their contents
  // cannot masquerade as keys. Nested objects are never valid in this DTO.
  const tokens=raw.match(/"(?:[^"\\]|\\[\s\S])*"|[{}:]/g)??[];
  const seen=new Set<string>();let depth=0;
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(t==='{'){if(++depth!==1)throw bad('lease_preference_edit');}
    else if(t==='}')--depth;
    else if(t.startsWith('"')&&tokens[i+1]===':'){
      const key=JSON.parse(t) as string;
      if(depth!==1||seen.has(key))throw bad('lease_duplicate_key');
      seen.add(key);
    }
  }
  return body;
}
