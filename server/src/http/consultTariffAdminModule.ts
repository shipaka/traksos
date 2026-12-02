import type {IncomingMessage} from 'node:http';
import type {Router} from './router.ts';
import {composeConsultTariffAdmin} from '../services/consultTariffAdminComposition.ts';
import {CONSULT_TARIFF_ADMIN_BODY_LIMIT} from './consultTariffAdminIngress.ts';
import {readConsultTariffAdminBody,validConsultTariffBodyTimeout} from './consultTariffAdminBody.ts';
import {registerConsultTariffAdminRoutes,TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH} from './consultTariffAdminRoutes.ts';

type Providers=Parameters<typeof composeConsultTariffAdmin>[0];
type Config=Parameters<typeof composeConsultTariffAdmin>[1]&Readonly<{mountEnabled?:boolean;decisionEnabled?:boolean;bodyReadTimeoutMs:number}>;
type Inspection={kind:'outside'}|{kind:'deny'}|{kind:'allow';bodyLimit:number};
const prefix='/api/admin/consult/tariff';
const all=[TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH];
const methods=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'];

/** Call once during synchronous startup after other routes are registered.
 * A conflict means abort startup, not fall back to the existing route.
 * The returned inspector MUST run before shared parser/auth/logging; no
 * application startup path calls this module yet. */
export function mountConsultTariffAdminModule(r:Router,p:Providers,c:Config){
  if(c.mountEnabled!==true||!validConsultTariffBodyTimeout(c.bodyReadTimeoutMs))return {kind:'disabled'} as const;
  const composed=composeConsultTariffAdmin(p,c);
  if(!composed)return {kind:'disabled'} as const;
  try{
    if(all.some(path=>methods.some(method=>r.match(method,path)||r.match(method,path+'/'))))
      return {kind:'conflict'} as const;
  }catch{return {kind:'conflict'} as const;}
  const decision=c.decisionEnabled===true,timeout=c.bodyReadTimeoutMs;
  const enabled=new Set(decision?all:[TARIFF_ADMIN_REVIEW_PATH]);
  registerConsultTariffAdminRoutes(r,composed.deps,{enabled:true,decisionEnabled:decision,production:true,sandbox:false,pg:true});
  // Root must abort startup if any planned route was not mounted.
  if([...enabled].some(path=>!r.match('POST',path)))return {kind:'conflict'} as const;
  const inspect=(req:IncomingMessage,pathname:string):Inspection=>{
    // pathname must be the exact same normalized pathname as the root router.
    // raw target is checked separately, so a normalized alias cannot pass.
    if(pathname!==prefix&&!pathname.startsWith(prefix+'/'))return {kind:'outside'};
    if(!enabled.has(pathname)||req.url!==pathname||!composed.preflight(req))return {kind:'deny'};
    return {kind:'allow',bodyLimit:CONSULT_TARIFF_ADMIN_BODY_LIMIT};
  };
  const prepare=async(req:IncomingMessage,pathname:string)=>{
    const result=inspect(req,pathname);
    if(result.kind!=='allow')return result;
    return readConsultTariffAdminBody(req,timeout);
  };
  return Object.freeze({kind:'mounted' as const,inspect,prepare,approvedTariff:composed.approvedTariff});
}
