import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {sha256} from '../util.ts';
import {incidentBatchCapabilityBinding,readIncidentBatchCapability} from '../services/incidentBatchCapability.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {runJournaledIncidentBatch,type IncidentBatchRunPolicy} from '../services/incidentRecoveryBatchRun.ts';
import {persistIncidentBatchEvidence,verifyIncidentBatchEvidenceLocked,readConfirmedIncidentBatchPage,
  type BatchEvidencePolicy} from '../services/incidentRecoveryBatchEvidence.ts';
import type {BatchJournalIdentity,BatchJournalPolicy} from '../services/incidentRecoveryBatchJournal.ts';

const path='/api/admin/owner-attention/incident-recovery/batch';
const receiptPath=path+'/receipt';
const capabilityPath=path+'/capability';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const epoch=/^[A-Za-z0-9_-]{1,128}$/;
const bodySchema=z.object({
  requestId:z.string().regex(uuid),
  limit:z.number().int().min(1).max(25),
  cursor:z.object({correlationId:z.string().regex(uuid),
    consumedAtMs:z.number().int().min(0).max(253402300799999)}).strict().nullable(),
}).strict();
type Identity={actorId:string;sessionHash:string};
type Grant=BatchJournalIdentity;
type Account={id:string;status:string;roles:readonly string[];owner_id:string|null};
type BatchPolicy=IncidentBatchRunPolicy['batch'];
type Mode='run'|'receipt';
export type IncidentRecoveryBatchHttpPolicy={
  enabled:boolean;permanentOwnerId:string;batch:BatchPolicy;
  authenticateSession:(hash:string)=>Promise<Account|null>;
  // Independent run and historical disclosure grants. Epoch is server-issued.
  currentGrant:(identity:Identity,mode:Mode)=>Promise<Grant|null>;
  // Shared durable weighted run admission and separate read budget.
  reserveBatch:(identity:Identity,limit:number)=>Promise<boolean>;
  reserveReceipt:(identity:Identity)=>Promise<boolean>;
  reserveCapability:(identity:Identity)=>Promise<boolean>;
  // Must hold the exact irreversible authority fence until commit.
  authorizeEpochLocked:(q:Queryable,grant:Grant,mode:Mode)=>Promise<boolean>;
  authorizeJournalLocked:BatchJournalPolicy['authorizeLocked'];
  authorizeEvidenceLocked:BatchEvidencePolicy['authorizeLocked'];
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
    typeof p.reserveBatch!=='function'||typeof p.reserveReceipt!=='function'||typeof p.reserveCapability!=='function'||
    typeof p.authorizeEpochLocked!=='function'||typeof p.authorizeJournalLocked!=='function'||
    typeof p.authorizeEvidenceLocked!=='function')return;
  if(r.match('POST',path)||r.match('POST',receiptPath)||r.match('GET',capabilityPath))throw Error('duplicate_incident_recovery_batch_route');
  const handle=(mode:Mode)=>async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    if(!exactAccount(c.user,p.permanentOwnerId))throw forbidden();
    const header=c.headers.authorization;
    if(typeof header!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(header))throw forbidden();
    const binding=c.headers['x-traksos-incident-batch-binding'];
    if(typeof binding!=='string'||!(/^[a-f0-9]{64}$/).test(binding))throw forbidden();
    const input=parse(bodySchema,c.body);
    const identity:Identity={actorId:c.user.id,sessionHash:sha256(header.slice(7))};
    const authenticate=async()=>exactAccount(await p.authenticateSession(identity.sessionHash),identity.actorId);
    let enteredRun=false;
    try{
      if(!await authenticate())return unavailable();
      const grant=await p.currentGrant({...identity},mode);
      if(!exactGrant(grant,identity))return unavailable();
      const pinned:Grant={...identity,epoch:grant.epoch};
      if(incidentBatchCapabilityBinding(pinned,mode)!==binding)return unavailable();
      const current=async()=>{
        if(!await authenticate())return false;
        const g=await p.currentGrant({...identity},mode);
        return exactGrant(g,identity)&&g.epoch===pinned.epoch;
      };
      const fence=async(q:Queryable,g:Grant)=>g.actorId===pinned.actorId&&g.sessionHash===pinned.sessionHash&&
        g.epoch===pinned.epoch&&await p.authorizeEpochLocked(q,{...pinned},mode)===true;
      const evidence:BatchEvidencePolicy={enabled:true,permanentOwnerId:p.permanentOwnerId,
        authorizeLocked:async(q,g,action)=>((mode==='receipt')===(action==='receipt'))&&
          await fence(q,g)&&await p.authorizeEvidenceLocked(q,g,action)===true};
      if(mode==='receipt'){
        if(await p.reserveReceipt({...identity})!==true||!await current())return unavailable();
        const result=await readConfirmedIncidentBatchPage(db,evidence,pinned,input);
        if(!await current())return unavailable();
        // Keep internal commitment private. Positive result only.
        return result.status==='confirmed'?{status:'confirmed',requestId:input.requestId,page:result.page}:result;
      }
      const journal:BatchJournalPolicy={enabled:true,permanentOwnerId:p.permanentOwnerId,
        authorizeLocked:async(q,g,action)=>action!=='receipt'&&await fence(q,g)&&
          await p.authorizeJournalLocked(q,g,action)===true,
        verifyTerminalLocked:(q,g,r,d,h)=>verifyIncidentBatchEvidenceLocked(q,evidence,g,r,d,h)};
      const runPolicy:IncidentBatchRunPolicy={enabled:true,journal,batch:p.batch,
        current:async g=>g.actorId===pinned.actorId&&g.sessionHash===pinned.sessionHash&&g.epoch===pinned.epoch&&await current(),
        reserveAdmission:(g,n)=>p.reserveBatch({actorId:g.actorId,sessionHash:g.sessionHash},n),
        authorizeItemLocked:fence,
        persistTerminalEvidence:(g,e)=>persistIncidentBatchEvidence(db,evidence,g,input,e)};
      enteredRun=true;
      const result=await runJournaledIncidentBatch(db,runPolicy,pinned,input);
      if(!await current())return uncertain();
      return result;
    }catch{return enteredRun?uncertain():unavailable();}
  };
  r.get(capabilityPath,['admin'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    if(!exactAccount(c.user,p.permanentOwnerId))throw forbidden();
    const header=c.headers.authorization;
    if(typeof header!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(header))throw forbidden();
    const identity:Identity={actorId:c.user.id,sessionHash:sha256(header.slice(7))};
    return readIncidentBatchCapability(db,p,identity);
  });
  r.post(path,['admin'],handle('run'));
  r.post(receiptPath,['admin'],handle('receipt'));
}
