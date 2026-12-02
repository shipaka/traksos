import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import type {BatchJournalIdentity,BatchJournalPolicy} from './incidentRecoveryBatchJournal.ts';
import type {BatchEvidencePolicy} from './incidentRecoveryBatchEvidence.ts';
import type {IncidentAdmissionPolicy} from './incidentBatchAdmission.ts';

type Identity={actorId:string;sessionHash:string};
type Mode='run'|'receipt';
export type IncidentBatchAuthorityPolicy={enabled:boolean;permanentOwnerId:string;deploymentId:string};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const validPolicy=(p:IncidentBatchAuthorityPolicy|undefined):p is IncidentBatchAuthorityPolicy=>
  p?.enabled===true&&typeof p.permanentOwnerId==='string'&&uuid.test(p.permanentOwnerId)&&
  typeof p.deploymentId==='string'&&uuid.test(p.deploymentId);
const valid=(p:IncidentBatchAuthorityPolicy,i:Identity)=>i.actorId===p.permanentOwnerId&&
  typeof i.sessionHash==='string'&&hex.test(i.sessionHash);
const modeValid=(m:Mode)=>m==='run'||m==='receipt';
const scopeKey=(p:IncidentBatchAuthorityPolicy,i:Identity)=>createHash('sha256')
  .update(JSON.stringify(['incident-batch-authority-scope-v1',p.deploymentId,i.actorId,i.sessionHash])).digest('hex');
type Row={epoch:string;owner_id:string;deployment_id:string;session_key:string;mode:string;active:boolean};
type Live={id:string;status:string;roles:string[];owner_id:string|null};
const isLive=(r:Live|null,id:string)=>r?.id===id&&r.status==='active'&&r.owner_id===null&&
  Array.isArray(r.roles)&&r.roles.length===1&&r.roles[0]==='admin';

/** Called only within an existing transaction. Acquire live identity before
 * the authority lock; operator issuance/revocation must not acquire user
 * locks after the authority lock. No nested transactions or network effects. */
async function live(q:Queryable,p:IncidentBatchAuthorityPolicy,i:Identity){
  const r=await q.one<Live>(`select u.id::text,u.status,u.roles,u.owner_id::text
    from users u join sessions s on s.user_id=u.id
    where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
      and u.deleted_at is null and u.delete_requested_at is null and u.owner_id is null
      and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s`,[p.permanentOwnerId,i.sessionHash]);
  return isLive(r,p.permanentOwnerId)?r:null;
}
async function currentLocked(q:Queryable,p:IncidentBatchAuthorityPolicy,i:Identity,m:Mode):Promise<BatchJournalIdentity|null>{
  if(!valid(p,i)||!modeValid(m))return null;
  if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return null;
  if(!await live(q,p,i))return null;
  const key=scopeKey(p,i);
  // Dedicated SECURITY DEFINER function owns the shared transaction lock,
  // performs latest-generation selection and tests expiry/revocation AFTER lock.
  const rows=await q.query<Row>(`select epoch,owner_id,deployment_id,session_key,mode,active
    from incident_batch_control.read_authority_locked($1::uuid,$2::uuid,$3::text,$4::text)`,
    [p.deploymentId,i.actorId,key,m]);
  const r=rows[0];
  if(rows.length!==1||!r||r.active!==true||typeof r.epoch!=='string'||!uuid.test(r.epoch)||
    r.owner_id!==i.actorId||r.deployment_id!==p.deploymentId||r.session_key!==key||r.mode!==m)return null;
  return {actorId:i.actorId,sessionHash:i.sessionHash,epoch:r.epoch};
}
export function createIncidentBatchAuthority(db:Db,p:IncidentBatchAuthorityPolicy|undefined){
  if(config.sandboxInstance||db.driver!=='pg'||!validPolicy(p))return null;
  const policy={...p};
  const bounded=async<T>(fn:(q:Queryable)=>Promise<T>,fallback:T):Promise<T>=>{
    try{return await db.tx(async q=>{
      await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
      return fn(q);
    });}catch{return fallback;}
  };
  const currentGrant=(i:Identity,m:Mode):Promise<BatchJournalIdentity|null>=>{
    if(!valid(policy,i)||!modeValid(m))return Promise.resolve(null);
    const identity={...i};
    return bounded(q=>currentLocked(q,policy,identity,m),null);
  };
  const authorizeEpochLocked=async(q:Queryable,g:BatchJournalIdentity,m:Mode)=>{
    if(!valid(policy,g)||!modeValid(m)||typeof g.epoch!=='string'||!uuid.test(g.epoch))return false;
    const captured={...g};
    const liveGrant=await currentLocked(q,policy,captured,m);
    return liveGrant?.epoch===captured.epoch;
  };
  const authorizeAdmissionLocked:IncidentAdmissionPolicy['authorizeLocked']=async(q,i,m)=>{
    if(m==='run'||m==='receipt')return !!await currentLocked(q,policy,i,m);
    if(m!=='capability')return false;
    // Both checks use one shared authority lock in the same transaction.
    const run=await currentLocked(q,policy,i,'run');
    const receipt=await currentLocked(q,policy,i,'receipt');
    return !!(run||receipt);
  };
  const authorizeJournalLocked:BatchJournalPolicy['authorizeLocked']=(q,g,m)=>
    authorizeEpochLocked(q,g,m==='receipt'?'receipt':'run');
  const authorizeEvidenceLocked:BatchEvidencePolicy['authorizeLocked']=(q,g,m)=>
    authorizeEpochLocked(q,g,m==='receipt'?'receipt':'run');
  const authenticateSession=(hash:string):Promise<Live|null>=>{
    if(typeof hash!=='string'||!hex.test(hash))return Promise.resolve(null);
    return bounded(async q=>{
      if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return null;
      return live(q,policy,{actorId:policy.permanentOwnerId,sessionHash:hash});
    },null);
  };
  return {currentGrant,authorizeEpochLocked,authorizeAdmissionLocked,authorizeJournalLocked,authorizeEvidenceLocked,authenticateSession};
}
