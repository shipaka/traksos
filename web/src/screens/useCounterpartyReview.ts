import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {CounterpartyReviewLifecycle,type CounterpartyReviewGrant,type ReviewClock} from './counterpartyReviewLifecycle.ts';

export type CounterpartyReviewRead=(documentId:string,signal:AbortSignal)=>Promise<unknown>;
/** Existing JSON transport already binds bearer and deadline, but has no caller
 * cancellation. Discard aborted replies and retain the slot until get settles.
 */
export const readCounterpartyReviewViaApi:CounterpartyReviewRead=async(id,signal)=>{
  if(signal.aborted)throw Error('Cancelled');
  const result=await get<unknown>('/api/admin/payments/'+encodeURIComponent(id)+'/counterparty-review');
  if(signal.aborted)throw Error('Cancelled');
  return result;
};
const clock=():ReviewClock=>({wall:Date.now(),mono:performance.now()});
const available=()=>document.visibilityState==='visible'&&navigator.onLine&&!!getToken();
function same(a:CounterpartyReviewGrant|null,b:CounterpartyReviewGrant|null):boolean{
  return !!a&&!!b&&a.allowed===b.allowed&&a.documentId===b.documentId&&
    a.sessionGeneration===b.sessionGeneration&&a.grantGeneration===b.grantGeneration&&a.expiresAtMs===b.expiresAtMs;
}
/** Candidate private workspace hook. Parent supplies independently issued,
 * non-reused exact document capability and clears it on every auth transition.
 * No fetch on mount/online/focus/permission update; explicit refresh only.
 */
export function useCounterpartyReview(grant:CounterpartyReviewGrant|null,read:CounterpartyReviewRead=readCounterpartyReviewViaApi){
  const lifecycle=useRef(new CounterpartyReviewLifecycle()).current;
  const [version,setVersion]=useState(0);
  const mounted=useRef(false);
  const current=useRef(grant);current.current=grant;
  const bearer=useRef(getToken());
  const live=useRef(false);
  const reader=useRef(read);reader.current=read;
  const notify=()=>{if(mounted.current)setVersion(v=>v+1);};
  function sync(){
    if(bearer.current!==getToken()){
      lifecycle.invalidate();bearer.current=getToken();
    }
    lifecycle.sync(current.current,clock(),live.current&&available());
  }
  useEffect(()=>{
    mounted.current=true;live.current=available();
    const invalidate=()=>{live.current=false;lifecycle.invalidate();notify();};
    const visible=()=>{if(document.visibilityState!=='visible')invalidate();else{live.current=available();sync();notify();}};
    const online=()=>{live.current=available();sync();notify();};
    const connection=(e:Event)=>{if((e as CustomEvent<{online?:boolean}>).detail?.online===false)invalidate();};
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('offline',invalidate);window.addEventListener('online',online);
    window.addEventListener('pagehide',invalidate);window.addEventListener('pageshow',online);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    window.addEventListener('traksos-connection',connection);
    sync();notify();
    const timer=window.setInterval(()=>{sync();notify();},500);
    return ()=>{
      mounted.current=false;live.current=false;lifecycle.invalidate();window.clearInterval(timer);
      document.removeEventListener('visibilitychange',visible);
      window.removeEventListener('offline',invalidate);window.removeEventListener('online',online);
      window.removeEventListener('pagehide',invalidate);window.removeEventListener('pageshow',online);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
      window.removeEventListener('traksos-connection',connection);
    };
  },[lifecycle]);
  useEffect(()=>{
    // New parent grant may explicitly re-enable after an invalidation, never
    // re-enable a retired generation (enforced by lifecycle).
    live.current=available();sync();notify();
  },[grant?.allowed,grant?.documentId,grant?.sessionGeneration,grant?.grantGeneration,grant?.expiresAtMs]);
  const refresh=async()=>{
    sync();
    const request=lifecycle.begin(clock());
    notify();
    if(!request)return;
    try{
      const payload=await reader.current(request.documentId,request.signal);
      sync();lifecycle.finish(request,payload,clock());
    }catch{lifecycle.fail(request);}
    finally{notify();}
  };
  // No old result on the render that changes props, before effects run.
  // snapshot is time-checked; events/timer schedule subsequent render.
  void version;
  const now=clock();
  const state=mounted.current&&available()&&bearer.current===getToken()?lifecycle.snapshot(now):null;
  if(!state||!same(state.context,grant))return null;
  return {context:state.context,envelope:state.envelope,nowMs:now.wall,pending:state.pending,busy:state.busy,onRefresh:()=>void refresh()};
}
