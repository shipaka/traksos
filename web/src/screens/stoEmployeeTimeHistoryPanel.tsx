import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {stoReadFailure} from './stoEmployeeTimePresentation20261209.ts';
import {formatStoClosedTime,isStoTimeViewFresh,stoTimeQuery,STO_TIME_VIEW_MAX_AGE_MS,type StoTimeScope} from './stoEmployeeTimeView.ts';
import {currentStoTimeHistory,decodeStoTimeHistory,formatStoHistoryUtc,type StoTimeHistorySnapshot,type StoTimeHistoryEntry} from './stoEmployeeTimeHistoryView.ts';
import type {StoTimeSnapshot} from './stoEmployeeTimeCommand.ts';

export type StoTimeHistoryContext=StoTimeScope&{actorId:string;sessionEpoch:string;authorityEpoch:string};
export type StoTimeHistoryCapability={
  ownerId:string;
  // Actual live independent audit permission, not inferred from correction access.
  isCurrent:(context:StoTimeHistoryContext)=>boolean;
};
type Props={context:StoTimeHistoryContext;capability:StoTimeHistoryCapability;
  snapshot:StoTimeSnapshot|null;isReadCurrent:()=>boolean};
function allowed(p:Props){
  try{return p.context.actorId===p.capability.ownerId&&p.context.actorId!==p.context.employeeId&&
    !!getToken()&&navigator.onLine&&document.visibilityState==='visible'&&
    p.isReadCurrent()===true&&p.capability.isCurrent(p.context)===true;}
  catch{return false;}
}
const same=(a:StoTimeHistoryContext,b:StoTimeHistoryContext)=>
  a.stationId===b.stationId&&a.employeeId===b.employeeId&&a.bookingId===b.bookingId&&
  a.actorId===b.actorId&&a.sessionEpoch===b.sessionEpoch&&a.authorityEpoch===b.authorityEpoch;
function Intervals({items}:{items:StoTimeHistoryEntry['before']}){
  return items.length===0?<span className="note">Нет интервалов</span>:
    <div className="stack">{items.map((i,n)=><span className="note" key={n}>
      {formatStoHistoryUtc(i.startMs)} — {formatStoHistoryUtc(i.endMs)}
    </span>)}</div>;
}
export function StoEmployeeTimeHistoryPanel(p:Props){
  const [history,setHistory]=useState<StoTimeHistorySnapshot|null>(null);
  const [status,setStatus]=useState<'idle'|'loading'|'unavailable'|'denied'>('idle');
  const latest=useRef(p),generation=useRef(0),mounted=useRef(false),loading=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  function clear(){
    generation.current++;loading.current=false;
    if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}
    if(mounted.current){setHistory(null);setStatus('idle');}
  }
  useLayoutEffect(()=>{
    const before=latest.current;
    latest.current=p;
    if(!same(before.context,p.context)||before.snapshot?.receivedAt!==p.snapshot?.receivedAt||
      before.snapshot?.value.revision!==p.snapshot?.value.revision||!allowed(p))clear();
  },[p]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const events=['blur','pagehide','offline','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(e=>window.addEventListener(e,clear));
    document.addEventListener('visibilitychange',clear);
    return ()=>{mounted.current=false;clear();events.forEach(e=>window.removeEventListener(e,clear));
      document.removeEventListener('visibilitychange',clear);};
  },[]);
  async function load(){
    if(!allowed(p)||loading.current||!p.snapshot||
      !isStoTimeViewFresh(p.snapshot.receivedAt,performance.now()))return;
    clear();loading.current=true;
    const request=++generation.current,bearer=getToken(),summary=p.snapshot;
    setStatus('loading');
    const current=()=>mounted.current&&generation.current===request&&bearer!==null&&getToken()===bearer&&
      same(p.context,latest.current.context)&&allowed(latest.current)&&
      latest.current.snapshot?.receivedAt===summary.receivedAt&&
      latest.current.snapshot?.value.revision===summary.value.revision&&
      isStoTimeViewFresh(summary.receivedAt,performance.now());
    try{
      const data=await get<unknown>('/api/sto-employee-time/correction-history?'+stoTimeQuery(p.context));
      if(!current())return;
      const value=decodeStoTimeHistory(data,p.context,summary.value),receivedAt=performance.now();
      if(!current())return;
      setHistory({value,receivedAt});setStatus('idle');
      timer.current=setTimeout(clear,Math.max(0,Math.min(STO_TIME_VIEW_MAX_AGE_MS,
        summary.receivedAt+STO_TIME_VIEW_MAX_AGE_MS-receivedAt)));
    }catch(error){if(current())setStatus(stoReadFailure(error)==='denied'?'denied':'unavailable');}
    finally{if(generation.current===request){loading.current=false;if(!current())clear();}}
  }
  if(!allowed(p)||!p.snapshot||!isStoTimeViewFresh(p.snapshot.receivedAt,performance.now()))return null;
  const value=currentStoTimeHistory(history,p.snapshot,p.context,performance.now());
  return <section className="stack" aria-label="Журнал корректировок рабочего времени">
    <b>Журнал корректировок</b>
    <button className="btn ghost small" type="button" disabled={status==='loading'} onClick={load}>
      {status==='loading'?'Загрузка…':value?'Обновить журнал':status==='unavailable'?'Повторить загрузку журнала':'Показать журнал'}
    </button>
    {status==='unavailable'&&<span role="alert" className="note">Не удалось прочитать журнал. Повторите загрузку при актуальном снимке.</span>}
    {status==='denied'&&<span role="alert" className="note">Доступ к журналу не подтверждён. Данные скрыты.</span>}
    {value&&<>
      <span className="note">Все даты и время в UTC. Записей: {value.corrections}</span>
      {value.entries.length===0?<span>Корректировок нет.</span>:value.entries.map((entry,i)=>
        <details key={entry.revision}>
          <summary>Исправление {i+1} · {formatStoHistoryUtc(entry.recordedAtMs)}</summary>
          <div className="stack">
            <span className="note">Идентификатор автора: {entry.actorId}</span>
            <span>Причина: {entry.reason}</span>
            <b>До: {formatStoClosedTime(entry.beforeMs)}</b><Intervals items={entry.before}/>
            <b>После: {formatStoClosedTime(entry.afterMs)}</b><Intervals items={entry.after}/>
          </div>
        </details>)}
      <button className="btn ghost small" type="button" onClick={clear}>Скрыть журнал</button>
    </>}
  </section>;
}
