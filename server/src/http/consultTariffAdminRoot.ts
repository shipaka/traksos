import type {IncomingMessage,ServerResponse} from 'node:http';
import {send,type Ctx,type Router} from './router.ts';
import {mountConsultTariffAdminModule} from './consultTariffAdminModule.ts';
import {TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH} from './consultTariffAdminRoutes.ts';

type Providers=Parameters<typeof mountConsultTariffAdminModule>[1];
type MountConfig=Parameters<typeof mountConsultTariffAdminModule>[2];
export type ConsultTariffAdminRootConfig=Omit<MountConfig,'production'|'sandbox'>&Readonly<{maxConcurrent:number}>;
const prefix='/api/admin/consult/tariff';
const paths=[TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH];
const inNamespace=(path:string)=>path===prefix||path.startsWith(prefix+'/');
const unavailable=()=>({kind:'unavailable'} as const);

/** Own exact reserved namespace even when disabled; do not let an alias escape
 * to the generic parser. The root must provide the same normalized pathname
 * it would pass to Router.match. */
function owns(req:IncomingMessage,pathname:string):boolean{
  return inNamespace(pathname)||inNamespace((req.url??'').split(/[?#]/,1)[0]);
}
function response(req:IncomingMessage,res:ServerResponse,status:number,body:unknown,requestId:string,close=false){
  if(res.destroyed||res.writableEnded||req.socket.destroyed)return;
  if(res.headersSent){res.destroy();return;}
  const headers:Record<string,string>={'x-request-id':requestId,'cache-control':'no-store','x-content-type-options':'nosniff'};
  if(close||!req.complete||req.aborted){
    // No draining a potentially unbounded rejected body. Mark connection
    // non-reusable and close after the generic response has flushed.
    res.shouldKeepAlive=false;headers.connection='close';
    res.once('finish',()=>{if(!req.complete&&!req.destroyed)req.destroy();});
  }
  send(res,status,body,headers);
}

/** Candidate root integration. Only trusted server construction can supply
 * config; production/sandbox come from the actual application runtime.
 * No environment wiring or default quotas. An explicitly requested but
 * invalid mount aborts startup rather than silently permitting fallback.
 */
export function createConsultTariffAdminRoot(r:Router,p:Providers,runtime:{production:boolean;sandbox:boolean},c?:ConsultTariffAdminRootConfig){
  const disabled={
    owns,
    async handle(req:IncomingMessage,res:ServerResponse,_url:URL,requestId:string){
      response(req,res,404,unavailable(),requestId,true);
    }
  };
  if(!c||c.mountEnabled!==true)return Object.freeze(disabled);
  const max=c.maxConcurrent;
  if(!Number.isSafeInteger(max)||max<1||max>64)throw Error('consult tariff admin startup refused');
  const mounted=mountConsultTariffAdminModule(r,p,{...c,production:runtime.production,sandbox:runtime.sandbox});
  if(mounted.kind!=='mounted')throw Error('consult tariff admin startup refused');
  const routes=new Map<string,NonNullable<ReturnType<Router['match']>>['route']>();
  for(const path of (c.decisionEnabled===true?paths:[TARIFF_ADMIN_REVIEW_PATH])){
    const m=r.match('POST',path);
    if(!m)throw Error('consult tariff admin startup refused');
    routes.set(path,m.route);
  }
  let active=0;
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL,requestId:string){
    let startedDecision=false,admitted=false;
    try{
      const path=url.pathname;
      const inspect=mounted.inspect(req,path);
      const route=routes.get(path);
      if(inspect.kind!=='allow'||!route||r.match('POST',path)?.route!==route){
        response(req,res,400,unavailable(),requestId,true);return;
      }
      if(active>=max){response(req,res,429,unavailable(),requestId,true);return;}
      active++;admitted=true;
      const prepared=await mounted.prepare(req,path);
      if(prepared.kind!=='prepared'){
        response(req,res,400,unavailable(),requestId,true);return;
      }
      if(res.destroyed||res.writableEnded||req.socket.destroyed)return;
      const authorization=req.headers.authorization;
      const token=typeof authorization==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization)?.[1]:undefined;
      if(!token||Buffer.from(token,'base64url').toString('base64url')!==token){
        response(req,res,401,unavailable(),requestId);return;
      }
      const user=await p.auth.authenticate(token);
      if(!user){response(req,res,401,unavailable(),requestId);return;}
      if(user.status!=='active'||user.owner_id!==null||user.roles.length!==1||user.roles[0]!=='admin'){
        response(req,res,403,unavailable(),requestId);return;
      }
      if(res.destroyed||res.writableEnded||req.socket.destroyed)return;
      // Use exactly the canonical matched handler; never invoke generic body
      // parser, query-string bearer fallback or diagnostic error-body logger.
      const ctx:Ctx={req,params:{},query:url.searchParams,body:prepared.body,user,
        ip:req.socket.remoteAddress??'',rawBody:prepared.rawBody,headers:req.headers};
      startedDecision=path===TARIFF_ADMIN_DECISION_PATH;
      const out=await route.handler(ctx);
      response(req,res,200,out??(startedDecision?{kind:'unknown'}:unavailable()),requestId);
    }catch{
      // Once the decision handler has been entered, an unexpected failure
      // cannot prove non-commit. Do not retry or report a definite rejection.
      try{response(req,res,startedDecision?200:503,startedDecision?{kind:'unknown'}:unavailable(),requestId,true);}
      catch{if(!res.destroyed)res.destroy();}
    }finally{if(admitted)active--;}
  }
  return Object.freeze({owns,handle});
}
