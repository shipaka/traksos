import React,{useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {get,getToken,post} from '../api.ts';
import {inspectStoCorrectionDraft,stoReadFailure} from './stoEmployeeTimePresentation20261209.ts';
import {decodeStoTimeView,formatStoClosedTime,isStoTimeViewFresh,stoTimeQuery,STO_TIME_VIEW_MAX_AGE_MS} from './stoEmployeeTimeView.ts';
import {StoTimeCommandCoordinator,sameStoTimeContext,type StoTimeCommandContext,type StoTimeSnapshot} from './stoEmployeeTimeCommand.ts';
import {decodeStoCorrectionBasis,makeStoCorrectionCommand,stoCorrectionDraft,
  type StoCorrectionSnapshot,type StoCorrectionDraftRow} from './stoEmployeeTimeCorrection.ts';

import {dispatchStoDurableAttempt,reconcileStoDurable,type StoDurableCapability,type StoDurableRecoveryResult} from './stoEmployeeTimeDurableDispatch.ts';

export type StoTimeCorrectionCapability={
  ownerId:string;coordinator:StoTimeCommandCoordinator;durable:StoDurableCapability;
  // Actual live owner and detail/write permission, not inferred from read role.
  isCurrent:(context:StoTimeCommandContext)=>boolean;
};
type Props={
  context:StoTimeCommandContext;capability:StoTimeCorrectionCapability;
  snapshot:StoTimeSnapshot|null;isReadCurrent:()=>boolean;invalidateRead:()=>void;
};
function allowed(p:Props){
  try{return p.context.mode==='owner-correction'&&p.context.actorId===p.capability.ownerId&&
    p.context.actorId!==p.context.employeeId&&!!p.capability.durable&&!!getToken()&&navigator.onLine&&
    document.visibilityState==='visible'&&p.isReadCurrent()===true&&p.capability.isCurrent(p.context)===true;}
  catch{return false;}
}
export function StoEmployeeTimeCorrectionEditor(p:Props){
  const coordinator=p.capability.coordinator;
  const pending=useSyncExternalStore(coordinator.subscribe,coordinator.snapshot,()=>null);
  const [basis,setBasis]=useState<StoCorrectionSnapshot|null>(null);
  const [draft,setDraft]=useState<StoCorrectionDraftRow[]>([]);
  const [reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false);
  const [status,setStatus]=useState<'idle'|'loading'|'unavailable'|'denied'|'stale'>('idle');
  const recovering=useRef(false),[busy,setBusy]=useState(false),[recoveryResult,setRecoveryResult]=useState<StoDurableRecoveryResult|null>(null);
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
    request.capability.coordinator===latest.current.capability.coordinator&&
    request.capability.durable===latest.current.capability.durable;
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
        {setStatus('stale');return;}
      const receivedAt=performance.now();
      setBasis({value,receivedAt});setDraft(stoCorrectionDraft(value));setStatus('idle');
      timer.current=setTimeout(clear,Math.max(0,Math.min(STO_TIME_VIEW_MAX_AGE_MS,
        summary.receivedAt+STO_TIME_VIEW_MAX_AGE_MS-receivedAt)));
    }catch(error){if(generation.current===request&&current(p,bearer))setStatus(stoReadFailure(error)==='denied'?'denied':'unavailable');}
    finally{if(generation.current===request){loading.current=false;if(!current(p,bearer))clear();}}
  }
  async function send(){
    if(!allowed(p)||recovering.current||!basis||!p.snapshot)return;
    const bearer=getToken(),snapshot=p.snapshot,basisSnapshot=basis;
    let attempt;
    try{
      if(snapshot.value.revision!==basisSnapshot.value.revision||
        !isStoTimeViewFresh(snapshot.receivedAt,performance.now())||typeof crypto.randomUUID!=='function')return;
      attempt=coordinator.beginCorrection(p.context,basisSnapshot,performance.now(),draft,reason,confirmed,crypto.randomUUID());
    }catch{return;}
    setRecoveryResult(null);
    await dispatchStoDurableAttempt(coordinator,p.context,attempt,p.capability.durable,
      ()=>current(p,bearer),()=>latest.current.snapshot?.receivedAt===snapshot.receivedAt&&
        latest.current.snapshot?.value.revision===snapshot.value.revision&&
        isStoTimeViewFresh(snapshot.receivedAt,performance.now())&&isStoTimeViewFresh(basisSnapshot.receivedAt,performance.now()),
      command=>{clear();latest.current.invalidateRead();return post<unknown>('/api/sto-employee-time/events/command',command);});
  }
  async function recover(){
    if(!allowed(p)||recovering.current)return;
    const bearer=getToken();
    recovering.current=true;setBusy(true);setRecoveryResult(null);
    try{
      const result=await reconcileStoDurable(coordinator,p.context,p.capability.durable,()=>current(p,bearer),
        lookup=>post<unknown>('/api/sto-employee-time/events/receipt',lookup),
        async()=>{clear();latest.current.invalidateRead();
          const raw=await get<unknown>('/api/sto-employee-time/booking-state?'+stoTimeQuery(p.context));
          return {value:decodeStoTimeView(raw,p.context),receivedAt:performance.now()};},()=>performance.now());
      if(current(p,bearer))setRecoveryResult(result);
    }finally{recovering.current=false;if(mounted.current)setBusy(false);}
  }
  const recoveryButton=<><button className="btn ghost small" type="button" disabled={busy}
    onClick={recover}>{busy?'Проверяем…':'Проверить незавершённое исправление'}</button>
    {recoveryResult&&<span className="note" role="status">{{
      empty:'Сохранённой операции по данной заявке и сотруднику нет.',unconfirmed:'Результат не подтверждён. Повторная отправка заблокирована.',
      confirmed:'Исправление подтверждено. Обновите состояние.',blocked:'Восстановление недоступно. Операция не сброшена.'
    }[recoveryResult]}</span>}</>;
  if(!allowed(p))return null;
  if(pending&&!sameStoTimeContext(pending.context,p.context))
    return <span className="note">Сначала разрешите незавершённую операцию учёта времени.</span>;
  if(pending){
    if(pending.phase==='sending')return <span role="status">Ожидаем подтверждение исправления…</span>;
    return <div className="stack"><span className="note" role="status">
      {pending.phase==='confirmed'?'Исправление подтверждено. Проверьте квитанцию и новое состояние.':
        'Результат не подтверждён. Новое исправление заблокировано.'}</span>{recoveryButton}</div>;
  }
  if(!p.snapshot||p.snapshot.value.state!=='finished'||!isStoTimeViewFresh(p.snapshot.receivedAt,performance.now()))return recoveryButton;
  const usable=basis&&basis.value.revision===p.snapshot.value.revision&&isStoTimeViewFresh(basis.receivedAt,performance.now());
  const inspection=usable?inspectStoCorrectionDraft(basis.value,draft):null;
  const preview=inspection?.totalMs??null;
  let valid=false;
  if(usable){
    try{
      makeStoCorrectionCommand(p.context,basis,performance.now(),draft,reason,confirmed,
        '00000000-0000-4000-8000-000000000001');
      valid=true;
    }catch{/* Invalid draft is not a command. */}
  }
  function change(rows:StoCorrectionDraftRow[]){setDraft(rows);setConfirmed(false);}
  return <section className="stack" aria-label="Исправление рабочего времени">
    <b>Корректировка завершённой работы</b>
    {!usable?<><button className="btn ghost small" type="button" disabled={busy||status==='loading'||p.snapshot.value.revision>=10000}
      onClick={load}>{status==='loading'?'Загрузка…':status==='unavailable'?'Повторить загрузку интервалов':'Загрузить интервалы'}</button>
      {status==='unavailable'&&<span role="alert" className="note">Не удалось прочитать интервалы. Повторите загрузку при актуальном снимке.</span>}
      {status==='denied'&&<span role="alert" className="note">Доступ к интервалам не подтверждён. Данные скрыты.</span>}
      {status==='stale'&&<span role="alert" className="note">Состояние изменилось. Обновите заявку перед чтением интервалов.</span>}</>:
      <>
        <span>Исходное время: {formatStoClosedTime(basis.value.recordedClosedMs)}</span>
        <span className="note">Все даты в UTC, например 2026-12-09T08:30:00.000Z. Интервалы должны идти по порядку, без пересечений.</span>
        <span className="note">Допустимые границы: {new Date(basis.value.allowedFromMs).toISOString()} — {new Date(basis.value.finishedAtMs).toISOString()} (UTC).</span>
        {draft.map((row,i)=><div className="stack" key={i}>
          <label>Начало {i+1}<input aria-invalid={!!inspection?.errors[i]?.start} aria-describedby={inspection?.errors[i]?.start?'sto-start-error-'+i:undefined} value={row.start} onChange={e=>change(draft.map((v,j)=>j===i?{...v,start:e.target.value}:v))}/></label>
          {inspection?.errors[i]?.start&&<span className="note" id={'sto-start-error-'+i}>{inspection.errors[i].start}</span>}
          <label>Конец {i+1}<input aria-invalid={!!inspection?.errors[i]?.end} aria-describedby={inspection?.errors[i]?.end?'sto-end-error-'+i:undefined} value={row.end} onChange={e=>change(draft.map((v,j)=>j===i?{...v,end:e.target.value}:v))}/></label>
          {inspection?.errors[i]?.end&&<span className="note" id={'sto-end-error-'+i}>{inspection.errors[i].end}</span>}
          <button className="btn ghost small" type="button" onClick={()=>change(draft.filter((_,j)=>j!==i))}>Удалить интервал</button>
        </div>)}
        <button className="btn ghost small" type="button" disabled={draft.length>=256}
          onClick={()=>change([...draft,{start:'',end:''}])}>Добавить интервал</button>
        <label>Причина исправления<textarea maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
        {preview!==null&&<div className="stack" role="status"><span>Новое время: {formatStoClosedTime(preview)}</span>
          <span>Разница: {preview>=basis.value.recordedClosedMs?'+':'−'}{formatStoClosedTime(Math.abs(preview-basis.value.recordedClosedMs))}</span>
          {preview===0&&<b>Внимание: итоговое время будет обнулено.</b>}
          {inspection?.unchanged&&<span>Интервалы не изменились.</span>}</div>}
        <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          Подтверждаю полную замену интервалов (пустой список обнуляет время), исходные записи остаются в истории.</label>
        {!valid&&<span className="note">{preview===null?'Исправьте ошибки интервалов.':inspection?.unchanged?'Для сохранения необходимо изменение интервалов.':!reason.trim()?'Укажите причину исправления.':'Подтвердите замену.'}</span>}
        <button className="btn" type="button" disabled={busy||!valid} onClick={send}>Сохранить исправление</button>
        <button className="btn ghost small" type="button" onClick={clear}>Отменить редактирование</button>
      </>}
    {recoveryButton}
  </section>;
}
