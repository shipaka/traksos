import {useLayoutEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {incidentBatchGrant,type BatchGrant} from './adminOwnerIncidentBatchView.ts';
import {IncidentBatchRoot} from './adminOwnerIncidentBatchRoot.ts';
import {createIncidentBatchBrowserDependencies,fetchIncidentBatchCapability} from './adminOwnerIncidentBatchTransport.ts';
import {IncidentBatchAccess,type BatchAccessScope} from './adminOwnerIncidentBatchAccess.ts';
import {AdminOwnerIncidentBatchPanel} from './adminOwnerIncidentBatchPanel.tsx';

// Parent-owned instance; parent grant checker must include a fresh server
// capability, current identity, irreversible lifecycle and online state.
export function createOwnerIncidentBatchAccess(isCurrent:(s:BatchAccessScope)=>boolean){
  return new IncidentBatchAccess({isCurrent,read:(s,current)=>fetchIncidentBatchCapability(s.actorId,current),
    newGeneration:()=>crypto.randomUUID(),create:createIncidentBatchBrowserDependencies});
}
type Props={root:IncidentBatchRoot;grant:unknown;enabled:boolean};
export function AdminOwnerIncidentBatchHost({root,grant:raw,enabled}:Props){
  const {me,mode}=useMe(),token=getToken();
  const grant=enabled&&token&&me&&mode==='admin'&&me.roles.length===1&&me.roles[0]==='admin'?
    incidentBatchGrant(raw,me.id):null;
  const [revision,setRevision]=useState(0),[opening,setOpening]=useState(false);
  const mounted=useRef(false),host=useRef<HTMLDivElement>(null),attempt=useRef(0);
  const latest=useRef({grant,token});
  useLayoutEffect(()=>{
    const previous=latest.current;
    latest.current={grant,token};
    const current=root.snapshot();
    const changed=previous.token!==token||previous.grant?.actorId!==grant?.actorId||
      previous.grant?.generation!==grant?.generation;
    if(changed||(current&&(!grant||current.grant.actorId!==grant.actorId||current.grant.generation!==grant.generation))){
      if(current)root.invalidate();++attempt.current;setOpening(false);
    }
  },[root,grant?.actorId,grant?.generation,token]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const invalidate=()=>{
      ++attempt.current;root.invalidate();
      if(host.current)host.current.hidden=true;
      setOpening(false);setRevision(n=>n+1);
    };
    const visibility=()=>{if(document.visibilityState!=='visible')invalidate();else setRevision(n=>n+1);};
    const connection=(e:Event)=>{if((e as CustomEvent).detail?.online===false)invalidate();};
    const unsub=root.subscribe(()=>{if(mounted.current)setRevision(n=>n+1);});
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',invalidate);window.addEventListener('offline',invalidate);
    window.addEventListener('traksos-connection',connection);
    window.addEventListener('traksos-auth-session-change',invalidate);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      mounted.current=false;++attempt.current;unsub();
      // Root is retained; parent owns invalidation even when this slot is absent.
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',invalidate);window.removeEventListener('offline',invalidate);
      window.removeEventListener('traksos-connection',connection);
      window.removeEventListener('traksos-auth-session-change',invalidate);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[root]);
  async function open(){
    if(!grant||opening||getToken()!==token||document.visibilityState!=='visible'||!navigator.onLine)return;
    const n=++attempt.current;setOpening(true);
    try{await root.open(grant,grant.actorId);}
    finally{if(mounted.current&&n===attempt.current)setOpening(false);}
  }
  void revision;
  if(!grant||!token||document.visibilityState!=='visible'||!navigator.onLine)return null;
  const active=root.snapshot();
  const matches=active&&active.grant.actorId===grant.actorId&&active.grant.generation===grant.generation;
  return <div ref={host} className="stack" key={grant.actorId+':'+grant.generation}>
    {matches?<AdminOwnerIncidentBatchPanel grant={active.grant} coordinator={active.coordinator} isCurrent={root.isCurrent}/>:
      <button type="button" className="btn ghost small" disabled={opening} onClick={()=>void open()}>
        {opening?'Проверка доступа…':'Открыть проверку инцидентов'}
      </button>}
  </div>;
}

// This slot is default-off. Parent retains access above navigation and must
// retire it on lifecycle transitions even when this component is absent.
export function AdminOwnerIncidentBatchAccessHost({access,scope,enabled}:{access:IncidentBatchAccess;scope:BatchAccessScope|null;enabled:boolean}){
  const {me,mode}=useMe(),token=getToken();
  const valid=enabled&&!!scope&&!!token&&!!me&&scope.actorId===me.id&&mode==='admin'&&
    me.roles.length===1&&me.roles[0]==='admin';
  const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false);
  const mounted=useRef(false),attempt=useRef(0),host=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    mounted.current=true;
    const invalidate=()=>{++attempt.current;access.invalidate();setBusy(false);if(host.current)host.current.hidden=true;};
    const visibility=()=>{if(document.visibilityState!=='visible')invalidate();else setRevision(n=>n+1);};
    const off=access.subscribe(()=>{if(mounted.current)setRevision(n=>n+1);});
    document.addEventListener('visibilitychange',visibility);
    for(const event of ['pagehide','offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])
      window.addEventListener(event,invalidate);
    return ()=>{mounted.current=false;++attempt.current;off();document.removeEventListener('visibilitychange',visibility);
      for(const event of ['pagehide','offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])
        window.removeEventListener(event,invalidate);};
  },[access]);
  useLayoutEffect(()=>{
    access.retain(valid?scope:null);++attempt.current;setBusy(false);
  },[access,valid,scope?.actorId,scope?.sessionGeneration,token]);
  async function discover(){
    if(!valid||!scope||busy||getToken()!==token||document.visibilityState!=='visible'||!navigator.onLine)return;
    const n=++attempt.current;setBusy(true);
    try{await access.discover(scope);}finally{if(mounted.current&&n===attempt.current)setBusy(false);}
  }
  useLayoutEffect(()=>{
    if(host.current)host.current.hidden=!valid||document.visibilityState!=='visible'||!navigator.onLine;
  },[revision,valid,token]);
  if(!valid||!scope||document.visibilityState!=='visible'||!navigator.onLine)return null;
  const grant=access.snapshot(scope);
  return <div ref={host} className="stack" key={scope.actorId+':'+scope.sessionGeneration}>
    {grant?<AdminOwnerIncidentBatchHost root={access.root} grant={grant} enabled={true}/>:
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void discover()}>
        {busy?'Проверка полномочий…':'Проверить доступ к обработке инцидентов'}
      </button>}
  </div>;
}
