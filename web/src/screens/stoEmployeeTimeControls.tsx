import React,{useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {get,getToken,post} from '../api.ts';
import {decodeStoTimeView,isStoTimeViewFresh,stoTimeQuery} from './stoEmployeeTimeView.ts';
import {StoTimeCommandCoordinator,sameStoTimeContext,stoTimeActions,
  type StoTimeAction,type StoTimeCommandContext,type StoTimeSnapshot} from './stoEmployeeTimeCommand.ts';

import {dispatchStoDurableAttempt,reconcileStoDurable,type StoDurableCapability,type StoDurableRecoveryResult} from './stoEmployeeTimeDurableDispatch.ts';

export type StoTimeWriteCapability={
  actorId:string;
  coordinator:StoTimeCommandCoordinator;
  durable:StoDurableCapability;
  // Actual live parent write permission; read capability alone is insufficient.
  isCurrent:(context:StoTimeCommandContext)=>boolean;
};
type Props={
  context:StoTimeCommandContext;
  write:StoTimeWriteCapability;
  snapshot:StoTimeSnapshot|null;
  isReadCurrent:()=>boolean;
  invalidateRead:()=>void;
};
const labels:Record<StoTimeAction,string>={start:'Начать работу',pause:'Пауза',resume:'Продолжить работу',finish:'Завершить работу'};
function allowed(p:Props){
  try{
    return p.context.actorId===p.context.employeeId&&p.write.actorId===p.context.actorId&&
      !!p.write.durable&&!!getToken()&&navigator.onLine&&document.visibilityState==='visible'&&
      p.isReadCurrent()===true&&p.write.isCurrent(p.context)===true;
  }catch{return false;}
}
export function StoEmployeeTimeControls(p:Props){
  const coordinator=p.write.coordinator;
  const pending=useSyncExternalStore(coordinator.subscribe,coordinator.snapshot,()=>null);
  const latest=useRef(p),mounted=useRef(false),recovering=useRef(false);
  const [recoveryResult,setRecoveryResult]=useState<StoDurableRecoveryResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [finishIntent,setFinishIntent]=useState<{receivedAt:number;revision:number}|null>(null);
  useLayoutEffect(()=>{latest.current=p;},[p]);
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const stillCurrent=(bearer:string|null)=>mounted.current&&bearer!==null&&getToken()===bearer&&
    allowed(latest.current)&&latest.current.write.coordinator===coordinator&&
    latest.current.write.durable===p.write.durable&&sameStoTimeContext(p.context,latest.current.context);
  if(!allowed(p))return null;
  const own=!!pending&&sameStoTimeContext(pending.context,p.context);
  const fresh=p.snapshot&&isStoTimeViewFresh(p.snapshot.receivedAt,performance.now())?p.snapshot:null;
  async function send(action:StoTimeAction){
    if(action==='finish'&&(!finishIntent||!p.snapshot||finishIntent.receivedAt!==p.snapshot.receivedAt||finishIntent.revision!==p.snapshot.value.revision))return;
    setFinishIntent(null);
    if(!allowed(p)||recovering.current||!p.snapshot)return;
    const bearer=getToken(),snapshot=p.snapshot;
    let attempt;
    try{
      if(typeof crypto.randomUUID!=='function')return;
      attempt=coordinator.begin(p.context,snapshot,performance.now(),action,crypto.randomUUID());
    }catch{return;}
    setRecoveryResult(null);
    await dispatchStoDurableAttempt(coordinator,p.context,attempt,p.write.durable,
      ()=>stillCurrent(bearer),()=>latest.current.snapshot?.receivedAt===snapshot.receivedAt&&
        latest.current.snapshot?.value.revision===snapshot.value.revision&&isStoTimeViewFresh(snapshot.receivedAt,performance.now()),
      command=>{latest.current.invalidateRead();return post<unknown>('/api/sto-employee-time/events/command',command);});
  }
  async function recover(){
    if(!allowed(p)||recovering.current)return;
    const bearer=getToken();
    recovering.current=true;setBusy(true);setRecoveryResult(null);
    try{
      const result=await reconcileStoDurable(coordinator,p.context,p.write.durable,()=>stillCurrent(bearer),
        lookup=>post<unknown>('/api/sto-employee-time/events/receipt',lookup),
        async()=>{latest.current.invalidateRead();
          const raw=await get<unknown>('/api/sto-employee-time/booking-state?'+stoTimeQuery(p.context));
          return {value:decodeStoTimeView(raw,p.context),receivedAt:performance.now()};},()=>performance.now());
      if(stillCurrent(bearer))setRecoveryResult(result);
    }finally{recovering.current=false;if(mounted.current)setBusy(false);}
  }
  const recoveryButton=<><button className="btn ghost small" type="button" disabled={busy}
    onClick={recover}>{busy?'Проверяем…':'Проверить незавершённую операцию'}</button>
    {recoveryResult&&<span className="note" role="status">{{
      empty:'Сохранённой операции по данной заявке и сотруднику нет.',unconfirmed:'Результат не подтверждён. Повторная отправка заблокирована.',
      confirmed:'Операция подтверждена. Обновите состояние.',blocked:'Восстановление недоступно. Операция не сброшена.'
    }[recoveryResult]}</span>}</>;
  if(pending&&!own)return <span className="note">Сначала разрешите незавершённую операцию учёта времени.</span>;
  if(pending&&own){
    if(pending.phase==='sending')return <span className="note" role="status">Ожидаем подтверждение сервера…</span>;
    return <div className="stack">
      <span className="note" role="status">{pending.phase==='confirmed'?'Команда подтверждена. Проверьте квитанцию и новое состояние.':
        'Результат не подтверждён. Новая команда заблокирована.'}</span>
      {recoveryButton}
    </div>;
  }
  if(!fresh)return <div className="stack"><span className="note">Обновите данные перед изменением состояния.</span>{recoveryButton}</div>;
  const actions=stoTimeActions(fresh.value);
  if(!actions.length)return recoveryButton;
  return <div className="stack" aria-label="Управление рабочим временем">
    {actions.map(action=><button key={action} type="button" className="btn ghost small" disabled={busy}
      onClick={()=>action==='finish'?setFinishIntent({receivedAt:fresh.receivedAt,revision:fresh.value.revision}):void send(action)}>{labels[action]}</button>)}
    {finishIntent&&finishIntent.receivedAt===fresh.receivedAt&&finishIntent.revision===fresh.value.revision&&actions.includes('finish')&&<div className="card stack" role="group" aria-label="Подтверждение завершения работы">
      <span>Окончательно завершить работу по заявке {p.context.bookingId}? Это не пауза.</span>
      <button className="btn" type="button" disabled={busy} onClick={()=>void send('finish')}>Подтвердить завершение</button>
      <button className="btn ghost small" type="button" onClick={()=>setFinishIntent(null)}>Отмена</button>
    </div>}
    {recoveryButton}
  </div>;
}
