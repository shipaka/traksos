import {useLayoutEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeIncidentHint,incidentGrant,incidentRef,incidentHintFresh,incidentHintLifetimeMs,incidentStepLabels,type IncidentGrant,type IncidentHint} from './adminOwnerIncidentHintView.ts';

type Props={selected:unknown;grant:unknown;isCurrent:(grant:IncidentGrant)=>boolean};
const path='/api/admin/owner-attention/incident-hint';
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
function allowed(check:Props['isCurrent'],grant:IncidentGrant){
  try{return check(grant)===true;}catch{return false;}
}
// Parent must issue a new generation after authorization, selection or
// foreground changes. A row in the summary is not itself a capability.
export function AdminOwnerIncidentHintPanel({selected,grant:raw,isCurrent}:Props){
  const {me,mode}=useMe(),token=getToken(),ref=incidentRef(selected);
  if(!ref||!token||!me?.roles.includes('admin')||mode!=='admin')return null;
  const grant=incidentGrant(raw,me.id,ref);
  if(!grant||!allowed(isCurrent,grant))return null;
  return <IncidentHintCard key={JSON.stringify([grant.actorId,grant.generation,ref.id,ref.updatedAt])}
    token={token} grant={grant} isCurrent={isCurrent}/>;
}
function IncidentHintCard({token,grant,isCurrent}:{token:string;grant:IncidentGrant;isCurrent:Props['isCurrent']}){
  const [invalid,setInvalid]=useState(false),[busy,setBusy]=useState(false);
  const [result,setResult]=useState<{hint:IncidentHint;start:number}|null>(null);
  const host=useRef<HTMLDivElement>(null),alive=useRef(false),blocked=useRef(false);
  const flight=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const latest=useRef({grant,isCurrent,token});
  useLayoutEffect(()=>{
    latest.current={grant,isCurrent,token};
    if(!allowed(isCurrent,grant)||getToken()!==token){
      blocked.current=true;
      if(host.current)host.current.hidden=true;
      flight.current?.abort();setInvalid(true);setResult(null);
    }
  },[grant,isCurrent,token]);
  const current=()=>alive.current&&!blocked.current&&getToken()===token&&
    document.visibilityState==='visible'&&allowed(latest.current.isCurrent,latest.current.grant);
  useLayoutEffect(()=>{
    alive.current=true;
    function invalidate(){
      blocked.current=true;
      if(host.current)host.current.hidden=true;
      flight.current?.abort();
      if(timer.current!==null)clearTimeout(timer.current);
      setInvalid(true);setResult(null);setBusy(false);
    }
    function visibility(){if(document.visibilityState!=='visible')invalidate();}
    if(document.visibilityState!=='visible')invalidate();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',invalidate);
    window.addEventListener('traksos-auth-session-change',invalidate);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      alive.current=false;
      flight.current?.abort();flight.current=null;
      if(timer.current!==null)clearTimeout(timer.current);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',invalidate);
      window.removeEventListener('traksos-auth-session-change',invalidate);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[token]);
  async function load(){
    if(!current()||flight.current)return;
    const controller=new AbortController(),start=performance.now();
    flight.current=controller;setBusy(true);setResult(null);
    if(timer.current!==null)clearTimeout(timer.current);
    const accept=(hint:IncidentHint)=>{
      const now=performance.now();
      if(!current()||controller.signal.aborted||flight.current!==controller||!incidentHintFresh(start,now))return;
      setResult({hint,start});
      timer.current=setTimeout(()=>{if(alive.current)setResult(null);},incidentHintLifetimeMs-(now-start));
    };
    try{
      const payload=await api<unknown>('POST',path,grant.ref,{signal:controller.signal});
      accept(decodeIncidentHint(payload,grant.ref));
    }catch{accept({status:'unavailable'});}
    finally{
      if(flight.current===controller){
        flight.current=null;
        if(current())setBusy(false);
      }
    }
  }
  if(invalid||getToken()!==token||!allowed(isCurrent,grant))return null;
  const hint=result&&incidentHintFresh(result.start,performance.now())?result.hint:null;
  return <div ref={host} className="stack" aria-label="Подсказка по инциденту">
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>
      {busy?'Загрузка…':'Получить подсказку'}
    </button>
    {hint?.status==='unavailable'&&<p role="status" className="note">Подсказка недоступна.</p>}
    {hint?.status==='stale'&&<p role="status" className="note">Инцидент изменился. Обновите рабочую очередь.</p>}
    {hint?.status==='current'&&<div className="stack" role="status">
      <b>{incidentStepLabels[hint.nextStep]}</b>
      <span className="note">Завершённых попыток: {hint.retriesCompleted}</span>
      {hint.scheduledNotBefore!==null&&<span className="note">Назначено не ранее: {date(hint.scheduledNotBefore)}</span>}
      <span className="note">Справочная информация. Не подтверждает выполнение и не разрешает повтор операции.</span>
    </div>}
  </div>;
}
