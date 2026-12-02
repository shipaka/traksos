import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {MasterNextWorkRoot} from './masterNextWorkRoot.ts';
import {MasterNextWorkCompletionSource} from './masterNextWorkCompletionSource.ts';
import {MasterNextWorkDiscovery,sameSelection,validSelection,type SelectedCompletion} from './masterNextWorkDiscovery.ts';
import {MasterNextWorkConsentPanel} from './masterNextWorkConsentPanel.tsx';
import type {ConsentGrant} from './masterNextWorkConsentView.ts';
import type {MasterHintGrant} from './masterNextWorkHintView.ts';
import {cabinetAllowed,completionAllowed,sameCompletion,hintMatches,consumeCabinetHint,type CurrentCompletion} from './masterNextWorkCabinetGate.ts';

const foreground=()=>document.visibilityState==='visible';
function outsideSandbox(){try{return sessionStorage.getItem('traksos.sandboxMode')!=='1';}catch{return false;}}
/** Construct once in the canonical authenticated root, not on each route.
 * The parent live predicate must bind the opaque marker to the exact
 * current token, account, role and generation; never use token as marker. */
export function createBrowserNextWorkRoot(live:(actorId:string,sessionMarker:string)=>boolean,
  policy:{enabled:boolean;maxAgeMs:number;clockSkewBoundMs:number}){
  return new MasterNextWorkRoot({
    live:(id,marker)=>!!getToken()&&foreground()&&navigator.onLine&&outsideSandbox()&&live(id,marker)===true,
    readConsent:()=>get<unknown>('/api/performer/next-work-consent'),
    readHint:b=>post<unknown>('/api/performer/next-work-hint',b),
    wall:Date.now,mono:()=>performance.now()
  },policy);
}
/** Keep the controller with the same retained authenticated root. The caller
 * supplies the canonical live selection, with a new generation for every
 * selection/authority transition. GET is the existing no-store transport. */
export function createBrowserNextWorkDiscovery(root:MasterNextWorkRoot,
  isSelected:(g:ConsentGrant,id:string)=>boolean,maxAgeMs:number){
  return new MasterNextWorkDiscovery(root,new MasterNextWorkCompletionSource({
    live:(g,id)=>!!getToken()&&foreground()&&navigator.onLine&&outsideSandbox()&&
      root.isConsentCurrent(g)&&isSelected(g,id)===true,
    readOrder:id=>get<unknown>('/api/orders/'+encodeURIComponent(id)),
    wall:Date.now,mono:()=>performance.now()
  },maxAgeMs));
}
interface FreshDiscovery{
  controller:MasterNextWorkDiscovery;
  selection:SelectedCompletion|null;
  isSelected:(s:SelectedCompletion)=>boolean;
}
interface Props{
  root:MasterNextWorkRoot;grant:ConsentGrant|null;
  managementEnabled:boolean;hintsEnabled:boolean;production:boolean;online:boolean;
  terms:{version:string;text:string}|null;consentMaxAgeMs:number;
  completion:CurrentCompletion|null;
  /** Optional T20 path replaces, rather than supplements, T18 discovery. */
  freshDiscovery?:FreshDiscovery;
  /** Parent must prove the selected own completion from live canonical data. */
  isCompletionCurrent:(c:CurrentCompletion)=>boolean;
  /** Existing incoming view, never an accept or dispatch callback. */
  openIncoming:()=>void;
}
export function MasterNextWorkCabinetHost(p:Props){
  const {me,mode}=useMe(),token=getToken(),g=p.grant;
  const c={managementEnabled:p.managementEnabled,production:p.production&&outsideSandbox(),
    online:p.online&&navigator.onLine,foreground:foreground(),performerMode:mode==='performer',
    masterRole:me?.roles.includes('master')===true,actorId:me?.id??null,sessionMatches:!!token};
  if(!token||!cabinetAllowed(c,g,x=>p.root.isConsentCurrent(x)))return null;
  return <Cabinet key={JSON.stringify([g.actorId,g.sessionMarker,g.generation])} {...p} grant={g} token={token}
    actorId={c.actorId} masterRole={c.masterRole} performerMode={c.performerMode}/>;
}
function Cabinet(p:Props&{grant:ConsentGrant;token:string;actorId:string|null;masterRole:boolean;performerMode:boolean}){
  const latest=useRef(p),alive=useRef(false),initialToken=useRef(p.token),initialRoot=useRef(p.root),flight=useRef(false);
  const host=useRef<HTMLDivElement>(null);
  const [hint,setHint]=useState<MasterHintGrant|null>(null),[busy,setBusy]=useState(false),[checked,setChecked]=useState(false);
  function allowed(){
    const x=latest.current;
    return alive.current&&x.root===initialRoot.current&&cabinetAllowed({
      managementEnabled:x.managementEnabled,production:x.production&&outsideSandbox(),
      online:x.online&&navigator.onLine,foreground:foreground(),performerMode:x.performerMode,
      masterRole:x.masterRole,actorId:x.actorId,sessionMatches:getToken()===initialToken.current&&x.token===initialToken.current
    },x.grant,g=>x.root.isConsentCurrent(g));
  }
  function completionLive(c:CurrentCompletion){
    const x=latest.current;
    return allowed()&&x.hintsEnabled===true&&sameCompletion(c,x.completion)&&
      completionAllowed(x.grant,c,x.isCompletionCurrent);
  }
  function freshLive(controller:MasterNextWorkDiscovery,s:SelectedCompletion){
    const x=latest.current,f=x.freshDiscovery;
    if(!allowed()||x.hintsEnabled!==true||!f||f.controller!==controller||
      controller.root!==x.root||!sameSelection(s,f.selection))return false;
    try{return f.isSelected(s)===true;}catch{return false;}
  }
  function revoke(){
    const f=latest.current.freshDiscovery;
    if(f?.controller.root===initialRoot.current)f.controller.invalidate();
    else initialRoot.current.workspace.revokeHint();
    if(alive.current){setHint(null);setChecked(false);}
  }
  function hintLive(h:MasterHintGrant){
    const x=latest.current,c=x.completion;
    const f=x.freshDiscovery;
    if(f)return validSelection(f.selection)&&freshLive(f.controller,f.selection)&&
      h.completedOrderId===f.selection.orderId&&f.controller.isCurrent(h);
    return !!c&&completionLive(c)&&hintMatches(h,x.grant,c)&&x.root.isHintCurrent(h);
  }
  useLayoutEffect(()=>{
    const before=latest.current.completion,old=latest.current.freshDiscovery,next=p.freshDiscovery;
    const freshChanged=!!old!==!!next||!!old&&!!next&&
      (old.controller!==next.controller||
        !(old.selection===null&&next.selection===null)&&!sameSelection(old.selection,next.selection));
    latest.current=p;
    if(freshChanged&&old?.controller.root===initialRoot.current)old.controller.invalidate();
    if(freshChanged||(!next&&before&&!sameCompletion(before,p.completion))||!p.hintsEnabled)revoke();
    if(!allowed()&&host.current)host.current.hidden=true;
    else if(host.current)host.current.hidden=false;
  });
  useLayoutEffect(()=>{
    alive.current=true;
    if(host.current)host.current.hidden=!allowed();
    function lost(){initialRoot.current.invalidate();revoke();if(host.current)host.current.hidden=true;}
    function visibility(){if(!foreground())lost();}
    function network(e:Event){if((e as CustomEvent<{online?:boolean}>).detail?.online===false)lost();}
    const names=['pagehide','offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    names.forEach(n=>window.addEventListener(n,lost));document.addEventListener('visibilitychange',visibility);
    window.addEventListener('traksos-connection',network);
    // Local lease check only, no automatic network requests.
    const timer=setInterval(()=>{
      if(!allowed()){if(host.current)host.current.hidden=true;revoke();return;}
      setHint(h=>h&&hintLive(h)?h:null);
    },100);
    return ()=>{
      alive.current=false;
      const f=latest.current.freshDiscovery;
      if(f?.controller.root===initialRoot.current)f.controller.invalidate();
      else initialRoot.current.workspace.revokeHint();
      clearInterval(timer);
      names.forEach(n=>window.removeEventListener(n,lost));document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('traksos-connection',network);
    };
  },[]);
  async function discover(){
    const x=latest.current,c=x.completion,f=x.freshDiscovery;
    if(flight.current)return;
    if(f){
      if(!validSelection(f.selection)||!freshLive(f.controller,f.selection))return;
      const selected=Object.freeze({...f.selection}),controller=f.controller;
      const live=()=>freshLive(controller,selected);
      flight.current=true;setBusy(true);setChecked(false);setHint(null);
      try{
        const h=await controller.discover(x.grant,selected,live);
        if(alive.current&&live()){setHint(h&&hintLive(h)?h:null);setChecked(true);}
      }finally{flight.current=false;if(alive.current)setBusy(false);}
      return;
    }
    if(!c||!completionLive(c))return;
    const captured=Object.freeze({...c});
    flight.current=true;setBusy(true);setChecked(false);setHint(null);
    try{
      const h=await x.root.discover(captured.completedOrderId,()=>completionLive(captured));
      if(alive.current&&completionLive(captured)){
        setHint(h&&hintLive(h)?h:null);setChecked(true);
      }
    }finally{flight.current=false;if(alive.current)setBusy(false);}
  }
  function open(h:MasterHintGrant){
    consumeCabinetHint(()=>hintLive(h),revoke,()=>latest.current.openIncoming());
  }
  const fresh=p.freshDiscovery;
  let eligible=false;
  if(p.hintsEnabled){
    if(fresh){
      try{eligible=fresh.controller.root===p.root&&validSelection(fresh.selection)&&fresh.isSelected(fresh.selection)===true;}
      catch{/* deny */}
    }else eligible=completionAllowed(p.grant,p.completion,p.isCompletionCurrent);
  }
  return <div ref={host} className="stack">
    <MasterNextWorkConsentPanel workspace={p.root.workspace} managementEnabled={p.managementEnabled}
      production={p.production} online={p.online} grant={p.grant} isCurrent={g=>p.root.isConsentCurrent(g)}
      terms={p.terms} maxAgeMs={p.consentMaxAgeMs} invalidateHint={revoke}/>
    {eligible&&<div className="card stack" aria-label="Подсказка по входящим заявкам">
      {hint?<><b role="status">Проверьте входящие заявки</b>
        <button type="button" className="btn ghost" onClick={()=>open(hint)}>Входящие</button></>:
        <button type="button" className="btn ghost" disabled={busy}
          onClick={()=>void discover()}>{busy?'Проверяем…':'Проверить новые заявки'}</button>}
      {checked&&!hint&&<p className="note" role="status">Подсказка не подтверждена. Обычные входящие доступны отдельно.</p>}
    </div>}
  </div>;
}
