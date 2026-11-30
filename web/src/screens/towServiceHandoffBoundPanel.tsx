import { useEffect, useState } from 'react';
import { get, getToken, onEvent } from '../api.ts';
import { useMe } from '../ui.tsx';
import { TowServiceHandoffPanel } from './towServiceHandoffPanel.tsx';
import { bindingPath, decodeBinding, type DetailScope, type HandoffBinding } from './towServiceHandoffBindingView.ts';

type Props=Omit<DetailScope,'accountId'>;

/** Positive canonical server binding is the opt-in capability. Disabled or
 * denied routes are invisible; no route, role or pair is inferred from URL. */
export function TowServiceHandoffBoundPanel(p:Props){
  const {me,mode}=useMe();
  const token=getToken();
  if(!me||!token||!me.roles.includes(p.role)||
    (p.role==='client'&&(mode!=='client'||me.owner_id!==null))||
    (p.role==='tow'&&mode!=='performer')||(p.role==='service'&&mode!=='service')||
    location.hash.startsWith('#/admin/test-center'))return null;
  const scope={...p,accountId:me.id};
  try{bindingPath(scope);}catch{return null;}
  return <LiveBinding key={JSON.stringify(scope)} scope={scope} token={token}/>;
}
function LiveBinding({scope,token}:{scope:DetailScope;token:string}){
  const [epoch,setEpoch]=useState(0);
  const [invalid,setInvalid]=useState(false);
  const [snapshot,setSnapshot]=useState<{epoch:number;token:string;binding:HandoffBinding|null}|null>(null);
  const path=bindingPath(scope);
  useEffect(()=>{
    const invalidate=()=>setInvalid(true);
    const refresh=()=>setEpoch(n=>n+1);
    const visible=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',visible);
    const unsubscribe=onEvent(e=>{
      if((e.type==='order'&&(scope.source==='booking'||e.orderId===scope.id))||e.type==='booking')refresh();
    });
    return ()=>{
      unsubscribe();
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',visible);
    };
  },[scope.source,scope.id]);
  useEffect(()=>{
    let live=true;
    if(invalid||getToken()!==token)return;
    void (async()=>{
      try{
        const binding=decodeBinding(await get<unknown>(path),scope);
        if(live&&getToken()===token)setSnapshot({epoch,token,binding});
      }catch{
        if(live&&getToken()===token)setSnapshot({epoch,token,binding:null});
      }
    })();
    return ()=>{live=false;};
  },[path,scope.accountId,epoch,token,invalid]);
  if(invalid||getToken()!==token||snapshot?.epoch!==epoch||snapshot.token!==token||!snapshot.binding)return null;
  return <TowServiceHandoffPanel enabled={true} accountId={scope.accountId} role={scope.role} {...snapshot.binding}/>;
}
