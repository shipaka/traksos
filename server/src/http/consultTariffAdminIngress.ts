import {isIP} from 'node:net';
import type {IncomingMessage} from 'node:http';
import type {TLSSocket} from 'node:tls';
import type {Ctx} from './router.ts';
import {TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH,TARIFF_ADMIN_REVIEW_PATH} from './consultTariffAdminRoutes.ts';
import {CONSULT_QUOTE_PATH,CONSULT_CAPABILITY_PATH} from './consultSpecialtyQuoteRoutes.ts';

export type ConsultTariffAdminIngressPolicy=Readonly<{enabled?:boolean;origin:string;transport:'direct-tls'|'isolated-proxy';proxyPeer?:string}>;
export const CONSULT_TARIFF_ADMIN_BODY_LIMIT=2048;
export type ConsultTariffAdminIngress=((c:Ctx)=>boolean)&Readonly<{preflight:(req:IncomingMessage)=>boolean}>;
const adminPaths=new Set([TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH]);
const clientPaths=new Set([CONSULT_QUOTE_PATH,CONSULT_CAPABILITY_PATH]);
const guarded=new Set(['host','origin','content-type','authorization','content-length','transfer-encoding',
  'content-encoding','cookie','forwarded','x-forwarded-proto','x-forwarded-host','sec-fetch-site']);

/** Raw singleton headers: do not rely on Node's duplicate merging or a
 * client-supplied forwarding address. Deployment isolation is independent. */
function headers(req:IncomingMessage):Map<string,string>|null{
  const raw=req.rawHeaders;
  if(!Array.isArray(raw)||raw.length%2!==0)return null;
  const result=new Map<string,string>();
  for(let i=0;i<raw.length;i+=2){
    const key=raw[i].toLowerCase(),value=raw[i+1];
    if(!guarded.has(key))continue;
    if(result.has(key)||typeof value!=='string'||value.trim()!==value||/[\r\n]/.test(value))return null;
    result.set(key,value);
  }
  return result;
}

/** Default-off candidate. Proxy mode is safe only when the exact socket peer
 * is isolated from untrusted clients and always strips/replaces scheme and
 * host metadata. A loopback address alone is NOT proof of isolation. */
export function createConsultTariffAdminIngress(p:ConsultTariffAdminIngressPolicy):ConsultTariffAdminIngress|null{
  return createIngress(p,adminPaths);
}
export function createConsultSpecialtyClientIngress(p:ConsultTariffAdminIngressPolicy):ConsultTariffAdminIngress|null{
  return createIngress(p,clientPaths);
}
function createIngress(p:ConsultTariffAdminIngressPolicy,paths:ReadonlySet<string>):ConsultTariffAdminIngress|null{
  if(!p||p.enabled!==true||typeof p.origin!=='string')return null;
  let u:URL;
  try{u=new URL(p.origin);}catch{return null;}
  if(u.protocol!=='https:'||u.origin!==p.origin||u.username||u.password)return null;
  const origin=u.origin,host=u.host,mode=p.transport,peer=p.proxyPeer;
  if(mode==='direct-tls'){if(peer!==undefined)return null;}
  else if(mode==='isolated-proxy'){if(typeof peer!=='string'||isIP(peer)===0)return null;}
  else return null;
  const preflight=(req:IncomingMessage):boolean=>{
    try{
      const s=req.socket as TLSSocket;
      if(req.method!=='POST'||!paths.has(req.url??''))return false;
      const h=headers(req);
      if(!h||h.get('origin')!==origin||h.get('host')!==host||
         h.get('content-type')!=='application/json'||
         !/^Bearer [A-Za-z0-9_-]{43}$/.test(h.get('authorization')??'')||
         h.get('authorization')!==req.headers.authorization||
         h.has('cookie')||h.has('content-encoding')||h.has('forwarded')||h.has('x-forwarded-host')||
         (h.has('sec-fetch-site')&&h.get('sec-fetch-site')!=='same-origin')||
         (h.has('content-length')&&h.has('transfer-encoding')))return false;
      const length=h.get('content-length'),transfer=h.get('transfer-encoding');
      if(length!==undefined&&(!/^[1-9][0-9]{0,3}$/.test(length)||Number(length)>CONSULT_TARIFF_ADMIN_BODY_LIMIT))return false;
      if(transfer!==undefined&&transfer!=='chunked')return false;
      if(mode==='direct-tls')return s.encrypted===true&&!h.has('x-forwarded-proto');
      return s.remoteAddress===peer&&h.get('x-forwarded-proto')==='https';
    }catch{return false;}
  };
  const gate=(c:Ctx):boolean=>{
    try{return preflight(c.req)&&c.query.toString()===''&&typeof c.rawBody==='string'&&
      Buffer.byteLength(c.rawBody,'utf8')<=CONSULT_TARIFF_ADMIN_BODY_LIMIT;}catch{return false;}
  };
  return Object.freeze(Object.assign(gate,{preflight}));
}
