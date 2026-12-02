import {createHmac} from 'node:crypto';
import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {AnalyticsIngestion} from '../services/analyticsIngestion.ts';
import {bad,forbidden,HttpError,type Ctx,type Router} from './router.ts';

export interface PublicAnalyticsOptions {
  enabled:boolean;
  secret:Buffer;
  origin:string;
  policyRevision:string;
}
export function publicAnalyticsOptions(env:NodeJS.ProcessEnv,publicUrl:string,sandbox:boolean):PublicAnalyticsOptions|null{
  const key=env.TRAKSOS_ANALYTICS_SECRET_HEX??'';
  const revision=env.TRAKSOS_ANALYTICS_POLICY_REVISION??'';
  if(sandbox||!/^[a-f0-9]{64}$/i.test(key)||!revision.match(/^[a-z0-9][a-z0-9._-]{0,39}$/i)) return null;
  try{
    const url=new URL(publicUrl);
    if(url.protocol!=='https:') return null;
    return {enabled:env.TRAKSOS_ANALYTICS_ENABLED==='true',secret:Buffer.from(key,'hex'),origin:url.origin,policyRevision:revision};
  }catch{return null;}
}
// Pilot scope: real existing on-demand service IDs only. Extend after
// reconciling the actual UI taxonomy; not a replacement for that catalogue.
const allowedServices=new Set(['electric','diag','air','autonomy','tyre','hydraulics','tow','consult','ecu','van','sto','parts','insurance','inspection','sos','driver_air']);
const consent=z.object({consent:z.literal(true),policyRevision:z.string().max(40)}).strict();
const revoke=z.object({sessionId:z.string().uuid()}).strict();

export function registerAnalyticsPublic(r:Router,db:Db,options:PublicAnalyticsOptions|null){
  if(!options) return;
  const opts:PublicAnalyticsOptions=options;
  const intake=new AnalyticsIngestion(db,opts.secret);
  // Additional process-local admission cap. No raw IP or persistent fingerprint.
  // Reverse-proxy limits and distributed abuse controls remain deployment gates.
  let minute=-1,total=0;
  const peers=new Map<string,number>();
  function admit(c:Ctx){
    const current=Math.floor(Date.now()/60000);
    if(current!==minute){minute=current;total=0;peers.clear();}
    if(total>=600) throw new HttpError(429,'analytics_limited');
    const peer=createHmac('sha256',opts.secret).update('analytics-admission:'+minute+':'+c.ip).digest('hex');
    const count=peers.get(peer)??0;
    if(count>=60) throw new HttpError(429,'analytics_limited');
    total++;peers.set(peer,count+1);
  }
  function common(c:Ctx){
    if(c.headers.origin!==opts.origin||c.headers['sec-fetch-site']==='cross-site') throw forbidden();
    if(typeof c.headers['content-type']!=='string'||!/^application\/json(?:\s*;|$)/i.test(c.headers['content-type']))
      throw bad('analytics_json');
    if(Buffer.byteLength(c.rawBody)>16384) throw new HttpError(413,'too_large');
    if(c.query.size!==0) throw bad('analytics_query');
  }
  function collect(c:Ctx){
    common(c);
    if(!opts.enabled) throw new HttpError(404,'analytics_disabled');
    if(c.user||c.headers.authorization||c.headers.dnt==='1'||c.headers['sec-gpc']==='1') throw forbidden();
    const ua=c.headers['user-agent']??'';
    // A heuristic, not proof of human traffic. Native APK/workspace deferred.
    if(!ua||/bot|crawler|spider|headless|traksos.*android|^curl|^node$/i.test(ua)) throw forbidden();
    admit(c);
    return /mobile|android|iphone|ipad/i.test(ua)?'mobile_web' as const:'desktop_web' as const;
  }
  r.post('/api/public/analytics/consent',false,async(c:Ctx)=>{
    collect(c);
    const b=consent.safeParse(c.body);
    if(!b.success||b.data.policyRevision!==opts.policyRevision) throw bad('analytics_consent');
    const grant=await intake.issueConsent();
    if(!grant) throw new HttpError(429,'analytics_limited');
    return {...grant,policyRevision:opts.policyRevision};
  });
  r.post('/api/public/analytics/events',false,async(c:Ctx)=>{
    const platform=collect(c);
    const result=await intake.recordConsented(c.body,{measurementAllowed:true,excludedTraffic:false,surface:'public_home',platform,allowedServices});
    if(result.status==='invalid') throw bad('analytics_event');
    if(result.status==='excluded') throw forbidden();
    if(result.status==='limited') throw new HttpError(429,'analytics_limited');
    return result;
  });
  r.post('/api/public/analytics/revoke',false,async(c:Ctx)=>{
    // Keep opt-out available with intake disabled as long as the secret remains.
    common(c);
    const b=revoke.safeParse(c.body);
    if(!b.success) throw bad('analytics_session');
    await intake.eraseSession(b.data.sessionId);
    return {ok:true};
  });
}
