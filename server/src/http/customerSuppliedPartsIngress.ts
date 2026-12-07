import {HttpError,notFound,forbidden} from './router.ts';
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const base='/api/orders/('+uuid+')/customer-parts';
const exact=new RegExp('^'+base+'/?$');
const capability=new RegExp('^'+base+'/capability/?$');
const upload=new RegExp('^'+base+'/photos/?$');
const file=new RegExp('^'+base+'/photos/('+uuid+')/('+uuid+')/?$');
export type PartsIngress={orderId:string;lane:'capability'|'read'|'write'|'photo_upload'|'photo_read';bodyLimit:number};
/** Input is the parsed URL pathname used by the existing router, not raw URL. */
export function classifyCustomerPartsIngress(method:string,path:string):PartsIngress|null{
  const c=capability.exec(path);if(c&&method==='GET')return {orderId:c[1],lane:'capability',bodyLimit:0};
  const u=upload.exec(path);if(u&&method==='POST')return {orderId:u[1],lane:'photo_upload',bodyLimit:950000};
  const f=file.exec(path);if(f&&method==='GET')return {orderId:f[1],lane:'photo_read',bodyLimit:0};
  const m=exact.exec(path);
  if(m&&method==='GET')return {orderId:m[1],lane:'read',bodyLimit:0};
  if(m&&method==='POST')return {orderId:m[1],lane:'write',bodyLimit:100000};
  return null;
}
export interface PartsIngressGate{
  enabled():boolean;
  /** Must be a real global/network admission mechanism, independent of order
   * and account; run before JSON read/decode. Derive network identity from
   * existing trusted proxy policy, never a caller-provided forwarded header. */
  admitBeforeBody(lane:PartsIngress['lane']):Promise<boolean>;
}
/** Called BEFORE readBody. Returned limit must be used by the streaming reader.
 * Noncanonical paths matching a broad router pattern are denied, not ignored.
 * This gate is additional to the existing auth and persistent actor admission. */
export async function guardCustomerPartsIngress(method:string,path:string,headers:{authorization?:unknown;
  'content-length'?:unknown;'content-type'?:unknown;'transfer-encoding'?:unknown},gate:PartsIngressGate):Promise<PartsIngress|null>{
  if(!/^\/api\/orders\/[^/]+\/customer-parts(?:\/|$)/.test(path))return null;
  const r=classifyCustomerPartsIngress(method,path);
  if(!r||gate.enabled()!==true)throw notFound();
  if(typeof headers.authorization!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(headers.authorization))throw forbidden();
  const length=headers['content-length'];
  if(length!==undefined&&(typeof length!=='string'||!/^\d{1,10}$/.test(length)||Number(length)>r.bodyLimit))throw new HttpError(413,'too_large');
  if(r.bodyLimit===0&&headers['transfer-encoding']!==undefined)throw new HttpError(400,'unexpected_body');
  if(r.bodyLimit>0&&(typeof headers['content-type']!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type'])))throw new HttpError(415,'unsupported_media_type');
  if(await gate.admitBeforeBody(r.lane)!==true)throw new HttpError(429,'customer_parts_limit');
  if(gate.enabled()!==true)throw notFound();
  return r;
}
