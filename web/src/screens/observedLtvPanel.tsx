import { useEffect,useRef,useState } from 'react';
import { ApiError,post,getToken,onEvent } from '../api.ts';
import { decodeObservedLtv,formatLtvRub,formatObservedAverage,ltvCapabilityValid,ltvResultApplicable,
  type ObservedLtvCapability,type ObservedLtvView } from './observedLtvView.ts';

import {observedLtvPaths} from "./observedLtvStaffPaths.ts";

type State={kind:'idle'|'loading'|'unavailable'|'denied'|'limited'|'error'}|
  {kind:'report';report:ObservedLtvView;shownAt:number;monotonicAt:number;deadline:number};
const DISPLAY_MS=30_000;
const online=()=>document.visibilityState==='visible'&&navigator.onLine;
const ru=(s:string)=>s.split('-').reverse().join('.');
/** Parent must supply a current server-issued capability, including its
 * irreversible generation, never infer authority from a cached role.
 * This candidate is intentionally unmounted.
 */
export function ObservedLtvPanel({capability,staffAssignmentId}:{capability?:ObservedLtvCapability|null;staffAssignmentId?:string}){
  if(!observedLtvPaths(staffAssignmentId)||!capability||!ltvCapabilityValid(capability,getToken(),Date.now()))return null;
  const identity=JSON.stringify([staffAssignmentId,capability.scopeKey,capability.generation,capability.releaseId,
    capability.cohortStart,capability.cohortEnd,capability.observedThrough,capability.validUntilMs]);
  return <BoundLtvPanel key={identity} capability={capability} staffAssignmentId={staffAssignmentId}/>;
}
function BoundLtvPanel({capability,staffAssignmentId}:{capability:ObservedLtvCapability;staffAssignmentId?:string}){
  const [state,setState]=useState<State>({kind:'idle'});
  const [foreground,setForeground]=useState(online);
  const initialToken=useRef(capability.sessionToken);
  const generation=useRef(0);
  const busy=useRef(false);
  const invalid=useRef(false);
  const displayTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const cancelTimer=()=>{
    if(displayTimer.current!==null){clearTimeout(displayTimer.current);displayTimer.current=null;}
  };
  const clear=()=>{
    generation.current++;busy.current=false;cancelTimer();
    setState({kind:'idle'});setForeground(online());
  };
  useEffect(()=>{
    const auth=()=>{invalid.current=true;clear();};
    const connection=(e:Event)=>{
      if((e as CustomEvent<{online?:boolean}>).detail?.online===false){clear();setForeground(false);}
    };
    const off=onEvent(e=>{if(staffAssignmentId!==undefined&&e.type==='platform_staff_cabinet')auth();});
    window.addEventListener('traksos-auth-session-change',auth);
    document.addEventListener('visibilitychange',clear);
    window.addEventListener('online',clear);window.addEventListener('offline',clear);
    window.addEventListener('pagehide',clear);window.addEventListener('pageshow',clear);
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    window.addEventListener('traksos-connection',connection);
    // Expiration clears data even when the parent has not rerendered yet.
    const expiry=setTimeout(auth,Math.min(2_147_483_647,Math.max(0,capability.validUntilMs-Date.now())));
    return ()=>{
      generation.current++;busy.current=false;cancelTimer();clearTimeout(expiry);
      off();window.removeEventListener('traksos-auth-session-change',auth);
      document.removeEventListener('visibilitychange',clear);
      window.removeEventListener('online',clear);window.removeEventListener('offline',clear);
      window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',clear);
      window.removeEventListener('traksos-auth-external-change',auth);
      window.removeEventListener('traksos-auth-expired',auth);
      window.removeEventListener('traksos-connection',connection);
    };
  },[]);
  const allowed=()=>!invalid.current&&initialToken.current===capability.sessionToken&&
    ltvCapabilityValid(capability,getToken(),Date.now())&&online();
  const refresh=async()=>{
    if(busy.current||!allowed())return;
    cancelTimer();busy.current=true;setForeground(true);
    const requestGeneration=++generation.current,requestToken=getToken(),startedMs=Date.now();
    const monotonicStart=performance.now();
    setState({kind:'loading'});
    const applicable=()=>allowed()&&ltvResultApplicable({requestGeneration,currentGeneration:generation.current,
      requestToken,currentToken:getToken(),foreground:document.visibilityState==='visible',online:navigator.onLine,
      startedMs,nowMs:Date.now(),deadlineMs:capability.validUntilMs})&&
      performance.now()>=monotonicStart&&performance.now()-monotonicStart<DISPLAY_MS;
    try{
      const paths=observedLtvPaths(staffAssignmentId);
      if(!paths)return;
      const payload=await post<unknown>(paths.report,{
        scopeKey:capability.scopeKey,generation:capability.generation,
      });
      if(!applicable())return;
      const shownAt=Date.now(),monotonicAt=performance.now();
      const decoded=decodeObservedLtv(payload,capability,shownAt);
      if(!applicable())return;
      if(decoded.status==='unavailable'){setState({kind:'unavailable'});return;}
      const deadline=Math.min(shownAt+DISPLAY_MS,capability.validUntilMs);
      if(deadline<=Date.now())return;
      setState({kind:'report',report:decoded,shownAt,monotonicAt,deadline});
      displayTimer.current=setTimeout(()=>{
        if(requestGeneration===generation.current)clear();
      },Math.max(0,deadline-Date.now()));
    }catch(error){
      if(!applicable())return;
      if(error instanceof ApiError&&(error.status===401||error.status===403)){
        invalid.current=true;setState({kind:'denied'});
      }else if(error instanceof ApiError&&error.status===404)setState({kind:'unavailable'});
      else if(error instanceof ApiError&&error.status===429)setState({kind:'limited'});
      else setState({kind:'error'});
    }finally{
      if(requestGeneration===generation.current){
        busy.current=false;
        if(!applicable())setState(s=>s.kind==='loading'?{kind:'idle'}:s);
      }
    }
  };
  if(initialToken.current!==capability.sessionToken||getToken()!==capability.sessionToken)return null;
  if(invalid.current&&state.kind!=='denied')return null;
  const report=foreground&&allowed()&&state.kind==='report'&&Date.now()>=state.shownAt&&Date.now()<state.deadline&&
    performance.now()>=state.monotonicAt&&performance.now()-state.monotonicAt<DISPLAY_MS?state.report:null;
  return <section className="card stack" aria-label="Фактический доход от привлечённых клиентов">
    <b>Доход от привлечённых клиентов (LTV)</b>
    <p className="note">Только утверждённые фактические данные. Не прогноз и не прибыль. Отчёт не сохраняется на устройстве.</p>
    <button className="btn ghost" type="button" disabled={state.kind==='loading'||!allowed()} onClick={()=>void refresh()}>
      {state.kind==='loading'?'Загрузка…':'Получить опубликованный отчёт'}
    </button>
    <div role="status" aria-live="polite">
      {!foreground&&<p className="note">Отчёт очищен. Запросите снова при наличии связи.</p>}
      {foreground&&state.kind==='unavailable'&&<p className="note">Подтверждённый отчёт недоступен.</p>}
      {foreground&&state.kind==='denied'&&<p className="note">Доступ не подтверждён. Откройте раздел заново.</p>}
      {foreground&&state.kind==='limited'&&<p className="note">Лимит запросов. Повторите позже.</p>}
      {foreground&&state.kind==='error'&&<p className="note">Не удалось получить подтверждённый отчёт.</p>}
    </div>
    {report&&<div className="stack">
      <div className="note">Привлечение: с {ru(report.cohortStart)} до {ru(report.cohortEnd)} (не включая).</div>
      <div className="note">Учтены операции по {ru(report.observedThrough)} включительно (МСК).</div>
      <div className="card"><b>{formatObservedAverage(report)}</b><div className="note">Фактический LTV на одного привлечённого клиента</div></div>
      <div>Клиентов: {report.customers.toLocaleString('ru-RU')}</div>
      <div>Комиссии: {formatLtvRub(report.confirmedFeesMinor)}</div>
      <div>Возвраты: {formatLtvRub(report.confirmedRefundsMinor)}</div>
      <div>Собственная выручка: {formatLtvRub(report.netRevenueMinor)}</div>
      <div>Относимые расходы: {report.attributableCostsMinor===null?'Нет подтверждённых данных':formatLtvRub(report.attributableCostsMinor)}</div>
      <div>Маржинальный вклад: {report.contributionMinor===null?'Не рассчитан':formatLtvRub(report.contributionMinor)}</div>
    </div>}
  </section>;
}
