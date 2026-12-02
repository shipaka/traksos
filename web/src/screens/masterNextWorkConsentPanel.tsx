import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {MasterNextWorkConsentView,validConsentGrant,canChangeConsent,type ConsentGrant,type ConsentConfirmation,type ConsentViewState} from './masterNextWorkConsentView.ts';
import type {MasterNextWorkWorkspaceGate} from './masterNextWorkWorkspaceGate.ts';

interface Props{
  workspace:MasterNextWorkWorkspaceGate;
  managementEnabled:boolean;production:boolean;online:boolean;
  grant:ConsentGrant|null;isCurrent:(grant:ConsentGrant)=>boolean;
  /** Approved text must exactly match the version supplied by T14. */
  terms:{version:string;text:string}|null;
  maxAgeMs:number;
  invalidateHint:()=>void;
}
const path='/api/performer/next-work-consent';
const foreground=()=>document.visibilityState==='visible';
function outsideSandbox(){try{return sessionStorage.getItem('traksos.sandboxMode')!=='1';}catch{return false;}}
function current(p:Props,g:ConsentGrant){
  try{return p.managementEnabled===true&&p.production===true&&p.online===true&&navigator.onLine&&
    foreground()&&outsideSandbox()&&p.isCurrent(g)===true;}catch{return false;}
}
export function MasterNextWorkConsentPanel(p:Props){
  const {me,mode}=useMe(),token=getToken(),g=p.grant;
  if(!token||!validConsentGrant(g)||me?.id!==g.actorId||!me.roles.includes('master')||
    mode!=='performer'||!current(p,g)||!p.workspace.consentAllowed(g))return null;
  return <ConsentCard key={JSON.stringify([g.actorId,g.sessionMarker,g.generation,p.maxAgeMs])}
    {...p} grant={g} token={token}/>;
}
function ConsentCard(p:Props&{grant:ConsentGrant;token:string}){
  const [view,setView]=useState<ConsentViewState>({kind:'idle'}),[confirm,setConfirm]=useState<ConsentConfirmation|null>(null);
  const [invalid,setInvalid]=useState(false);
  const host=useRef<HTMLDivElement>(null),alive=useRef(false),blocked=useRef(false),latest=useRef(p);
  const initialToken=useRef(p.token),flight=useRef(false);
  const allowed=()=>alive.current&&!blocked.current&&getToken()===initialToken.current&&
    latest.current.token===initialToken.current&&current(latest.current,latest.current.grant)&&
    latest.current.workspace.consentAllowed(latest.current.grant);
  const controller=useRef<MasterNextWorkConsentView|null>(null);
  if(!controller.current)controller.current=new MasterNextWorkConsentView({
    grant:()=>allowed()?latest.current.grant:null,now:()=>performance.now(),
    read:()=>{
      const start=performance.now(),limit=latest.current.maxAgeMs;
      const live=()=>{const now=performance.now();return allowed()&&Number.isFinite(start)&&
        Number.isFinite(now)&&now>=start&&now-start<limit&&latest.current.maxAgeMs===limit;};
      return latest.current.workspace.runConsentRead(latest.current.grant,live,()=>get<unknown>(path));
    },
    write:i=>latest.current.workspace.runConsentWrite(latest.current.grant,allowed,()=>post<unknown>(path,i)),
    invalidateHint:()=>{latest.current.workspace.revokeHint();latest.current.invalidateHint();}
  },p.maxAgeMs);
  const svc=controller.current;
  function invalidate(){
    if(blocked.current)return;
    blocked.current=true;svc.invalidate();
    if(host.current)host.current.hidden=true;
    if(alive.current){setInvalid(true);setConfirm(null);}
  }
  useLayoutEffect(()=>{latest.current=p;if(alive.current&&!allowed())invalidate();
    if(confirm&&!svc.confirmationCurrent(confirm,p.terms)){svc.cancel();setConfirm(null);}});
  useLayoutEffect(()=>{
    alive.current=true;
    if(!allowed())invalidate();
    function invalidateWorkspace(){latest.current.workspace.invalidate();invalidate();}
    function visibility(){if(!foreground())invalidateWorkspace();}
    function network(e:Event){if((e as CustomEvent<{online?:boolean}>).detail?.online===false)invalidateWorkspace();}
    const names=['pagehide','offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    names.forEach(n=>window.addEventListener(n,invalidateWorkspace));
    window.addEventListener('traksos-connection',network);
    document.addEventListener('visibilitychange',visibility);
    const timer=setInterval(()=>{
      if(blocked.current)return;
      if(!allowed()){invalidate();return;}
      const v=svc.state();setView(v);if(v.kind!=='current'){svc.cancel();setConfirm(null);}
    },250);
    return ()=>{
      alive.current=false;svc.invalidate();clearInterval(timer);
      names.forEach(n=>window.removeEventListener(n,invalidateWorkspace));
      window.removeEventListener('traksos-connection',network);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[svc]);
  async function load(){
    if(!allowed()||flight.current)return;
    flight.current=true;svc.cancel();setConfirm(null);
    try{const task=svc.load();setView(svc.state());await task;}
    finally{flight.current=false;if(allowed())setView(svc.state());}
  }
  function prepare(enabled:boolean){
    if(!allowed()||flight.current)return;
    if(latest.current.workspace.needsConsentReadback())return;
    setConfirm(svc.prepare(enabled,latest.current.terms));
  }
  async function save(){
    if(!allowed()||flight.current||!confirm)return;
    const c=confirm,terms=latest.current.terms;
    if(latest.current.workspace.needsConsentReadback()||!svc.confirmationCurrent(c,terms)){
      svc.cancel();setConfirm(null);return;
    }
    setConfirm(null);flight.current=true;
    try{const task=svc.changePrepared(c,terms);setView(svc.state());await task;}
    finally{flight.current=false;if(allowed())setView(svc.state());}
  }
  if(invalid||getToken()!==initialToken.current)return null;
  const readback=p.workspace.needsConsentReadback();
  const snapshot=view.kind==='current'&&!readback?view.snapshot:null;
  const busy=view.kind==='loading'||view.kind==='saving'||flight.current;
  return <div ref={host} className="card stack" aria-label="Рекомендации заявок">
    <b>Рекомендации заявок</b>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>
      {busy?'Проверяем…':'Проверить текущую настройку'}
    </button>
    {view.kind==='unknown'&&<p role="status" className="note">Состояние не подтверждено. Проверьте настройку заново.</p>}
    {view.kind==='saved'&&<p role="status" className="note">Изменение принято. Проверьте текущую настройку перед использованием рекомендаций.</p>}
    {readback&&view.kind==='idle'&&<p role="status" className="note">Проверьте настройку после предыдущего изменения.</p>}
    {view.kind==='conflict'&&<p role="status" className="note">Настройка изменилась. Проверьте её заново.</p>}
    {snapshot&&<div className="stack">
      <span role="status">{snapshot.effective?'Рекомендации включены':snapshot.enabled?
        'Согласие сохранено, рекомендации не действуют':'Рекомендации выключены'}</span>
      {!confirm&&canChangeConsent(snapshot,true)&&p.terms?.version===snapshot.termsVersion&&p.terms.text.trim()&&
        <button className="btn ghost" type="button" disabled={busy} onClick={()=>prepare(true)}>Включить</button>}
      {!confirm&&canChangeConsent(snapshot,false)&&<button className="btn ghost" type="button" disabled={busy}
        onClick={()=>prepare(false)}>Отозвать согласие</button>}
      {confirm&&<div className="stack">
        <p>{confirm.intent.enabled?confirm.text:'Отозвать согласие на рекомендации в кабинете?'}</p>
        <button className="btn" type="button" disabled={busy||!svc.confirmationCurrent(confirm,p.terms)}
          onClick={()=>void save()}>Подтвердить</button>
        <button className="btn ghost" type="button" onClick={()=>{svc.cancel();setConfirm(null);}}>Отмена</button>
      </div>}
    </div>}
  </div>;
}
