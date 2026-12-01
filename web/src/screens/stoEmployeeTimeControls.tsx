import React,{useSyncExternalStore} from 'react';
import {getToken,post} from '../api.ts';
import {isStoTimeViewFresh} from './stoEmployeeTimeView.ts';
import {StoTimeCommandCoordinator,sameStoTimeContext,stoTimeActions,
  type StoTimeAction,type StoTimeCommandContext,type StoTimeSnapshot} from './stoEmployeeTimeCommand.ts';

export type StoTimeWriteCapability={
  actorId:string;
  coordinator:StoTimeCommandCoordinator;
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
      !!getToken()&&navigator.onLine&&document.visibilityState==='visible'&&
      p.isReadCurrent()===true&&p.write.isCurrent(p.context)===true;
  }catch{return false;}
}
export function StoEmployeeTimeControls(p:Props){
  const coordinator=p.write.coordinator;
  const pending=useSyncExternalStore(coordinator.subscribe,coordinator.snapshot,()=>null);
  if(!allowed(p))return null;
  const own=!!pending&&sameStoTimeContext(pending.context,p.context);
  const fresh=p.snapshot&&isStoTimeViewFresh(p.snapshot.receivedAt,performance.now())?p.snapshot:null;
  async function send(action:StoTimeAction|null){
    if(!allowed(p))return;
    const bearer=getToken();
    let attempt;
    try{
      if(action===null)attempt=coordinator.retry(p.context);
      else{
        if(!p.snapshot||typeof crypto.randomUUID!=='function')return;
        attempt=coordinator.begin(p.context,p.snapshot,performance.now(),action,crypto.randomUUID());
      }
    }catch{return;}
    // No stale view may serve as proof of successful mutation.
    p.invalidateRead();
    try{
      if(!allowed(p)||getToken()!==bearer||!bearer){
        coordinator.uncertain(attempt.attempt);return;
      }
      const ack=await post<unknown>('/api/sto-employee-time/events/command',attempt.command);
      // The old session's coordinator must never be reused in a new session.
      if(getToken()!==bearer||!allowed(p)){
        coordinator.uncertain(attempt.attempt);return;
      }
      coordinator.settle(attempt.attempt,ack);
    }catch{coordinator.uncertain(attempt.attempt);}
  }
  if(pending&&!own)return <span className="note">Сначала разрешите незавершённую операцию учёта времени.</span>;
  if(pending&&own){
    if(pending.phase==='sending')return <span className="note" role="status">Ожидаем подтверждение сервера…</span>;
    if(pending.phase==='uncertain')return <div className="stack">
      <span className="note" role="alert">Результат не подтверждён. Повтор той же команды может выполнить её сейчас, если первый запрос не был принят. Новая команда заблокирована.</span>
      <button className="btn ghost small" type="button" onClick={()=>send(null)}>Повторить ту же команду</button>
    </div>;
    return <div className="stack">
      <span className="note" role="status">Команда подтверждена сервером. Обновите состояние работ.</span>
      <button className="btn ghost small" type="button"
        disabled={!fresh||!pending.ack||fresh.value.revision<pending.ack.revision}
        onClick={()=>{if(allowed(p)&&p.snapshot)coordinator.reconcile(p.context,p.snapshot,performance.now());}}>
        Подтвердить обновлённое состояние
      </button>
    </div>;
  }
  if(!fresh)return <span className="note">Обновите данные перед изменением состояния.</span>;
  const actions=stoTimeActions(fresh.value);
  if(!actions.length)return null;
  return <div className="stack" aria-label="Управление рабочим временем">
    {actions.map(action=><button key={action} type="button" className="btn ghost small"
      onClick={()=>send(action)}>{labels[action]}</button>)}
  </div>;
}
