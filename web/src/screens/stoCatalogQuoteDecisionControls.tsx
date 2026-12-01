import React,{useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getToken,post} from '../api.ts';
import {formatStoQuoteMoney,isStoQuoteFresh,sameStoQuoteScope,type StoQuoteScope} from './stoCatalogQuoteView.ts';
import {StoQuoteDecisionCoordinator,type StoQuoteDecision,type StoQuoteDecisionBasis} from './stoCatalogQuoteDecision.ts';

export type StoQuoteDecisionCapability=Readonly<{
  coordinator:StoQuoteDecisionCoordinator;
  isCurrent:(scope:StoQuoteScope)=>boolean;
}>;
type Props={scope:StoQuoteScope;capability:StoQuoteDecisionCapability;
  basis:StoQuoteDecisionBasis|null;isReadCurrent:()=>boolean;invalidateRead:()=>void};
function allowed(p:Props){
  try{return p.scope.side==='customer'&&!!getToken()&&navigator.onLine&&
    document.visibilityState==='visible'&&p.isReadCurrent()===true&&p.capability.isCurrent(p.scope)===true;}
  catch{return false;}
}
const verb=(decision:StoQuoteDecision)=>decision==='accepted'?'Принять смету':'Отклонить смету';
export function StoCatalogQuoteDecisionControls(p:Props){
  const coordinator=p.capability.coordinator;
  const pending=useSyncExternalStore(coordinator.subscribe,coordinator.snapshot,()=>null);
  const [choice,setChoice]=useState<StoQuoteDecision|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const latest=useRef(p),mounted=useRef(false),generation=useRef(0);
  function resetChoice(){
    if(mounted.current){setChoice(null);setConfirmed(false);}
  }
  function reset(){
    generation.current++;
    resetChoice();
  }
  useLayoutEffect(()=>{
    const old=latest.current;latest.current=p;
    if(!sameStoQuoteScope(old.scope,p.scope)||
      old.capability.coordinator!==coordinator||!allowed(p))reset();
    else if(old.basis!==p.basis)resetChoice(); // own invalidation must not invalidate an in-flight ACK
  },[p]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const events=['blur','pagehide','offline','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(e=>window.addEventListener(e,reset));
    document.addEventListener('visibilitychange',reset);
    return ()=>{mounted.current=false;reset();events.forEach(e=>window.removeEventListener(e,reset));
      document.removeEventListener('visibilitychange',reset);};
  },[]);
  const current=(scope:StoQuoteScope,bearer:string)=>mounted.current&&getToken()===bearer&&
    sameStoQuoteScope(scope,latest.current.scope)&&coordinator===latest.current.capability.coordinator&&allowed(latest.current);
  async function send(retry:boolean){
    const live=latest.current,bearer=getToken();
    if(!bearer||!allowed(live)||live.capability.coordinator!==coordinator)return;
    const scope={...live.scope};let attempt;
    try{
      if(retry)attempt=coordinator.retry(scope,confirmed);
      else{
        if(!choice||!live.basis)return;
        attempt=coordinator.begin(scope,live.basis,performance.now(),choice,confirmed);
      }
    }catch{return;}
    reset();live.invalidateRead();const g=generation.current;
    try{
      if(!current(scope,bearer)){coordinator.uncertain(attempt.attempt);return;}
      const ack=await post<unknown>('/api/sto-repair-revisions/'+encodeURIComponent(scope.bookingId)+
        '/catalog/customer/decide',attempt.body);
      if(generation.current!==g||!current(scope,bearer)){
        coordinator.uncertain(attempt.attempt);return;
      }
      coordinator.settle(attempt.attempt,ack,performance.now());
    }catch{coordinator.uncertain(attempt.attempt);}
  }
  if(!allowed(p))return null;
  if(pending&&!sameStoQuoteScope(pending.scope,p.scope))
    return <span className="note">Сначала разрешите незавершённое согласование.</span>;
  if(pending){
    if(pending.phase==='sending')return <span role="status">Ожидаем подтверждение сервера…</span>;
    if(pending.phase==='uncertain')return <div className="stack">
      <span className="note" role="alert">Результат не подтверждён. Повтор той же команды может выполнить её сейчас.
        Новое решение заблокировано.</span>
      <span>Версия {pending.body.version}: {verb(pending.body.decision)}</span>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        Подтверждаю повтор именно этого решения.</label>
      <button className="btn ghost small" type="button" disabled={!confirmed} onClick={()=>send(true)}>
        Повторить то же решение</button>
    </div>;
    return <div className="stack"><span role="status">Сервер подтвердил решение. Обновите смету.</span>
      <button className="btn ghost small" type="button" disabled={!p.basis||
        !isStoQuoteFresh(p.basis.receivedAt,performance.now())||
        p.basis.value.kind!=='catalog'||p.basis.value.version!==pending.body.version||
        p.basis.value.fingerprint!==pending.body.fingerprint||p.basis.value.status!==pending.body.decision}
        onClick={()=>{if(allowed(p)&&p.basis)coordinator.reconcile(p.scope,p.basis,performance.now());}}>
        Подтвердить обновлённое состояние
      </button></div>;
  }
  const v=p.basis?.value;
  if(!p.basis||!isStoQuoteFresh(p.basis.receivedAt,performance.now())||v?.kind!=='catalog'||
    v.status!=='sent'||!v.decisionAvailable)return null;
  return <section className="stack" aria-label="Согласование предварительной сметы">
    <button className="btn" type="button" onClick={()=>{setChoice('accepted');setConfirmed(false);}}>Принять смету</button>
    <button className="btn ghost" type="button" onClick={()=>{setChoice('rejected');setConfirmed(false);}}>Отклонить смету</button>
    {choice&&<>
      <span>{verb(choice)} № {v.version}, сумма {formatStoQuoteMoney(v.total)}.</span>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        Подтверждаю решение по этой версии и составу сметы.</label>
      <button className="btn" type="button" disabled={!confirmed} onClick={()=>send(false)}>Подтвердить решение</button>
      <button className="btn ghost small" type="button" onClick={reset}>Отмена</button>
    </>}
    <span className="note">Согласование сметы не является оплатой или окончательной приёмкой ремонта.</span>
  </section>;
}
