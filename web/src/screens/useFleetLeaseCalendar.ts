import {useCallback,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getToken} from '../api.ts';
import {LEASE_CALENDAR_MAX_AGE_MS,sameLeaseCalendarContext,validLeaseCalendarContext,
  type LeaseCalendarContext} from './fleetLeaseCalendarView.ts';
import {FleetLeaseCalendarLifecycle,LEASE_CALENDAR_REQUEST_MAX_MS,type LeaseCalendarRead} from './fleetLeaseCalendarLifecycle.ts';

const clock=()=>Math.floor(performance.now());
const foreground=()=>document.visibilityState==='visible'&&document.hasFocus()&&navigator.onLine!==false;
const grantKey=(grant:LeaseCalendarContext|null)=>validLeaseCalendarContext(grant)?
  JSON.stringify([grant.capability,grant.actorId,grant.sessionEpoch,grant.scopeEpoch,
    grant.generation,grant.from,grant.to]):'none';

/** Optional parent-owned hook. No independent route or automatic fetch.
 * The parent obtains a real grant, supplies the authorized read function,
 * and obtains a new grant revision after requiresGrant becomes true.
 * Vehicle labels are intentionally not retained by this hook.
 */
export function useFleetLeaseCalendar(grant:LeaseCalendarContext|null,read:LeaseCalendarRead){
  const [controller]=useState(()=>new FleetLeaseCalendarLifecycle(clock));
  const snapshot=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  const tokenRef=useRef<string|null>(null);
  const key=grantKey(grant);
  useLayoutEffect(()=>{
    const token=getToken();
    if(tokenRef.current!==null&&tokenRef.current!==token)controller.invalidate();
    if(!token||!foreground()||!validLeaseCalendarContext(grant)){
      controller.invalidate();tokenRef.current=null;return;
    }
    controller.setGrant(grant);
    tokenRef.current=token;
    // key represents every field of the parent grant, not object identity.
  },[controller,key]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(()=>{
    const invalidate=()=>controller.invalidate();
    const visibility=()=>{if(!foreground())invalidate();};
    const connection=(e:Event)=>{
      if((e as CustomEvent<{online?:boolean}>).detail?.online===false)invalidate();
    };
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('blur',invalidate);
    window.addEventListener('offline',invalidate);
    window.addEventListener('pagehide',invalidate);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    window.addEventListener('traksos-connection',connection);
    return ()=>{
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('blur',invalidate);
      window.removeEventListener('offline',invalidate);
      window.removeEventListener('pagehide',invalidate);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
      window.removeEventListener('traksos-connection',connection);
      controller.suspend();
    };
  },[controller]);

  useEffect(()=>{
    if(!snapshot.loading&&!snapshot.envelope)return;
    const start=snapshot.envelope?.receivedAtMs??snapshot.nowMs;
    const limit=snapshot.loading?LEASE_CALENDAR_REQUEST_MAX_MS:LEASE_CALENDAR_MAX_AGE_MS;
    let timer:number;
    const tick=()=>{
      const remaining=limit-(clock()-start);
      if(remaining>0){timer=window.setTimeout(tick,remaining);return;}
      controller.expire();
    };
    timer=window.setTimeout(tick,Math.max(0,limit-(clock()-start)));
    return ()=>window.clearTimeout(timer);
  },[controller,snapshot]);

  const refresh=useCallback(async()=>{
    const active=controller.getSnapshot().grant,token=getToken();
    if(!active||!grant||!sameLeaseCalendarContext(active,grant)||
      !token||tokenRef.current!==token||!foreground()){controller.invalidate();return;}
    await controller.refresh(async context=>{
      if(!foreground()||getToken()!==token)throw Error('calendar context changed');
      const payload=await read(context);
      if(!foreground()||getToken()!==token)throw Error('calendar context changed');
      return payload;
    });
  },[controller,grant,read]);

  // Hide old data synchronously during a parent range/account change, before
  // effects run. A different token never reuses a previous grant.
  const allowed=!!grant&&!!snapshot.grant&&sameLeaseCalendarContext(grant,snapshot.grant)&&
    !!getToken()&&getToken()===tokenRef.current&&foreground();
  return {current:allowed?snapshot.current:null,envelope:allowed?snapshot.envelope:null,
    nowMs:clock(),foreground:allowed,loading:allowed&&snapshot.loading,
    requiresGrant:snapshot.requiresGrant||!allowed,refresh,invalidate:()=>controller.invalidate()};
}
