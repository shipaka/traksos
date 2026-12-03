import {useLayoutEffect,useRef} from 'react';
import {api,getToken} from '../api.ts';
import {FleetDefectDeadlinePanel} from './fleetDefectDeadlinePanel.tsx';
import {createDefectDeadlineLoader} from './fleetDefectDeadlineTransport.ts';
import {validDeadlineRequest,type DefectDeadlineRequest} from './fleetDefectDeadlineView.ts';
type Props={
  enabled?:boolean;sessionKey:string;request:DefectDeadlineRequest;
  isCurrent:()=>boolean;autoLoad?:boolean;beginRead?:()=>()=>void;
  openDefect?:(scope:{organizationId:string;vehicleId:string;defectId:string})=>void;
};
const keyOf=(p:Props)=>JSON.stringify([p.sessionKey,p.request.organizationId,p.request.audience,p.request.from,p.request.to]);
// Explicit opt-in only after the actual backend capability and live session
// authority are confirmed by the owning cabinet. No new menu entry.
export function FleetDefectDeadlineConnected(p:Props){
  if(p.enabled!==true||!p.sessionKey||!p.isCurrent()||!getToken()||!validDeadlineRequest(p.request))return null;
  return <ConnectedSession key={keyOf(p)} {...p}/>;
}
function ConnectedSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const initial=useRef(keyOf(p)),token=useRef(getToken());
  const loader=useRef<ReturnType<typeof createDefectDeadlineLoader>|null>(null);
  const revoked=useRef(false);
  const current=()=>!revoked.current&&!!token.current&&getToken()===token.current&&
    latest.current.enabled===true&&keyOf(latest.current)===initial.current&&latest.current.isCurrent();
  useLayoutEffect(()=>{
    // A StrictMode cleanup retires the previous instance; setup creates a
    // fresh loader only while the same still-authorized session is present.
    if(!current())return;
    const instance=createDefectDeadlineLoader(p.request,{getToken,isCurrent:current,get:path=>api<unknown>('GET',path)});
    loader.current=instance;
    const revoke=()=>{revoked.current=true;instance.retire();loader.current=null;};
    window.addEventListener('traksos-auth-external-change',revoke);
    window.addEventListener('traksos-auth-expired',revoke);
    return()=>{
      instance.retire();if(loader.current===instance)loader.current=null;
      window.removeEventListener('traksos-auth-external-change',revoke);
      window.removeEventListener('traksos-auth-expired',revoke);
    };
  },[]);
  return <FleetDefectDeadlinePanel enabled={p.enabled===true} sessionKey={p.sessionKey}
    request={p.request} isCurrent={current} openDefect={p.openDefect} autoLoad={p.autoLoad}
    load={async req=>{
      if(!current()||!loader.current)throw Error('defect_deadline_scope_changed');
      const finish=latest.current.beginRead?.();
      try{return await loader.current.load(req);}finally{finish?.();}
    }}/>;
}
