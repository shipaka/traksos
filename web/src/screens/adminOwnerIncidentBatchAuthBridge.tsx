import {useLayoutEffect,useState} from 'react';
import {getToken} from '../api.ts';
import {IncidentBatchAuthConfirmation,type ConfirmedBatchAuth} from './adminOwnerIncidentBatchAuthConfirmation.ts';
/** Call once in App, above all route and auth branches. Existing reload()
 * owns actual requests, sequence comparison, offline identity and errors.
 * This adapter is not another auth provider and performs no network calls. */
export function useIncidentBatchAuthBridge(enabled=false){
 const [controller]=useState(()=>new IncidentBatchAuthConfirmation({
   token:getToken,visible:()=>document.visibilityState==='visible',
   online:()=>navigator.onLine,generation:()=>crypto.randomUUID()
 }));
 const [confirmation,setConfirmation]=useState<ConfirmedBatchAuth|null>(null);
 useLayoutEffect(()=>{
   const sync=()=>setConfirmation(enabled?controller.snapshot():null);
   const off=controller.subscribe(sync);
   const retire=()=>controller.invalidate();
   const visibility=()=>{if(document.visibilityState!=='visible')retire();};
   const connectivity=(e:Event)=>{if((e as CustomEvent).detail?.online===false)retire();};
   for(const event of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired','offline','pagehide'])
     window.addEventListener(event,retire);
   window.addEventListener('traksos-connection',connectivity);
   document.addEventListener('visibilitychange',visibility);
   if(!enabled)retire();sync();
   return ()=>{
     off();controller.invalidate();
     for(const event of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired','offline','pagehide'])
       window.removeEventListener(event,retire);
     window.removeEventListener('traksos-connection',connectivity);
     document.removeEventListener('visibilitychange',visibility);
   };
 },[controller,enabled]);
 return {controller,confirmed:enabled&&confirmation&&controller.snapshot()?.confirmation===confirmation.confirmation?confirmation:null};
}
