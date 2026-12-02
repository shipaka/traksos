import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {createIncidentBatchAuthority} from '../services/incidentBatchAuthority.ts';
import {createIncidentBatchAdmission,type IncidentAdmissionPolicy} from '../services/incidentBatchAdmission.ts';
import {registerIncidentRecoveryBatchRoutes,type IncidentRecoveryBatchHttpPolicy} from './incidentRecoveryBatchRoutes.ts';
import type {Router} from './router.ts';

type Identity={actorId:string;sessionHash:string};
type RuntimePin={database:string;login:string;oid:string};
export type IncidentRecoveryBatchModulePolicy={
  enabled:boolean;permanentOwnerId:string;deploymentId:string;
  runtime:RuntimePin;reviewWithinMs:number;criticalAfterMs:number;
  lanes:IncidentAdmissionPolicy['lanes'];
  // Explicit independent protected storage acceptance, not a feature flag
  // or request-controlled input. Must check the same transaction connection.
  verifyProtectedStorageLocked:(q:Queryable,scope:{deploymentId:string;ownerId:string})=>Promise<boolean>;
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const name=/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;
const oid=/^[1-9][0-9]{0,9}$/;
const duration=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=60000&&v<=7*86400000;
type Principal={database:string;login:string;effective:string;oid:string;primary:boolean;isolation:string;superuser:boolean};
const paths=[
  ['GET','/api/admin/owner-attention/incident-recovery/batch/capability'],
  ['POST','/api/admin/owner-attention/incident-recovery/batch'],
  ['POST','/api/admin/owner-attention/incident-recovery/batch/receipt']
] as const;

/** Internal composition. No operator credentials, no permissive callback
 * default, no startup migration or production activation from this file. */
export function createIncidentRecoveryBatchModule(db:Db,p?:IncidentRecoveryBatchModulePolicy){
  if(config.sandboxInstance||db.driver!=='pg'||p?.enabled!==true||
    typeof p.permanentOwnerId!=='string'||!uuid.test(p.permanentOwnerId)||
    typeof p.deploymentId!=='string'||!uuid.test(p.deploymentId)||
    !p.runtime||typeof p.runtime.database!=='string'||!name.test(p.runtime.database)||
    typeof p.runtime.login!=='string'||!name.test(p.runtime.login)||
    typeof p.runtime.oid!=='string'||!oid.test(p.runtime.oid)||Number(p.runtime.oid)>4294967295||
    !duration(p.reviewWithinMs)||!duration(p.criticalAfterMs)||
    typeof p.verifyProtectedStorageLocked!=='function')return null;
  const ownerId=p.permanentOwnerId,deploymentId=p.deploymentId,runtime={...p.runtime};
  const verify=p.verifyProtectedStorageLocked,reviewWithinMs=p.reviewWithinMs,criticalAfterMs=p.criticalAfterMs;
  const scope={deploymentId,ownerId};
  const principal=async(q:Queryable)=>{
    const row=await q.one<Principal>(`select current_database() as database,session_user::text as login,
      current_user::text as effective,(select oid::text from pg_catalog.pg_roles where rolname=session_user) as oid,
      (select rolsuper from pg_catalog.pg_roles where rolname=session_user) as superuser,
      not pg_is_in_recovery() as primary,current_setting('transaction_isolation') as isolation`);
    return !!row&&row.database===runtime.database&&row.login===runtime.login&&row.effective===runtime.login&&
      row.oid===runtime.oid&&row.primary===true&&row.superuser===false&&row.isolation==='read committed';
  };
  const storageLocked=async(q:Queryable)=>await principal(q)&&await verify(q,{...scope})===true;
  // All module transactions use exactly the same wrapped Db. This also
  // fences P/R writes and source reads, not just HTTP capability discovery.
  const guarded:Db={...db,tx:fn=>db.tx(async q=>{
    await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
    if(!await storageLocked(q))throw Error('incident_batch_storage_unavailable');
    const result=await fn(q);
    if(!await storageLocked(q))throw Error('incident_batch_storage_changed');
    return result;
  })};
  const authority=createIncidentBatchAuthority(guarded,{enabled:true,permanentOwnerId:ownerId,deploymentId});
  if(!authority)return null;
  const admission=createIncidentBatchAdmission(guarded,{enabled:true,permanentOwnerId:ownerId,
    lanes:p.lanes,authorizeLocked:authority.authorizeAdmissionLocked});
  if(!admission)return null;
  const canRunLocked=async(q:Queryable,i:Identity)=>i.actorId===ownerId&&hex.test(i.sessionHash)&&
    await authority.authorizeAdmissionLocked(q,{...i},'run')===true;
  const policy:IncidentRecoveryBatchHttpPolicy={
    enabled:true,permanentOwnerId:ownerId,
    authenticateSession:authority.authenticateSession,currentGrant:authority.currentGrant,
    authorizeEpochLocked:authority.authorizeEpochLocked,
    authorizeJournalLocked:authority.authorizeJournalLocked,authorizeEvidenceLocked:authority.authorizeEvidenceLocked,
    ...admission,
    batch:{enabled:true,authorizeDiscoveryLocked:canRunLocked,
      notice:{enabled:true,criticalAfterMs,protectedBatchNotices:true,
        triage:{enabled:true,permanentOwnerId:ownerId,reviewWithinMs,allowedAssigneeIds:[],
          // This module never assigns. The existing notice helper requests
          // an exclusive triage read; Q also pins the original exact epoch.
          authorizeLocked:(q,i,_ref,_mode)=>canRunLocked(q,i)},
        authorizeNoticeLocked:async(q,i,_ref,_level,recipient)=>recipient===ownerId&&await canRunLocked(q,i)
      }
    }
  };
  let mounted=false;
  return {
    /** Explicit startup action only, after independent storage acceptance.
     * Failure leaves all three routes absent; existing routes are never replaced. */
    async mount(r:Router):Promise<boolean>{
      if(mounted)return false;
      if(paths.some(([method,path])=>r.match(method,path)))return false;
      try{
        await guarded.tx(async()=>true);
      }catch{return false;}
      if(mounted||paths.some(([method,path])=>r.match(method,path)))return false;
      registerIncidentRecoveryBatchRoutes(r,guarded,policy);
      mounted=paths.every(([method,path])=>!!r.match(method,path));
      return mounted;
    }
  };
}
