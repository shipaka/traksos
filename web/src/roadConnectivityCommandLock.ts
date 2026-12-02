import {type NoteScope,scopeKey} from './roadConnectivityNote.ts';
import {type LocalFence,localCurrent} from './roadConnectivityLocalFence.ts';
import {boundedRoadOperation,ROAD_CRYPTO_MS} from './roadConnectivityDeadline.ts';

export const ROAD_LOCK_ACQUIRE_MS=2000;
export type RoadLockOutcome='completed'|'busy'|'unavailable'|'cancelled';
export type RoadLockProvider=(name:string,granted:(acquired:boolean)=>Promise<void>)=>Promise<unknown>;

/** Scope across bearer changes, not a separate lock per session.
 * The digest is pseudonymous, not a secret or proof of authorization. */
export async function roadCommandLockName(scope:NoteScope,signal?:AbortSignal):Promise<string>{
  const input=new TextEncoder().encode('TrakSOS-road-command-v1:'+scopeKey(scope).toLowerCase());
  const digest=await boundedRoadOperation('crypto',ROAD_CRYPTO_MS,
    ()=>crypto.subtle.digest('SHA-256',input),signal);
  return 'traksos-road-command-v1:'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export function browserRoadLockProvider():RoadLockProvider|undefined{
  try{
    if(typeof navigator==='undefined'||!navigator.locks||typeof navigator.locks.request!=='function')return undefined;
    const locks=navigator.locks;
    return (name,callback)=>locks.request(name,{mode:'exclusive',ifAvailable:true},lock=>callback(lock!==null));
  }catch{return undefined;}
}
/** Only the acquisition is bounded. Once granted, hold the lock until the
 * real work promise settles; never release via a racing operation timeout.
 * A late grant after cancellation or acquisition timeout runs no work. */
export function runRoadCommandLock(name:string,fence:LocalFence,work:()=>Promise<void>,
  provider:RoadLockProvider|undefined,ms=ROAD_LOCK_ACQUIRE_MS):Promise<RoadLockOutcome>{
  if(!localCurrent(fence))return Promise.resolve('cancelled');
  if(!provider||!Number.isFinite(ms)||ms<=0)return Promise.resolve('unavailable');
  return new Promise<RoadLockOutcome>((resolve,reject)=>{
    let state:'waiting'|'running'|'done'='waiting';
    const cleanup=()=>{clearTimeout(timer);fence.signal.removeEventListener('abort',cancel);};
    const finishWaiting=(result:RoadLockOutcome)=>{
      if(state!=='waiting')return;
      state='done';cleanup();resolve(result);
    };
    const cancel=()=>finishWaiting('cancelled');
    const timer=setTimeout(()=>finishWaiting('unavailable'),ms);
    fence.signal.addEventListener('abort',cancel,{once:true});
    if(!localCurrent(fence)){cancel();return;}
    const acquired=async(granted:boolean)=>{
      if(state!=='waiting')return;
      if(!localCurrent(fence)){cancel();return;}
      if(!granted){finishWaiting('busy');return;}
      state='running';cleanup();
      try{
        await work();
        state='done';resolve(localCurrent(fence)?'completed':'cancelled');
      }catch(error){state='done';reject(error);}
    };
    try{
      Promise.resolve(provider(name,acquired)).then(
        ()=>finishWaiting('unavailable'),
        ()=>finishWaiting('unavailable')
      );
    }catch{finishWaiting('unavailable');}
  });
}
export async function withRoadCommandLock(scope:NoteScope,fence:LocalFence,
  work:()=>Promise<void>,provider=browserRoadLockProvider()):Promise<RoadLockOutcome>{
  if(!localCurrent(fence))return 'cancelled';
  if(!provider)return 'unavailable';
  let name:string;
  try{name=await roadCommandLockName(scope,fence.signal);}
  catch{return localCurrent(fence)?'unavailable':'cancelled';}
  return runRoadCommandLock(name,fence,work,provider);
}
