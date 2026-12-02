import {useLayoutEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {incidentBatchGrant,type BatchGrant} from './adminOwnerIncidentBatchView.ts';
import {IncidentBatchRoot} from './adminOwnerIncidentBatchRoot.ts';
import {createIncidentBatchBrowserDependencies} from './adminOwnerIncidentBatchTransport.ts';
import {AdminOwnerIncidentBatchPanel} from './adminOwnerIncidentBatchPanel.tsx';

// Parent-owned instance; parent grant checker must include a fresh server
// capability, current identity, irreversible lifecycle and online state.
export function createOwnerIncidentBatchRoot(isCurrent:(g:BatchGrant)=>boolean){
  return new IncidentBatchRoot({isCurrent,create:createIncidentBatchBrowserDependencies});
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
      root.invalidate();++attempt.current;setOpening(false);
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
