import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {sha256} from '../util.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {processIncidentRecoveryBatch} from '../services/incidentRecoveryBatch.ts';
import type {IncidentRecoveryTriageIdentity} from '../services/incidentRecoveryTriage.ts';

const path='/api/admin/owner-attention/incident-recovery/batch';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const epoch=/^[A-Za-z0-9_-]{1,128}$/;
const bodySchema=z.object({
  limit:z.number().int().min(1).max(25),
  cursor:z.object({correlationId:z.string().regex(uuid),
    consumedAtMs:z.number().int().min(0).max(253402300799999)}).strict().nullable(),
}).strict();
type Identity=IncidentRecoveryTriageIdentity;
type Grant=Identity&{epoch:string};
type Account={id:string;status:string;roles:readonly string[];owner_id:string|null};
type BatchPolicy=NonNullable<Parameters<typeof processIncidentRecoveryBatch>[1]>;
export type IncidentRecoveryBatchHttpPolicy={
  enabled:boolean;permanentOwnerId:string;batch:BatchPolicy;
  authenticateSession:(hash:string)=>Promise<Account|null>;
  currentGrant:(identity:Identity)=>Promise<Grant|null>;
  // Must enforce shared actor/global rate and concurrency admission,
  // not merely a per-session or per-cursor counter. Cost includes limit.
  reserveBatch:(identity:Identity,limit:number)=>Promise<boolean>;
  // Same DB transaction as discovery or notification; must bind the live
  // session, deployment, owner capability and exact nonreusable epoch.
  // Provider must hold the revocation fence through transaction commit.
  authorizeEpochLocked:(q:Queryable,grant:Grant)=>Promise<boolean>;
};
const unavailable=()=>({status:'unavailable' as const});
const uncertain=()=>({status:'uncertain' as const});
const exactAccount=(a:Account|null,id:string)=>a?.id===id&&a.status==='active'&&
  a.owner_id===null&&Array.isArray(a.roles)&&a.roles.length===1&&a.roles[0]==='admin';
const exactGrant=(g:Grant|null,i:Identity):g is Grant=>!!g&&g.actorId===i.actorId&&
  g.sessionHash===i.sessionHash&&typeof g.epoch==='string'&&epoch.test(g.epoch);

export function registerIncidentRecoveryBatchRoutes(r:Router,db:Db,p?:IncidentRecoveryBatchHttpPolicy){
  if(config.sandboxInstance||db.driver!=='pg'||p?.enabled!==true||
    !uuid.test(p.permanentOwnerId)||p.batch?.enabled!==true||p.batch.notice?.enabled!==true||
    p.batch.notice.triage?.enabled!==true||p.batch.notice.triage.permanentOwnerId!==p.permanentOwnerId||
    typeof p.batch.authorizeDiscoveryLocked!=='function'||
    typeof p.batch.notice.authorizeNoticeLocked!=='function'||
    typeof p.batch.notice.triage.authorizeLocked!=='function'||
    typeof p.authenticateSession!=='function'||typeof p.currentGrant!=='function'||
    typeof p.reserveBatch!=='function'||typeof p.authorizeEpochLocked!=='function')return;
  if(r.match('POST',path))throw Error('duplicate_incident_recovery_batch_route');
  r.post(path,['admin'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    if(!exactAccount(c.user,p.permanentOwnerId))throw forbidden();
    const header=c.headers.authorization;
    if(typeof header!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(header))throw forbidden();
    const input=parse(bodySchema,c.body);
    const identity:Identity={actorId:c.user.id,sessionHash:sha256(header.slice(7))};
    const authenticate=async()=>exactAccount(await p.authenticateSession(identity.sessionHash),identity.actorId);
    let dispatched=false;
    try{
      if(!await authenticate())return unavailable();
      const grant=await p.currentGrant({...identity});
      if(!exactGrant(grant,identity))return unavailable();
      const pinned:Grant={...identity,epoch:grant.epoch};
      if(await p.reserveBatch({...identity},input.limit)!==true)return unavailable();
      const sameGrant=async()=>{
        const g=await p.currentGrant({...identity});
        return exactGrant(g,identity)&&g.epoch===pinned.epoch;
      };
      if(!await authenticate()||!await sameGrant())return unavailable();
      const fence=async(q:Queryable,i:Identity)=>i.actorId===identity.actorId&&
        i.sessionHash===identity.sessionHash&&await p.authorizeEpochLocked(q,{...pinned})===true;
      const original=p.batch,notice=original.notice,triage=notice.triage;
      const scoped:BatchPolicy={...original,
        authorizeDiscoveryLocked:async(q,i)=>await fence(q,i)&&
          await original.authorizeDiscoveryLocked(q,i)===true,
        notice:{...notice,
          triage:{...triage,authorizeLocked:async(q,i,ref,mode)=>await fence(q,i)&&
            await triage.authorizeLocked(q,i,ref,mode)===true},
          authorizeNoticeLocked:async(q,i,ref,level,recipient)=>await fence(q,i)&&
            await notice.authorizeNoticeLocked(q,i,ref,level,recipient)===true}};
      dispatched=true;
      const result=await processIncidentRecoveryBatch(db,scoped,identity,input.limit,input.cursor);
      // A revoked response does not imply rollback: earlier item commits
      // may have succeeded. Never expose their counts after grant loss.
      if(!await authenticate()||!await sameGrant())return uncertain();
      if(result.status==='unavailable')return unavailable();
      return result;
    }catch{return dispatched?uncertain():unavailable();}
  });
}
