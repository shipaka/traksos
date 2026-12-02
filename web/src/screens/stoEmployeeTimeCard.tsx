import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {StoEmployeeTimeControls,type StoTimeWriteCapability} from './stoEmployeeTimeControls.tsx';
import {StoEmployeeTimeCorrectionEditor,type StoTimeCorrectionCapability} from './stoEmployeeTimeCorrectionEditor.tsx';
import {StoEmployeeTimeHistoryPanel,type StoTimeHistoryCapability} from './stoEmployeeTimeHistoryPanel.tsx';
import {decodeStoTimeView,formatStoClosedTime,isStoTimeViewFresh,stoTimeLabels,stoTimeQuery,
  validStoTimeScope,STO_TIME_VIEW_MAX_AGE_MS,type StoTimeScope,type StoTimeView} from './stoEmployeeTimeView.ts';

/** Issued by a real live parent authorization provider, never constructed from
 * a URL, cached booking or guessed role. Lease is local monotonic time only;
 * the server still authorizes each GET. Both epochs must be nonsecret and
 * irreversible across logout, ownership/assignment changes and revocation. */
export type StoTimeCardCapability={
  scope:StoTimeScope;authorityEpoch:string;sessionEpoch:string;expiresAtMonotonicMs:number;
};
type Props={
  capability:StoTimeCardCapability|null;
  isCurrent:(capability:StoTimeCardCapability)=>boolean;
  write?:StoTimeWriteCapability;
  correction?:StoTimeCorrectionCapability;
  history?:StoTimeHistoryCapability;
};
type State={kind:'idle'|'loading'|'unavailable'}|
  {kind:'ready';value:StoTimeView;receivedAt:number};
const epoch=(x:unknown)=>typeof x==='string'&&x.length>0&&x.length<=128;
function current(cap:StoTimeCardCapability,verify:Props['isCurrent']) {
  try {
    return validStoTimeScope(cap.scope)&&epoch(cap.authorityEpoch)&&epoch(cap.sessionEpoch)&&
      Number.isFinite(cap.expiresAtMonotonicMs)&&performance.now()<cap.expiresAtMonotonicMs&&
      !!getToken()&&document.visibilityState==='visible'&&verify(cap)===true;
  }catch{return false;}
}
export function StoEmployeeTimeCard({capability:cap,isCurrent,write,correction,history}:Props) {
  if(!cap||!current(cap,isCurrent))return null;
  const key=JSON.stringify([cap.scope.stationId,cap.scope.employeeId,cap.scope.bookingId,
    cap.authorityEpoch,cap.sessionEpoch,cap.expiresAtMonotonicMs]);
  return <ScopedCard key={key} cap={cap} isCurrent={isCurrent} write={write} correction={correction} history={history}/>;
}
function ScopedCard({cap,isCurrent,write,correction,history}:{cap:StoTimeCardCapability;isCurrent:Props['isCurrent'];write?:StoTimeWriteCapability;correction?:StoTimeCorrectionCapability;history?:StoTimeHistoryCapability}) {
  const [state,setState]=useState<State>({kind:'idle'});
  const generation=useRef(0),mounted=useRef(false),active=useRef(false);
  const verify=useRef(isCurrent),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const capRef=useRef(cap);
  const clearTimer=()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}};
  const invalidate=()=>{
    generation.current++;active.current=false;clearTimer();
    if(mounted.current)setState({kind:'idle'});
  };
  useLayoutEffect(()=>{
    verify.current=isCurrent;capRef.current=cap;
    if(!current(cap,isCurrent))invalidate();
  },[cap,isCurrent]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const visibility=()=>invalidate();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',visibility);
    window.addEventListener('blur',visibility);
    window.addEventListener('offline',visibility);
    window.addEventListener('traksos-auth-external-change',visibility);
    window.addEventListener('traksos-auth-expired',visibility);
    return ()=>{
      mounted.current=false;invalidate();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',visibility);
      window.removeEventListener('blur',visibility);
      window.removeEventListener('offline',visibility);
      window.removeEventListener('traksos-auth-external-change',visibility);
      window.removeEventListener('traksos-auth-expired',visibility);
    };
  },[]);
  // Even an unopened/idle card is hidden after its parent lease expires.
  useEffect(()=>{
    const remaining=cap.expiresAtMonotonicMs-performance.now();
    const timeout=setTimeout(invalidate,Math.max(0,Math.min(remaining,2147483647)));
    return ()=>clearTimeout(timeout);
  },[cap.expiresAtMonotonicMs]);
  async function refresh(){
    if(active.current||!current(cap,verify.current))return;
    const bearer=getToken(),request=++generation.current;
    const requestCap=cap;
    active.current=true;clearTimer();setState({kind:'loading'});
    const stillCurrent=()=>mounted.current&&generation.current===request&&bearer!==null&&
      getToken()===bearer&&current(requestCap,verify.current)&&
      capRef.current.authorityEpoch===requestCap.authorityEpoch&&
      capRef.current.sessionEpoch===requestCap.sessionEpoch;
    try{
      const data=await get<unknown>('/api/sto-employee-time/booking-state?'+stoTimeQuery(requestCap.scope));
      if(!stillCurrent())return;
      const value=decodeStoTimeView(data,requestCap.scope);
      const receivedAt=performance.now();
      if(!stillCurrent())return;
      setState({kind:'ready',value,receivedAt});
      const remaining=Math.min(STO_TIME_VIEW_MAX_AGE_MS,requestCap.expiresAtMonotonicMs-receivedAt);
      timer.current=setTimeout(()=>{if(generation.current===request)invalidate();},Math.max(0,remaining));
    }catch{
      if(stillCurrent())setState({kind:'unavailable'});
    }finally{
      if(generation.current===request){
        active.current=false;
        if(!stillCurrent())invalidate();
      }
    }
  }
  if(!current(cap,isCurrent))return null;
  const value=state.kind==='ready'&&isStoTimeViewFresh(state.receivedAt,performance.now())?state.value:null;
  return <section className="card stack" aria-label="Учёт времени сотрудника СТО">
    <b>Рабочее время сотрудника</b>
    <div aria-live="polite">
      {value?<div className="stack">
        <b>{stoTimeLabels[value.state]}</b>
        <span>Зафиксировано: {formatStoClosedTime(value.recordedClosedMs)}</span>
        {value.state==='working'&&<span className="note">Текущий незавершённый интервал не включён в итог.</span>}
        {value.corrections>0&&<span className="note">Корректировок: {value.corrections}</span>}
      </div>:state.kind==='loading'?<span className="note">Получаем данные…</span>:
        state.kind==='unavailable'?<span role="alert" className="note">Данные недоступны. Проверьте доступ и обновите.</span>:
        <span className="note">Обновите, чтобы получить состояние работ.</span>}
    </div>
    <button className="btn ghost small" type="button" disabled={state.kind==='loading'} onClick={refresh}>
      {state.kind==='loading'?'Загрузка…':'Обновить'}
    </button>
    {write&&<StoEmployeeTimeControls write={write}
      context={{...cap.scope,actorId:write.actorId,sessionEpoch:cap.sessionEpoch,authorityEpoch:cap.authorityEpoch}}
      snapshot={value&&state.kind==='ready'?{value,receivedAt:state.receivedAt}:null}
      isReadCurrent={()=>current(cap,verify.current)}
      invalidateRead={invalidate}/>}
    {correction&&(!write||write.coordinator===correction.coordinator)&&<StoEmployeeTimeCorrectionEditor
      key={correction.ownerId} capability={correction}
      context={{...cap.scope,actorId:correction.ownerId,sessionEpoch:cap.sessionEpoch,authorityEpoch:cap.authorityEpoch,mode:'owner-correction'}}
      snapshot={value&&state.kind==='ready'?{value,receivedAt:state.receivedAt}:null}
      isReadCurrent={()=>current(cap,verify.current)}
      invalidateRead={invalidate}/>}
    {history&&<StoEmployeeTimeHistoryPanel key={history.ownerId} capability={history}
      context={{...cap.scope,actorId:history.ownerId,sessionEpoch:cap.sessionEpoch,authorityEpoch:cap.authorityEpoch}}
      snapshot={value&&state.kind==='ready'?{value,receivedAt:state.receivedAt}:null}
      isReadCurrent={()=>current(cap,verify.current)}/>}
    <span className="note">Учёт интервалов, не расчёт зарплаты или стоимости ремонта.</span>
  </section>;
}
