import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import type {BatchJournalIdentity} from './incidentRecoveryBatchJournal.ts';

type Identity={actorId:string;sessionHash:string};
type Mode='run'|'receipt';
type Account={id:string;status:string;roles:readonly string[];owner_id:string|null};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const epoch=/^[A-Za-z0-9_-]{1,128}$/;
const valid=(i:Identity)=>uuid.test(i.actorId)&&hex.test(i.sessionHash);
const exact=(g:BatchJournalIdentity|null,i:Identity):g is BatchJournalIdentity=>
  !!g&&g.actorId===i.actorId&&g.sessionHash===i.sessionHash&&typeof g.epoch==='string'&&epoch.test(g.epoch);
const account=(a:Account|null,i:Identity)=>a?.id===i.actorId&&a.status==='active'&&a.owner_id===null&&
  Array.isArray(a.roles)&&a.roles.length===1&&a.roles[0]==='admin';

/** A session/epoch binding, not a credential and not authorization by itself.
 * The bearer and current locked authority remain mandatory for every POST. */
export function incidentBatchCapabilityBinding(g:BatchJournalIdentity,mode:Mode):string|null{
  if(!valid(g)||!epoch.test(g.epoch)||(mode!=='run'&&mode!=='receipt'))return null;
  return createHash('sha256').update(JSON.stringify(['incident-batch-capability-v1',mode,g.actorId,g.sessionHash,g.epoch])).digest('hex');
}
type Policy={enabled:boolean;permanentOwnerId:string;
  authenticateSession:(hash:string)=>Promise<Account|null>;
  currentGrant:(i:Identity,mode:Mode)=>Promise<BatchJournalIdentity|null>;
  reserveCapability:(i:Identity)=>Promise<boolean>;
  authorizeEpochLocked:(q:Queryable,g:BatchJournalIdentity,mode:Mode)=>Promise<boolean>};
export type IncidentBatchCapability={status:'unavailable'}|
  {status:'available';actorId:string;runBinding:string|null;receiptBinding:string|null};
const unavailable=():IncidentBatchCapability=>({status:'unavailable'});

/** A bounded, independently admitted read of both current grants. Null is
 * denial, never a fallback to a broader admin grant. No batch side effects. */
export async function readIncidentBatchCapability(db:Db,p:Policy|undefined,identity:Identity):Promise<IncidentBatchCapability>{
  if(config.sandboxInstance||db.driver!=='pg'||p?.enabled!==true||!valid(identity)||
    p.permanentOwnerId!==identity.actorId||typeof p.authenticateSession!=='function'||
    typeof p.currentGrant!=='function'||typeof p.reserveCapability!=='function'||
    typeof p.authorizeEpochLocked!=='function')return unavailable();
  const i={actorId:identity.actorId,sessionHash:identity.sessionHash};
  const auth=async()=>account(await p.authenticateSession(i.sessionHash),i);
  const grant=async(mode:Mode)=>{
    const g=await p.currentGrant({...i},mode);
    if(g===null)return null;
    if(!exact(g,i))throw Error('invalid_batch_capability_grant');
    return {...i,epoch:g.epoch};
  };
  try{
    if(!await auth()||await p.reserveCapability({...i})!==true)return unavailable();
    const run=await grant('run'),receipt=await grant('receipt');
    if(!run&&!receipt)return unavailable();
    const result=await db.tx(async q=>{
      await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
      if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return null;
      const live=await q.one<{id:string}>(`select u.id::text from users u join sessions s on s.user_id=u.id
        where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
          and u.deleted_at is null and u.delete_requested_at is null and u.owner_id is null
          and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s`,[i.actorId,i.sessionHash]);
      if(live?.id!==i.actorId)return null;
      const runBinding=run&&await p.authorizeEpochLocked(q,{...run},'run')===true?incidentBatchCapabilityBinding(run,'run'):null;
      const receiptBinding=receipt&&await p.authorizeEpochLocked(q,{...receipt},'receipt')===true?incidentBatchCapabilityBinding(receipt,'receipt'):null;
      return runBinding||receiptBinding?{runBinding,receiptBinding}:null;
    });
    if(!result||!await auth())return unavailable();
    // Reject a changed grant after the transaction, even if the new epoch
    // would otherwise be eligible. Never upgrade the captured observation.
    const afterRun=await grant('run'),afterReceipt=await grant('receipt');
    if(run?.epoch!==afterRun?.epoch||receipt?.epoch!==afterReceipt?.epoch)return unavailable();
    return {status:'available',actorId:i.actorId,...result};
  }catch{return unavailable();}
}
