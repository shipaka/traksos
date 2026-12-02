import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {createOwnerIncidentBatchAccess,AdminOwnerIncidentBatchAccessHost} from './adminOwnerIncidentBatchHost.tsx';
import {IncidentBatchLifecycle,type BatchAuthObservation} from './adminOwnerIncidentBatchLifecycle.ts';
import type {IncidentBatchAccess,BatchAccessScope} from './adminOwnerIncidentBatchAccess.ts';

type ConfirmedAuth={actorId:string;token:string;confirmation:string};
type Value={access:IncidentBatchAccess;scope:BatchAccessScope|null;enabled:boolean};
const Context=createContext<Value|null>(null);
function make(){
 let access:IncidentBatchAccess;
 const lifecycle=new IncidentBatchLifecycle({token:getToken,visible:()=>document.visibilityState==='visible',
   online:()=>navigator.onLine,generation:()=>crypto.randomUUID(),invalidate:()=>access.invalidate()});
 access=createOwnerIncidentBatchAccess(lifecycle.isCurrent);
 return {lifecycle,access};
}
/** Mount above keyed navigation, inside MeCtx, not inside the card.
 * Parent passes a fresh accepted /me observation bound to its request token.
 * Disabled by default; this file does not mount itself. */
export function AdminOwnerIncidentBatchBoundary({enabled=false,confirmed,children}:{enabled?:boolean;confirmed:ConfirmedAuth|null;children:ReactNode}){
 const {me,mode}=useMe(),token=getToken();
 const [{lifecycle,access}]=useState(make);
 const [scope,setScope]=useState<BatchAccessScope|null>(null);
 const latest=useRef<BatchAuthObservation|null>(null);
 const observed=enabled&&confirmed&&me&&token===confirmed.token&&me.id===confirmed.actorId?{
   actorId:me.id,token:confirmed.token,confirmation:confirmed.confirmation,roles:[...me.roles],ownerId:me.owner_id,mode}:null;
 useLayoutEffect(()=>{
   const sync=()=>setScope(lifecycle.snapshot());
   const unsubscribe=lifecycle.subscribe(sync);
   const auth=()=>{latest.current=null;lifecycle.retireAuthentication();sync();};
   const hide=()=>{lifecycle.foregroundLost();sync();};
   const visibility=()=>{if(document.visibilityState!=='visible')hide();else{lifecycle.refresh();sync();}};
   const offline=()=>{lifecycle.connectionLost();sync();};
   const online=()=>{lifecycle.connectionRestored();sync();};
   const connection=(e:Event)=>{const value=(e as CustomEvent).detail?.online;if(value===false)offline();else if(value===true)online();};
   for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,auth);
   window.addEventListener('pagehide',hide);window.addEventListener('pageshow',visibility);
   window.addEventListener('offline',offline);window.addEventListener('online',online);window.addEventListener('traksos-connection',connection);
   document.addEventListener('visibilitychange',visibility);
   sync();
   return ()=>{
     unsubscribe();latest.current=null;lifecycle.retireAuthentication();
     for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,auth);
     window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',visibility);
     window.removeEventListener('offline',offline);window.removeEventListener('online',online);window.removeEventListener('traksos-connection',connection);
     document.removeEventListener('visibilitychange',visibility);
   };
 },[lifecycle]);
 useLayoutEffect(()=>{
   latest.current=observed;lifecycle.observe(observed);setScope(lifecycle.snapshot());
 },[lifecycle,enabled,confirmed?.actorId,confirmed?.confirmation,confirmed?.token,me?.id,me?.owner_id,me?.roles.join(','),mode,token]);
 const current=scope&&observed&&scope.actorId===observed.actorId&&lifecycle.isCurrent(scope)?scope:null;
 return <Context.Provider value={{access,scope:current,enabled:enabled&&!!current}}>{children}</Context.Provider>;
}
/** Explicit slot for the owner attention screen. Unmounting the slot retires
 * access even though the retained root and local pending storage survive. */
export function AdminOwnerIncidentBatchSlot(){
 const ctx=useContext(Context);
 const access=ctx?.access;
 useLayoutEffect(()=>()=>{access?.invalidate();},[access]);
 if(!ctx?.enabled||!ctx.scope)return null;
 return <AdminOwnerIncidentBatchAccessHost access={ctx.access} scope={ctx.scope} enabled={true}/>;
}
