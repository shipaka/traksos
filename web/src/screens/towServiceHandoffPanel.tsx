import { useEffect, useRef, useState } from 'react';
import { get, getToken, post } from '../api.ts';
import { isHandoffId, decodeConsent, decodeEta, grantAction, revokeAction, estimateAction,
  confirmHandoffAction, type ConsentView, type EtaView, type HandoffAction } from './towServiceHandoffView.ts';

type Props={enabled:unknown;accountId:string;role:'client'|'tow'|'service';bookingId:string;towOrderId:string;
  centerId:string;centerName:string;centerAddress:string};
type ReadState={generation:number;data:ConsentView|EtaView|null;error:boolean};
const localTime=(s:string)=>new Date(s).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});

/** Parent must supply an explicit server capability and current canonical booking,
 * center label and account. Never mount from an untrusted hash or demo fixture. */
export function TowServiceHandoffPanel(p:Props){
  if(p.enabled!==true||!getToken()||!['client','tow','service'].includes(p.role)||
    ![p.accountId,p.bookingId,p.towOrderId,p.centerId].every(isHandoffId)||
    !p.centerName.trim()||!p.centerAddress.trim())return null;
  return <BoundPanel key={JSON.stringify([p.accountId,p.role,p.bookingId,p.towOrderId,p.centerId,p.centerName,p.centerAddress])} {...p}/>;
}
function BoundPanel(p:Props){
  const [token]=useState(getToken);
  const [revoked,setRevoked]=useState(false);
  useEffect(()=>{
    const invalidate=()=>setRevoked(true);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[]);
  if(revoked||!token||getToken()!==token)return null;
  return <SessionPanel {...p} token={token}/>;
}
function SessionPanel(p:Props&{token:string}){
  const path='/api/bookings/'+p.bookingId+'/tow-handoff/'+p.towOrderId;
  const [generation,setGeneration]=useState(0);
  const [state,setState]=useState<ReadState|null>(null);
  const [checked,setChecked]=useState(false);
  const [estimate,setEstimate]=useState('');
  const [pending,setPending]=useState<HandoffAction|null>(null);
  const [sending,setSending]=useState(false);
  const [message,setMessage]=useState('');
  const locked=useRef(false);
  const alive=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{
    let current=true;
    if(getToken()!==p.token)return;
    const suffix=p.role==='client'?'/consent':p.role==='tow'?'/estimate':'/recipient';
    void (async()=>{
      try{
        const response=await get<unknown>(path+suffix);
        const data=p.role==='client'?decodeConsent(response,p.bookingId,p.towOrderId,p.centerId):decodeEta(response,p.bookingId,p.towOrderId);
        if(current&&getToken()===p.token)setState({generation,data,error:false});
      }catch{
        if(current&&getToken()===p.token)setState({generation,data:null,error:true});
      }
    })();
    return()=>{current=false;};
  },[generation,path,p.role,p.token,p.bookingId,p.towOrderId,p.centerId]);
  const refresh=()=>{setChecked(false);setGeneration(n=>n+1);};
  const send=async(action:HandoffAction)=>{
    if(locked.current||!alive.current||getToken()!==p.token)return;
    locked.current=true;
    setPending(action);setSending(true);setMessage('');
    try{
      const response=await post<unknown>(action.path,action.body);
      confirmHandoffAction(action,response);
      if(!alive.current||getToken()!==p.token)return;
      setPending(null);setMessage('Действие подтверждено сервером.');refresh();
    }catch{
      if(alive.current&&getToken()===p.token)setMessage('Результат не подтверждён. Можно повторить тот же запрос или сверить состояние с сервером.');
    }finally{
      locked.current=false;
      if(alive.current&&getToken()===p.token)setSending(false);
    }
  };
  const act=(build:()=>HandoffAction)=>{
    if(pending||locked.current||getToken()!==p.token)return;
    try{void send(build());}catch{setMessage('Проверьте данные и повторите действие.');}
  };
  if(getToken()!==p.token)return null;
  const current=state?.generation===generation?state:null;
  const consent=p.role==='client'?current?.data as ConsentView|null: null;
  const eta=p.role!=='client'?current?.data as EtaView|null:null;
  return <section className="card stack" aria-label="Передача эвакуатор — СТО">
    <div className="row"><b>Передача эвакуатор — СТО</b>
      <button type="button" className="btn ghost small" disabled={sending||!!pending||!current} onClick={refresh}>Обновить</button></div>
    <span>{p.centerName} · {p.centerAddress}</span>
    <span className="note">Прогноз прибытия не является гарантией. Приёмка автомобиля не означает завершение ремонта.</span>
    {!current?<span role="status">Загружаем сведения…</span>:current.error?
      <span role="alert">Сведения недоступны. Проверьте согласие, назначение и состояние заявки.</span>:null}
    {consent&&<>
      {consent.activeDecision?<><span className="note">{consent.activeDecision.matchesScope?'Передача разрешена':'Условия изменились. Действующее разрешение необходимо отозвать.'}</span>
        <button type="button" className="btn ghost" disabled={!!pending||sending}
          onClick={()=>act(()=>revokeAction(consent))}>Отозвать согласие</button></>:
        <><label><input type="checkbox" checked={checked} disabled={!!pending||sending} onChange={e=>setChecked(e.target.checked)}/>
          Разрешаю передать указанному СТО прогноз времени прибытия эвакуатора и сведения о приёмке по этой записи. Согласие можно отозвать.</label>
          <button type="button" className="btn" disabled={!checked||!!pending||sending}
            onClick={()=>act(()=>grantAction(path,consent,crypto.randomUUID(),checked))}>Разрешить передачу</button></>}
    </>}
    {eta&&<>
      {eta.receipt?<span>Приёмка подтверждена СТО: {localTime(eta.receipt.receivedAt)}</span>:
        eta.eta?<><span>Ожидаемое прибытие: {localTime(eta.eta.estimatedArrivalAt)}</span>
          <span className="note">Обновлено: {localTime(eta.eta.observedAt)}{eta.eta.elapsed?' · прогноз истёк':''}</span></>:
          <span className="note">Актуального прогноза нет. Приёмка не подтверждена.</span>}
      {p.role==='tow'&&!eta.receipt&&<><label>Ожидаемое время прибытия (местное время)
        <input type="datetime-local" value={estimate} disabled={!!pending||sending}
          onChange={e=>setEstimate(e.target.value)}/></label>
        <button type="button" className="btn" disabled={!estimate||!!pending||sending}
          onClick={()=>act(()=>estimateAction(path,eta,crypto.randomUUID(),new Date(estimate).toISOString()))}>Передать прогноз</button>
        <button type="button" className="btn ghost" disabled={!eta.eta||!!pending||sending}
          onClick={()=>act(()=>estimateAction(path,eta,crypto.randomUUID(),null))}>Отменить прогноз</button></>}
    </>}
    {message&&<span role="status" className="note">{message}</span>}
    {pending&&<div className="stack">
      <button type="button" className="btn" disabled={sending} onClick={()=>void send(pending)}>{sending?'Отправка…':'Повторить тот же запрос'}</button>
      <button type="button" className="btn ghost" disabled={sending} onClick={()=>{
        setPending(null);setMessage('Проверьте состояние после обновления. Повторное действие не отправлено.');refresh();
      }}>Проверить состояние без повторной отправки</button>
    </div>}
  </section>;
}
