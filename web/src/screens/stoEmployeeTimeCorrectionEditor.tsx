import React,{useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {get,getToken,post} from '../api.ts';
import {formatStoClosedTime,isStoTimeViewFresh,stoTimeQuery,STO_TIME_VIEW_MAX_AGE_MS} from './stoEmployeeTimeView.ts';
import {StoTimeCommandCoordinator,sameStoTimeContext,type StoTimeCommandContext,type StoTimeSnapshot} from './stoEmployeeTimeCommand.ts';
import {decodeStoCorrectionBasis,makeStoCorrectionCommand,stoCorrectionDraft,
  type StoCorrectionSnapshot,type StoCorrectionDraftRow} from './stoEmployeeTimeCorrection.ts';

export type StoTimeCorrectionCapability={
  ownerId:string;coordinator:StoTimeCommandCoordinator;
  // Actual live owner and detail/write permission, not inferred from read role.
  isCurrent:(context:StoTimeCommandContext)=>boolean;
};
type Props={
  context:StoTimeCommandContext;capability:StoTimeCorrectionCapability;
  snapshot:StoTimeSnapshot|null;isReadCurrent:()=>boolean;invalidateRead:()=>void;
};
function allowed(p:Props){
  try{return p.context.mode==='owner-correction'&&p.context.actorId===p.capability.ownerId&&
    p.context.actorId!==p.context.employeeId&&!!getToken()&&navigator.onLine&&
    document.visibilityState==='visible'&&p.isReadCurrent()===true&&p.capability.isCurrent(p.context)===true;}
  catch{return false;}
}
export function StoEmployeeTimeCorrectionEditor(p:Props){
  const coordinator=p.capability.coordinator;
  const pending=useSyncExternalStore(coordinator.subscribe,coordinator.snapshot,()=>null);
  const [basis,setBasis]=useState<StoCorrectionSnapshot|null>(null);
  const [draft,setDraft]=useState<StoCorrectionDraftRow[]>([]);
  const [reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false);
  const [status,setStatus]=useState<'idle'|'loading'|'unavailable'>('idle');
  const generation=useRef(0),mounted=useRef(false),loading=useRef(false);
  const latest=useRef(p);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  function clear(){
    generation.current++;loading.current=false;
    if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}
    if(mounted.current){setBasis(null);setDraft([]);setReason('');setConfirmed(false);setStatus('idle');}
  }
  useLayoutEffect(()=>{latest.current=p;if(!allowed(p))clear();},[p]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const events=['blur','pagehide','offline','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(e=>window.addEventListener(e,clear));
    document.addEventListener('visibilitychange',clear);
    return ()=>{mounted.current=false;clear();events.forEach(e=>window.removeEventListener(e,clear));
      document.removeEventListener('visibilitychange',clear);};
  },[]);
  useEffect(()=>{
    if(basis&&(!p.snapshot||p.snapshot.value.revision!==basis.value.revision))clear();
  },[basis,p.snapshot?.value.revision]);
  const current=(request:Props,bearer:string|null)=>mounted.current&&bearer!==null&&getToken()===bearer&&
    sameStoTimeContext(request.context,latest.current.context)&&allowed(latest.current)&&
    request.capability.coordinator===latest.current.capability.coordinator;
  async function load(){
    if(!allowed(p)||loading.current||coordinator.snapshot()||!p.snapshot||
      p.snapshot.value.state!=='finished'||!isStoTimeViewFresh(p.snapshot.receivedAt,performance.now()))return;
    clear();loading.current=true;const request=++generation.current,bearer=getToken();
    setStatus('loading');
    try{
      const data=await get<unknown>('/api/sto-employee-time/correction-evidence?'+stoTimeQuery(p.context));
      if(generation.current!==request||!current(p,bearer))return;
      const value=decodeStoCorrectionBasis(data,p.context);
      const summary=latest.current.snapshot;
      if(!summary||!isStoTimeViewFresh(summary.receivedAt,performance.now())||
         value.revision!==summary.value.revision||value.recordedClosedMs!==summary.value.recordedClosedMs||
         value.finishedAtMs!==summary.value.finishedAtMs||value.corrections!==summary.value.corrections)
        throw Error('refresh booking first');
      const receivedAt=performance.now();
      setBasis({value,receivedAt});setDraft(stoCorrectionDraft(value));setStatus('idle');
      timer.current=setTimeout(clear,Math.max(0,Math.min(STO_TIME_VIEW_MAX_AGE_MS,
        summary.receivedAt+STO_TIME_VIEW_MAX_AGE_MS-receivedAt)));
    }catch{if(generation.current===request&&current(p,bearer))setStatus('unavailable');}
    finally{if(generation.current===request){loading.current=false;if(!current(p,bearer))clear();}}
  }
  async function send(retry:boolean){
    if(!allowed(p))return;
    const bearer=getToken();let attempt;
    try{
      if(retry)attempt=coordinator.retry(p.context);
      else{
        if(!basis||!p.snapshot||p.snapshot.value.revision!==basis.value.revision||
          !isStoTimeViewFresh(p.snapshot.receivedAt,performance.now())||typeof crypto.randomUUID!=='function')return;
        attempt=coordinator.beginCorrection(p.context,basis,performance.now(),draft,reason,confirmed,crypto.randomUUID());
      }
    }catch{return;}
    clear();p.invalidateRead();
    try{
      if(!current(p,bearer)){coordinator.uncertain(attempt.attempt);return;}
      const ack=await post<unknown>('/api/sto-employee-time/events/command',attempt.command);
      if(!current(p,bearer)){coordinator.uncertain(attempt.attempt);return;}
      coordinator.settle(attempt.attempt,ack);
    }catch{coordinator.uncertain(attempt.attempt);}
  }
  if(!allowed(p))return null;
  if(pending&&!sameStoTimeContext(pending.context,p.context))
    return <span className="note">Сначала разрешите незавершённую операцию учёта времени.</span>;
  if(pending){
    if(pending.phase==='sending')return <span role="status">Ожидаем подтверждение исправления…</span>;
    if(pending.phase==='uncertain')return <div className="stack">
      <span role="alert" className="note">Результат не подтверждён. Повтор той же команды может выполнить её сейчас. Новое исправление заблокировано.</span>
      <button className="btn ghost small" type="button" onClick={()=>send(true)}>Повторить то же исправление</button>
    </div>;
    return <div className="stack"><span role="status">Исправление подтверждено сервером. Обновите состояние работ.</span>
      <button className="btn ghost small" type="button" disabled={!p.snapshot||!pending.ack||
        p.snapshot.value.revision<pending.ack.revision||!isStoTimeViewFresh(p.snapshot.receivedAt,performance.now())}
        onClick={()=>{if(allowed(p)&&p.snapshot)coordinator.reconcile(p.context,p.snapshot,performance.now());}}>
        Подтвердить обновлённое состояние
      </button></div>;
  }
  if(!p.snapshot||p.snapshot.value.state!=='finished'||!isStoTimeViewFresh(p.snapshot.receivedAt,performance.now()))return null;
  const usable=basis&&basis.value.revision===p.snapshot.value.revision&&isStoTimeViewFresh(basis.receivedAt,performance.now());
  let preview:number|null=null,valid=false;
  if(usable){
    try{
      const command=makeStoCorrectionCommand(p.context,basis,performance.now(),draft,reason,confirmed,
        '00000000-0000-4000-8000-000000000001');
      preview=command.intervals.reduce((n,i)=>n+i.endMs-i.startMs,0);valid=true;
    }catch{/* Invalid draft is not a command. */}
  }
  function change(rows:StoCorrectionDraftRow[]){setDraft(rows);setConfirmed(false);}
  return <section className="stack" aria-label="Исправление рабочего времени">
    <b>Корректировка завершённой работы</b>
    {!usable?<><button className="btn ghost small" type="button" disabled={status==='loading'||p.snapshot.value.revision>=10000}
      onClick={load}>{status==='loading'?'Загрузка…':'Загрузить интервалы'}</button>
      {status==='unavailable'&&<span role="alert" className="note">Интервалы недоступны. Обновите состояние заявки.</span>}</>:
      <>
        <span>Исходное время: {formatStoClosedTime(basis.value.recordedClosedMs)}</span>
        <span className="note">Все даты в UTC, формат YYYY-MM-DDTHH:mm:ss.SSSZ. Интервалы должны идти по порядку, без пересечений.</span>
        {draft.map((row,i)=><div className="stack" key={i}>
          <label>Начало {i+1}<input value={row.start} onChange={e=>change(draft.map((v,j)=>j===i?{...v,start:e.target.value}:v))}/></label>
          <label>Конец {i+1}<input value={row.end} onChange={e=>change(draft.map((v,j)=>j===i?{...v,end:e.target.value}:v))}/></label>
          <button className="btn ghost small" type="button" onClick={()=>change(draft.filter((_,j)=>j!==i))}>Удалить интервал</button>
        </div>)}
        <button className="btn ghost small" type="button" disabled={draft.length>=256}
          onClick={()=>change([...draft,{start:'',end:''}])}>Добавить интервал</button>
        <label>Причина исправления<textarea maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
        <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          Подтверждаю полную замену интервалов (пустой список обнуляет время), исходные записи остаются в истории.</label>
        {preview!==null?<span>Новое время: {formatStoClosedTime(preview)}</span>:
          <span className="note">Измените интервалы, укажите причину и подтвердите замену.</span>}
        <button className="btn" type="button" disabled={!valid} onClick={()=>send(false)}>Сохранить исправление</button>
        <button className="btn ghost small" type="button" onClick={clear}>Отменить редактирование</button>
      </>}
  </section>;
}
