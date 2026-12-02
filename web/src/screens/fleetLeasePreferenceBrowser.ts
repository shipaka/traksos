import {api,getToken} from '../api.ts';
import {FleetLeasePreferenceClient} from './fleetLeasePreferenceClient.ts';
import type {PreferenceGrant} from './fleetLeaseReminderPreferenceEditor.ts';

const path='/api/fleet/lease-reminder-preferences';
/** Create once in the existing authenticated workspace root, never per card.
 * resolveGrant must independently match the current bearer to a live parent
 * capability; presence of a token or a client role alone is not a grant. */
export function createFleetLeasePreferenceBrowser(resolveGrant:(currentToken:string)=>PreferenceGrant|null){
  let lastToken=getToken(),transportEpoch=0,connectionOnline=true;
  const client=new FleetLeasePreferenceClient({
    context(){
      const token=getToken();
      if(token!==lastToken){lastToken=token;++transportEpoch;}
      const foreground=document.visibilityState==='visible';
      // A server failure invalidates the displayed snapshot, but if the
      // browser is online the user may explicitly attempt a fresh GET.
      const online=navigator.onLine;
      return {grant:token&&foreground&&online?resolveGrant(token):null,foreground,online,transportEpoch};
    },
    now:()=>Math.floor(performance.now()),
    read:()=>api<unknown>('GET',path),
    save:body=>api<unknown>('POST',path,body)
  });
  const invalidate=()=>{++transportEpoch;client.invalidate();};
  const suspend=()=>{++transportEpoch;client.suspend();};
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
  return {client,invalidate,dispose(){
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
