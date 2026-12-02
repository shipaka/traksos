import {API_URL,getToken} from '../api.ts';
import {FleetLeasePreferenceClient} from './fleetLeasePreferenceClient.ts';
import type {PreferenceGrant} from './fleetLeaseReminderPreferenceEditor.ts';

import {discoverLeasePreferenceCapability,liveLeasePreferenceGrant,sameLeasePreferenceGrant,
  readBoundLeasePreferences,saveBoundLeasePreferences,type TimedLeasePreferenceGrant,
  type LeasePreferenceTransportDependencies} from './fleetLeasePreferenceTransport.ts';

const now=()=>Math.floor(performance.now());
/** Create once in the existing authenticated workspace root, never per card.
 * resolveGrant must independently match the current bearer to a live parent
 * capability; presence of a token or a client role alone is not a grant. */
export function createFleetLeasePreferenceBrowser(resolveGrant:(currentToken:string)=>TimedLeasePreferenceGrant|null,
  onBoundary:(kind:'hard'|'suspend')=>void=()=>{}){
  let lastToken=getToken(),transportEpoch=0,connectionOnline=true,disposed=false,discovering=false;
  function observeToken(){
    const token=getToken();
    if(token!==lastToken){lastToken=token;++transportEpoch;}
    return token;
  }
  function live(token:string){
    return !disposed&&getToken()===token&&document.visibilityState==='visible'&&navigator.onLine;
  }
  function currentGrant(token:string){
    return live(token)?liveLeasePreferenceGrant(resolveGrant(token),now()):null;
  }
  function transport(token:string,guard:()=>boolean):LeasePreferenceTransportDependencies{
    const epoch=transportEpoch;
    return {origin:location.origin,apiBase:API_URL,token,now,fetch:(url,options)=>window.fetch(url,options),
      isCurrent:()=>live(token)&&observeToken()===token&&transportEpoch===epoch&&guard()===true};
  }
  function boundTransport(grant:PreferenceGrant){
    const token=observeToken();
    if(!token)throw Error('lease preference session unavailable');
    return transport(token,()=>sameLeasePreferenceGrant(grant,currentGrant(token)));
  }
  const client=new FleetLeasePreferenceClient({
    context(){
      const token=observeToken();
      const foreground=document.visibilityState==='visible';
      // A server failure invalidates the displayed snapshot, but if the
      // browser is online the user may explicitly attempt a fresh GET.
      const online=navigator.onLine;
      return {grant:token&&foreground&&online?currentGrant(token):null,foreground,online,transportEpoch};
    },
    now,
    read:grant=>readBoundLeasePreferences(boundTransport(grant),grant),
    save:(body,grant)=>saveBoundLeasePreferences(boundTransport(grant),grant,body)
  });
  const invalidate=()=>{++transportEpoch;onBoundary('hard');client.invalidate();};
  const suspend=()=>{++transportEpoch;onBoundary('suspend');client.suspend();};
  const visible=()=>{suspend();};
  const offline=()=>{connectionOnline=false;suspend();};
  const online=()=>{connectionOnline=true;suspend();};
  const connection=(e:Event)=>{
    const v=(e as CustomEvent<{online?:boolean}>).detail?.online;
    if(v===false&&connectionOnline){connectionOnline=false;invalidate();}
    else if(v===true&&!connectionOnline){connectionOnline=true;client.refreshView();}
  };
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('pagehide',suspend);
  window.addEventListener('pageshow',suspend);
  window.addEventListener('offline',offline);
  window.addEventListener('online',online);
  window.addEventListener('traksos-connection',connection);
  window.addEventListener('traksos-auth-expired',invalidate);
  window.addEventListener('traksos-auth-external-change',invalidate);
  // Presentation only; no automatic reads or writes. The action path checks
  // freshness independently even when the browser throttles its timer.
  const tick=window.setInterval(()=>{if(document.visibilityState==='visible')client.refreshView();},1000);
  return {client,invalidate,
    // Parent must independently confirm current actor and non-reused generation,
    // then recheck them before installing the returned lease. No automatic discovery.
    async discover(actorId:string,generation:number,parentIsCurrent:()=>boolean){
      const token=observeToken();
      if(!token||disposed||discovering)return null;
      discovering=true;
      try{return await discoverLeasePreferenceCapability(transport(token,parentIsCurrent),actorId,generation);}
      finally{discovering=false;}
    },
    dispose(){
    disposed=true;++transportEpoch;
    window.clearInterval(tick);
    document.removeEventListener('visibilitychange',visible);
    window.removeEventListener('pagehide',suspend);
    window.removeEventListener('pageshow',suspend);
    window.removeEventListener('offline',offline);
    window.removeEventListener('online',online);
    window.removeEventListener('traksos-connection',connection);
    window.removeEventListener('traksos-auth-expired',invalidate);
    window.removeEventListener('traksos-auth-external-change',invalidate);
    lastToken=null;client.dispose();
  }};
}
