import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Db} from '../db/index.ts';
import {send,type Router,type Ctx} from './router.ts';
import {composeConsultSpecialtyQuoteOnly,type ConsultSpecialtyQuoteConfig} from '../services/consultSpecialtyQuoteComposition.ts';
import {createConsultSpecialtyClientIngress,type ConsultTariffAdminIngressPolicy} from './consultTariffAdminIngress.ts';
import {readConsultTariffAdminBody,validConsultTariffBodyTimeout} from './consultTariffAdminBody.ts';
import {CONSULT_CAPABILITY_PATH,CONSULT_QUOTE_PATH,CONSULT_TERMS_PATH,CONSULT_CONSENT_PATH,CONSULT_RECEIPT_PATH,
  CONSULT_PENDING_READ_PATH,CONSULT_PENDING_RESERVE_PATH,registerConsultSpecialtyQuoteRoutes,readConsultCapabilityHttp,type ConsultQuoteHttpDeps} from './consultSpecialtyQuoteRoutes.ts';
export type ConsultSpecialtyClientConfig=Omit<ConsultSpecialtyQuoteConfig,'production'|'sandbox'>&Readonly<{
  mountEnabled?:boolean;ingressAndLogRedactionReady:boolean;ingress:ConsultTariffAdminIngressPolicy;bodyReadTimeoutMs:number;maxConcurrent:number}>;
const prefix='/api/consult/specialty';
const namespace=(p:string)=>p===prefix||p.startsWith(prefix+'/');
const owns=(req:IncomingMessage,p:string)=>namespace(p)||namespace((req.url??'').split(/[?#]/,1)[0]);
const routes=[CONSULT_CAPABILITY_PATH,CONSULT_QUOTE_PATH,CONSULT_TERMS_PATH,CONSULT_CONSENT_PATH,CONSULT_RECEIPT_PATH,CONSULT_PENDING_READ_PATH,CONSULT_PENDING_RESERVE_PATH];
const methods=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'];
const unavailable=()=>({kind:'unavailable'});
function respond(req:IncomingMessage,res:ServerResponse,status:number,body:unknown,requestId:string,close=false){
  if(res.destroyed||res.writableEnded||req.socket.destroyed)return;
  if(res.headersSent){res.destroy();return;}
  const headers:Record<string,string>={'x-request-id':requestId,'cache-control':'no-store','x-content-type-options':'nosniff'};
  if(close||!req.complete||req.aborted){
    res.shouldKeepAlive=false;headers.connection='close';
    res.once('finish',()=>{if(!req.complete&&!req.destroyed)req.destroy();});
  }
  send(res,status,body,headers);
}
/** Actual opt-in app root for preview only. No terms/purchase routes are
 * registered, even if a tariff has been approved. No generic parser fallback. */
export function createConsultSpecialtyClientRoot(r:Router,p:{db:Db;auth:ConsultQuoteHttpDeps['auth']},
  runtime:{production:boolean;sandbox:boolean},c?:ConsultSpecialtyClientConfig){
  if(c?.mountEnabled!==true)return Object.freeze({enabled:false,owns,async handle(req:IncomingMessage,res:ServerResponse,_u:URL,id:string){
    respond(req,res,404,unavailable(),id,true);
  }});
  if(c.ingressAndLogRedactionReady!==true||!validConsultTariffBodyTimeout(c.bodyReadTimeoutMs)||
    !Number.isSafeInteger(c.maxConcurrent)||c.maxConcurrent<1||c.maxConcurrent>64)throw Error('consult specialty startup refused');
  const ingress=createConsultSpecialtyClientIngress(c.ingress),d=composeConsultSpecialtyQuoteOnly(p.db,p.auth,{...c,...runtime});
  if(!ingress||!d?.capability||routes.some(path=>methods.some(method=>r.match(method,path)||r.match(method,path+'/'))))
    throw Error('consult specialty startup refused');
  const timeout=c.bodyReadTimeoutMs,max=c.maxConcurrent;
  registerConsultSpecialtyQuoteRoutes(r,d,{enabled:true,production:true,sandbox:false,pg:true});
  r.post(CONSULT_CAPABILITY_PATH,['client','driver'],(ctx:Ctx)=>readConsultCapabilityHttp(ctx,d));
  const registered=new Map([CONSULT_CAPABILITY_PATH,CONSULT_QUOTE_PATH].map(path=>[path,r.match('POST',path)?.route]));
  if([...registered.values()].some(x=>!x))throw Error('consult specialty startup refused');
  let active=0;
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL,id:string){
    let admitted=false;
    try{
      const path=url.pathname,route=registered.get(path);
      if(!route||req.url!==path||!ingress.preflight(req)||r.match('POST',path)?.route!==route){
        respond(req,res,400,unavailable(),id,true);return;
      }
      if(active>=max){respond(req,res,429,unavailable(),id,true);return;}
      active++;admitted=true;
      const body=await readConsultTariffAdminBody(req,timeout);
      if(body.kind!=='prepared'){respond(req,res,400,unavailable(),id,true);return;}
      if(res.destroyed||res.writableEnded||req.socket.destroyed)return;
      const token=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization??'')?.[1];
      if(!token||Buffer.from(token,'base64url').toString('base64url')!==token){
        respond(req,res,401,unavailable(),id);return;
      }
      const user=await p.auth.authenticate(token);
      if(!user){respond(req,res,401,unavailable(),id);return;}
      if(user.status!=='active'||user.roles.length!==1||!['client','driver'].includes(user.roles[0])){
        respond(req,res,403,unavailable(),id);return;
      }
      if(res.destroyed||res.writableEnded||req.socket.destroyed)return;
      const ctx:Ctx={req,user,params:{},query:url.searchParams,rawBody:body.rawBody,body:body.body,headers:req.headers,ip:req.socket.remoteAddress??''};
      const out=await route.handler(ctx);
      respond(req,res,200,out??unavailable(),id);
    }catch{try{respond(req,res,503,unavailable(),id,true);}catch{if(!res.destroyed)res.destroy();}}
    finally{if(admitted)active--;}
  }
  return Object.freeze({enabled:true,owns,handle});
}
