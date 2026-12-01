import {validStoTimeScope} from './stoEmployeeTimeView.ts';
import {sameStoTimeContext,type StoTimeCommandContext} from './stoEmployeeTimeCommand.ts';
import {StoTimeRecovery,type StoRecoverySessionFence,type StoRecoveryFence} from './stoEmployeeTimeRecovery.ts';
import {StoIndexedRecoveryStore,initializeStoRecoverySession,readStoRecoverySessionKey,
  revokeStoRecoverySession,type StoRecoveryStorageFence} from './stoEmployeeTimeRecoveryStore.ts';
import type {StoDurableCapability} from './stoEmployeeTimeDurableDispatch.ts';

/** Issued by a trusted authenticated session controller. Slot and epoch are
 * nonsecret, stable across reload of the SAME session, never reassigned. */
export type StoRecoveryIdentity={slot:string;actorId:string;sessionEpoch:string};
export type StoRecoverySessionLease=Readonly<StoRecoveryIdentity&{isCurrent:()=>boolean}>;
const valid=(i:StoRecoveryIdentity)=>/^[a-zA-Z0-9_-]{16,128}$/.test(i.slot)&&
  validStoTimeScope({stationId:i.actorId,employeeId:i.actorId,bookingId:i.actorId})&&
  typeof i.sessionEpoch==='string'&&i.sessionEpoch.trim().length>0&&i.sessionEpoch.length<=128;
export async function stoRecoverySessionBinding(i:StoRecoveryIdentity){
  if(!valid(i))throw Error('invalid recovery identity');
  const bytes=new TextEncoder().encode(JSON.stringify(['traksos-sto-session-v2',i.slot,i.actorId,i.sessionEpoch]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
function live(lease:StoRecoverySessionLease){
  try{return valid(lease)&&lease.isCurrent()===true;}catch{return false;}
}
async function storageFence(lease:StoRecoverySessionLease):Promise<StoRecoveryStorageFence>{
  if(!live(lease))throw Error('recovery session unavailable');
  const binding=await stoRecoverySessionBinding(lease);
  if(!live(lease))throw Error('recovery session changed');
  return Object.freeze({slot:lease.slot,binding,isCurrent:()=>live(lease)});
}
/** Caller must supply the actual live slot lease, not a local guessed epoch.
 * Provision only on explicit trusted evidence of a never-used session.
 * Resume reads the existing key: it never generates a substitute. */
export async function openStoRecoverySession(factory:IDBFactory,input:StoRecoverySessionLease,
  mode:'provision-new'|'resume-existing'){
  const lease=Object.freeze({...input});
  const f=await storageFence(lease);
  if(mode==='provision-new'){
    const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    if(!live(lease))throw Error('recovery session changed');
    await initializeStoRecoverySession(factory,f,key);
  }else if(mode!=='resume-existing')throw Error('invalid recovery session mode');
  // Return the committed structured-cloned key, not the pre-commit instance.
  const key=await readStoRecoverySessionKey(factory,f);
  if(!live(lease))throw Error('recovery session changed');
  let closed=false;
  const current=()=>!closed&&live(lease);
  const storage=new StoIndexedRecoveryStore(factory,{...f,isCurrent:current});
  const recovery=new StoTimeRecovery(storage);
  const session:StoRecoverySessionFence=Object.freeze({slot:lease.slot,actorId:lease.actorId,
    sessionEpoch:lease.sessionEpoch,key,isCurrent:current});
  // Separate live booking/authority grant must be issued by the parent.
  function capability(authorize:(context:StoTimeCommandContext)=>boolean):StoDurableCapability{
    return Object.freeze({recovery,fence:(context:StoTimeCommandContext):StoRecoveryFence=>{
      const fixed=Object.freeze({...context});
      const allowed=()=>current()&&sameStoTimeContext(fixed,fixed)&&fixed.actorId===lease.actorId&&
        fixed.sessionEpoch===lease.sessionEpoch&&authorize(fixed)===true;
      if(!allowed())throw Error('booking recovery grant unavailable');
      return Object.freeze({slot:lease.slot,context:fixed,key,isCurrent:allowed});
    }});
  }
  /** Stop this controller immediately before account switch/logout.
   * Does NOT cancel server work or revoke a different tab's controller. */
  function close(){closed=true;}
  return Object.freeze({session,recovery,capability,close});
}
/** Separate trusted logout authorization, retained through the local commit.
 * Must follow confirmed exact-session logout and explicit acknowledgment of
 * possible loss of recovery evidence if discardPending is requested. */
export async function revokeStoRecoveryIdentity(factory:IDBFactory,lease:StoRecoverySessionLease,
  confirmation:{serverLogoutConfirmed:true;discardPending:boolean}){
  if(confirmation?.serverLogoutConfirmed!==true)throw Error('logout not confirmed');
  const fixed=Object.freeze({...lease});
  const f=await storageFence(fixed);
  return revokeStoRecoverySession(factory,f,confirmation.discardPending===true);
}
