import {useLayoutEffect,useRef,useState} from 'react';
import {getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {MasterNextWorkHintView,type MasterHintGrant,type MasterHintViewPolicy,type MasterHintViewState} from './masterNextWorkHintView.ts';
import {masterHintPanelAllowed,openMasterHintIncoming} from './masterNextWorkHintPanelGate.ts';
import type {MasterNextWorkWorkspaceGate} from './masterNextWorkWorkspaceGate.ts';

interface Props{
  workspace:MasterNextWorkWorkspaceGate;
  grant:MasterHintGrant|null;
  policy:MasterHintViewPolicy;
  /** True only when the parent proves production and explicit rollout. */
  production:boolean;
  /** Live authoritative parent capability, not merely the last rendered grant. */
  isCurrent:(grant:MasterHintGrant)=>boolean;
  online:boolean;
  openIncoming:()=>void;
}
const path='/api/performer/next-work-hint';
const foreground=()=>document.visibilityState==='visible';
function outsideSandbox():boolean{
  try{return sessionStorage.getItem('traksos.sandboxMode')!=='1';}catch{return false;}
}
export function MasterNextWorkHintPanel(props:Props){
  const {me,mode}=useMe(),token=getToken();
  const g=props.grant;
  const ctx={enabled:props.policy.enabled,actorId:me?.id??null,
    masterRole:me?.roles.includes('master')===true,performerMode:mode==='performer',
    foreground:foreground(),online:props.online&&navigator.onLine,production:props.production&&outsideSandbox(),
    sessionMatches:!!token};
  if(!token||!masterHintPanelAllowed(ctx,g,props.isCurrent)||!props.workspace.hintAllowed(g))return null;
  return <HintCard key={JSON.stringify([g.masterId,g.completedOrderId,g.generation,g.sessionMarker,
    props.policy.clockSkewBoundMs,props.policy.maxVisibleMs])} {...props} grant={g} token={token}
    actorId={ctx.actorId!} masterRole={ctx.masterRole} performerMode={ctx.performerMode}/>;
}
function HintCard(props:Props&{grant:MasterHintGrant;token:string;actorId:string;masterRole:boolean;performerMode:boolean}){
  const [view,setView]=useState<MasterHintViewState>('hidden'),[invalid,setInvalid]=useState(false);
  const host=useRef<HTMLDivElement>(null),alive=useRef(false),blocked=useRef(false);
  const latest=useRef(props),connection=useRef(props.online),flight=useRef(false);
  const initialToken=useRef(props.token);
  const controller=useRef<MasterNextWorkHintView|null>(null);
  const allowed=()=>{
    const p=latest.current;
    return alive.current&&!blocked.current&&masterHintPanelAllowed({
      enabled:p.policy.enabled,actorId:p.actorId,masterRole:p.masterRole,performerMode:p.performerMode,
      foreground:foreground(),online:p.online&&connection.current&&navigator.onLine,
      production:p.production&&outsideSandbox(),sessionMatches:getToken()===initialToken.current&&p.token===initialToken.current
    },p.grant,p.isCurrent)&&p.workspace.hintAllowed(p.grant);
  };
  if(!controller.current)controller.current=new MasterNextWorkHintView({
    grant:()=>allowed()?latest.current.grant:null,foreground,
    online:()=>connection.current&&navigator.onLine,wallNow:Date.now,monotonicNow:()=>performance.now(),
    read:body=>latest.current.workspace.runHint(latest.current.grant,allowed,()=>post<unknown>(path,body))
  },{...props.policy});
  const svc=controller.current;
  function invalidate(){
    blocked.current=true;svc.invalidate();
    if(host.current)host.current.hidden=true;
    if(alive.current){setInvalid(true);setView('hidden');}
  }
  useLayoutEffect(()=>{
    latest.current=props;
    if(!props.online)connection.current=false;
    if(alive.current&&!allowed())invalidate();
  });
  useLayoutEffect(()=>{
    alive.current=true;
    // StrictMode effect replay is conservative: parent may remount a new generation.
    if(!allowed())invalidate();
    function invalidateWorkspace(){latest.current.workspace.invalidate();invalidate();}
    function visibility(){if(!foreground())invalidateWorkspace();}
    function network(event:Event){
      if((event as CustomEvent<{online?:boolean}>).detail?.online===false){
        connection.current=false;invalidateWorkspace();
      }
    }
    const names=['pagehide','offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    names.forEach(name=>window.addEventListener(name,invalidateWorkspace));
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('traksos-connection',network);
    // Local presentation check only. No HTTP polling.
    const timer=setInterval(()=>{
      if(blocked.current)return;
      if(!allowed()){invalidate();return;}
      setView(svc.state());
    },100);
    return ()=>{
      alive.current=false;svc.invalidate();clearInterval(timer);
      names.forEach(name=>window.removeEventListener(name,invalidateWorkspace));
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('traksos-connection',network);
    };
  },[svc]);
  async function load(){
    if(!allowed()||flight.current)return;
    flight.current=true;
    const pending=svc.load();setView(svc.state());
    try{await pending;if(allowed())setView(svc.state());}
    finally{flight.current=false;if(alive.current&&!allowed())invalidate();}
  }
  function open(){
    openMasterHintIncoming(allowed,()=>svc.state(),()=>{svc.invalidate();setView('hidden');},
      ()=>latest.current.openIncoming());
  }
  if(invalid||getToken()!==initialToken.current)return null;
  return <div ref={host} className="card stack" aria-label="Подсказка по входящим заявкам">
    {view==='existing_invite'?<div className="stack">
      <b role="status">Проверьте входящие заявки</b>
      <button className="btn ghost" type="button" onClick={open}>Входящие</button>
    </div>:<button className="btn ghost small" type="button" disabled={view==='loading'||flight.current}
      onClick={()=>void load()}>{view==='loading'?'Проверяем…':'Проверить новые заявки'}</button>}
  </div>;
}
