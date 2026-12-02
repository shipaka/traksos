import {api,getToken} from '../api.ts';
import {FleetDefectPartsClient} from './fleetDefectPartsClient.ts';
import type {PartsGrant} from './fleetDefectPartsView.ts';

// Retain one instance for the authenticated parent workspace, not a component
// render. The parent owns grants, intent issuance and explicit retry controls.
export function createFleetDefectPartsTransport(isCurrent:(g:PartsGrant)=>boolean){
  const token=getToken();
  if(!token)throw Error('session_required');
  let closed=false;
  const live=()=>!closed&&getToken()===token;
  const client=new FleetDefectPartsClient({
    post:(path,body)=>{
      if(!live()||!navigator.onLine||document.hidden)throw Error('session_or_connection_changed');
      return api<unknown>('POST',path,body);
    },
    isCurrent:g=>live()&&isCurrent(g),
    online:()=>navigator.onLine&&!document.hidden,
    now:()=>performance.now(),
    newId:()=>globalThis.crypto.randomUUID(),
  });
  const invalidate=()=>client.invalidate();
  const close=()=>{closed=true;invalidate();};
  window.addEventListener('traksos-auth-external-change',close);
  window.addEventListener('traksos-auth-expired',close);
  window.addEventListener('offline',invalidate);
  document.addEventListener('visibilitychange',invalidate);
  return {client,dispose(){
    close();
    window.removeEventListener('traksos-auth-external-change',close);
    window.removeEventListener('traksos-auth-expired',close);
    window.removeEventListener('offline',invalidate);
    document.removeEventListener('visibilitychange',invalidate);
  }};
}
