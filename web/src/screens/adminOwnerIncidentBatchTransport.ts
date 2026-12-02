import {API_URL,getToken} from '../api.ts';
import {incidentBatchGrant,parseBatchInput,sameBatchInput,type BatchDependencies,type BatchGrant,type BatchInput} from './adminOwnerIncidentBatchView.ts';

const path='/api/admin/owner-attention/incident-recovery/batch';
const dbName='traksos-owner-incident-batch-v1',storeName='pending';
function openDb():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(dbName,1);
    let expired=false;
    const timer=setTimeout(()=>{expired=true;reject(Error('batch_storage_timeout'));},5000);
    const fail=()=>{expired=true;clearTimeout(timer);reject(Error('batch_storage_unavailable'));};
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(storeName))req.result.createObjectStore(storeName);};
    req.onerror=fail;req.onblocked=fail;
    req.onsuccess=()=>{clearTimeout(timer);if(expired){req.result.close();return;}resolve(req.result);};
  });
}
async function slot<T>(actorId:string,mode:IDBTransactionMode,read:(value:unknown,s:IDBObjectStore)=>T):Promise<T>{
  const db=await openDb();
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(storeName,mode);
    const s=tx.objectStore(storeName),req=s.get(actorId);
    let result:T;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(Error('batch_storage_aborted'));
    tx.onerror=()=>reject(Error('batch_storage_error'));
    req.onsuccess=()=>{try{result=read(req.result,s);}catch{tx.abort();}};
  });}finally{db.close();}
}
/** Browser-only pending slot. IndexedDB read/write transactions serialize
 * tabs on one origin; P is the cross-device authority. No token stored. */
export function createIncidentBatchBrowserDependencies(grant:BatchGrant,
  isCurrent:(grant:BatchGrant)=>boolean):BatchDependencies{
  const pinned=incidentBatchGrant(grant,grant.actorId),token=getToken();
  if(!pinned||!token)throw Error('batch_browser_grant_missing');
  const current=(g:BatchGrant)=>g.actorId===pinned.actorId&&g.generation===pinned.generation&&
    getToken()===token&&document.visibilityState==='visible'&&navigator.onLine&&isCurrent({...pinned})===true;
  const check=(g:BatchGrant,i:BatchInput)=>{
    if(!current(g)||!parseBatchInput(i))throw Error('batch_browser_scope_changed');
  };
  async function post(g:BatchGrant,i:BatchInput,receipt:boolean){
    check(g,i);
    // Deliberately do not use general api(): it permits fetch redirects.
    const origin=location.origin,base=new URL(API_URL||origin,origin);
    if(location.protocol!=='https:'||base.origin!==origin||base.pathname!=='/'||
      base.search||base.hash||base.username||base.password||!/^[-A-Za-z0-9_]{43}$/.test(token!))
      throw Error('batch_transport_origin');
    const target=new URL(path+(receipt?'/receipt':''),origin);
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),30000);
    try{
      const response=await fetch(target.href,{method:'POST',redirect:'error',credentials:'omit',
        cache:'no-store',signal:abort.signal,headers:{'content-type':'application/json',authorization:'Bearer '+token},
        body:JSON.stringify(i)});
      if(!response.ok||response.redirected||response.url!==target.href||abort.signal.aborted||!current(g))
        throw Error('batch_transport_unavailable');
      const result:unknown=await response.json();
      if(abort.signal.aborted||!current(g))throw Error('batch_transport_scope_changed');
      return result;
    }finally{clearTimeout(timer);}
  }
  return {
    isCurrent:current,newRequestId:()=>crypto.randomUUID(),
    reserve:async(g,i)=>{check(g,i);return slot(g.actorId,'readwrite',(old,s)=>{
      if(old!==undefined||!current(g))return false;
      s.add(i,g.actorId);return true;
    });},
    pending:async g=>{
      if(!current(g))throw Error('batch_browser_scope_changed');
      return slot(g.actorId,'readonly',old=>{
        if(old===undefined)return null;
        const i=parseBatchInput(old);if(!i)throw Error('batch_storage_corrupt');return i;
      });
    },
    clear:async(g,i)=>{
      // For known pre-send cancellation the original caller may have lost
      // foreground/session; exact old actor+request CAS never touches another slot.
      if(g.actorId!==pinned.actorId||g.generation!==pinned.generation||!parseBatchInput(i))return false;
      return slot(g.actorId,'readwrite',(old,s)=>{
        const previous=parseBatchInput(old);if(!previous||!sameBatchInput(previous,i))return false;
        s.delete(g.actorId);return true;
      });
    },
    send:(g,i)=>post(g,i,false),
    receipt:(g,i)=>post(g,i,true)
  };
}
