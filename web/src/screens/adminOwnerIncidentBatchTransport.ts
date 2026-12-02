import {API_URL,getToken,setToken} from '../api.ts';
import {incidentBatchGrant,parseBatchInput,sameBatchInput,type BatchDependencies,type BatchGrant,type BatchInput} from './adminOwnerIncidentBatchView.ts';

import {decodeIncidentBatchCapability,type IncidentBatchCapability} from './adminOwnerIncidentBatchCapability.ts';

const path='/api/admin/owner-attention/incident-recovery/batch';
const liveBrowser=(token:string)=>getToken()===token&&document.visibilityState==='visible'&&navigator.onLine;
function targetUrl(suffix:''|'/receipt'|'/capability',token:string){
  const origin=location.origin,base=new URL(API_URL||origin,origin);
  if(location.protocol!=='https:'||base.origin!==origin||base.pathname!=='/'||
    base.search||base.hash||base.username||base.password||!/^[-A-Za-z0-9_]{43}$/.test(token))
    throw Error('batch_transport_origin');
  return new URL(path+suffix,origin).href;
}
async function request(suffix:''|'/receipt'|'/capability',token:string,current:()=>boolean,
  command?:{input:BatchInput;binding:string}):Promise<unknown>{
  if(!current()||!liveBrowser(token))throw Error('batch_transport_scope_changed');
  if(suffix==='/capability'?command!==undefined:!command||!parseBatchInput(command.input)||!(/^[a-f0-9]{64}$/).test(command.binding))
    throw Error('batch_transport_command');
  const target=targetUrl(suffix,token),abort=new AbortController(),timer=setTimeout(()=>abort.abort(),suffix==='/capability'?12000:30000);
  try{
    const response=await fetch(target,{method:command?'POST':'GET',redirect:'error',credentials:'omit',
      cache:'no-store',signal:abort.signal,headers:{authorization:'Bearer '+token,...(command?{
        'content-type':'application/json','x-traksos-incident-batch-binding':command.binding}: {})},
      ...(command?{body:JSON.stringify(command.input)}:{})});
    if(response.status===401&&response.url===target&&!response.redirected&&getToken()===token){
      setToken(null);window.dispatchEvent(new Event('traksos-auth-expired'));
    }
    if(!response.ok||response.redirected||response.url!==target||abort.signal.aborted||!current()||!liveBrowser(token))
      throw Error('batch_transport_unavailable');
    const result:unknown=await response.json();
    if(abort.signal.aborted||!current()||!liveBrowser(token))throw Error('batch_transport_scope_changed');
    return result;
  }finally{clearTimeout(timer);}
}
export async function fetchIncidentBatchCapability(actorId:string,current:()=>boolean):Promise<unknown>{
  const token=getToken();
  if(!token)throw Error('batch_browser_grant_missing');
  const raw=await request('/capability',token,current);
  const c=decodeIncidentBatchCapability(raw,actorId);
  return c?{status:'available',...c}:{status:'unavailable'};
}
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
    const tx=mode==='readwrite'?db.transaction(storeName,mode,{durability:'strict'}):db.transaction(storeName,mode);
    if(mode==='readwrite'&&tx.durability!=='strict'){tx.abort();reject(Error('batch_storage_durability'));return;}
    const s=tx.objectStore(storeName),req=s.get(actorId);
    let result:T;
    const timer=setTimeout(()=>{try{tx.abort();}catch{/* commit may already be uncertain */}reject(Error('batch_storage_timeout'));},8000);
    tx.oncomplete=()=>{clearTimeout(timer);resolve(result);};
    tx.onabort=()=>{clearTimeout(timer);reject(Error('batch_storage_aborted'));};
    tx.onerror=()=>{clearTimeout(timer);reject(Error('batch_storage_error'));};
    req.onsuccess=()=>{try{result=read(req.result,s);}catch{tx.abort();}};
  });}finally{db.close();}
}
/** Browser-only pending slot. IndexedDB read/write transactions serialize
 * tabs on one origin; P is the cross-device authority. No token stored. */
export function createIncidentBatchBrowserDependencies(grant:BatchGrant,
  isCurrent:(grant:BatchGrant)=>boolean,capability:IncidentBatchCapability):BatchDependencies{
  const pinned=incidentBatchGrant(grant,grant.actorId),token=getToken();
  const cap=decodeIncidentBatchCapability({status:'available',...capability},grant.actorId);
  if(!pinned||!token||!cap)throw Error('batch_browser_grant_missing');
  const current=(g:BatchGrant)=>g.actorId===pinned.actorId&&g.generation===pinned.generation&&
    getToken()===token&&document.visibilityState==='visible'&&navigator.onLine&&isCurrent({...pinned})===true;
  const check=(g:BatchGrant,i:BatchInput)=>{
    if(!current(g)||!parseBatchInput(i))throw Error('batch_browser_scope_changed');
  };
  async function post(g:BatchGrant,i:BatchInput,receipt:boolean){
    check(g,i);
    const binding=receipt?cap!.receiptBinding:cap!.runBinding;
    if(!binding)throw Error('batch_mode_denied');
    return request(receipt?'/receipt':'',token!,()=>current(g),{input:i,binding});
  }
  return {
    isCurrent:current,newRequestId:()=>crypto.randomUUID(),
    canRun:()=>!!cap.runBinding,canReceipt:()=>!!cap.receiptBinding,
    reserve:async(g,i)=>{check(g,i);if(!cap.runBinding)return false;return slot(g.actorId,'readwrite',(old,s)=>{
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
