import { useEffect, useRef, useState } from 'react';
import { getToken, post } from '../api.ts';
import { Field, useMe } from '../ui.tsx';
import { formatConsultQuote, leaseQuote, sameQuoteContext, validSpecialties, visibleQuote,
  type QuoteContext, type QuoteLease, type QuoteView, type SpecialtyOption } from './consultSpecialtyQuoteView.ts';

type Grant=Readonly<{actorId:string;sessionMarker:string;generation:string;vehicleId:string|null;specialties:readonly SpecialtyOption[];maxClockSkewMs:number}>;
type Props={
  enabled?:boolean;
  /** Server-approved options and current canonical form generation only.
   * Parent must revoke on account, session, vehicle or form/offer changes. */
  grant:Grant|null;
  currentGrant:()=>Grant|null;
  /** Review only. Must NOT directly submit or fall back to legacy checkout. */
  onReview:(quote:QuoteView,lease:QuoteLease)=>void;
};
const foreground=()=>document.visibilityState==='visible'&&navigator.onLine;
export function ConsultSpecialtyQuotePanel(props:Props){
  const {me}=useMe();
  const [selected,setSelected]=useState('');
  const [lease,setLease]=useState<QuoteLease|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [,tick]=useState(0);
  const serial=useRef(0),inFlight=useRef(false),alive=useRef(false);
  const leaseToken=useRef<string|null>(null);
  const latest=useRef({props,me,selected});
  latest.current={props,me,selected};
  const renderToken=getToken();
  function context():QuoteContext|null{
    const {props:p,me:m,selected:s}=latest.current;
    const g=p.grant,live=p.currentGrant();
    if(p.enabled!==true||!g||!live||!m||m.id!==g.actorId||m.roles.length!==1||
       !['client','driver'].includes(m.roles[0])||(m.roles[0]==='driver'&&g.vehicleId===null)||
       !foreground()||!getToken()||!validSpecialties(g.specialties)||!validSpecialties(live.specialties)||
       g.actorId!==live.actorId||g.sessionMarker!==live.sessionMarker||g.generation!==live.generation||
       g.vehicleId!==live.vehicleId||g.maxClockSkewMs!==live.maxClockSkewMs||
       JSON.stringify(g.specialties)!==JSON.stringify(live.specialties)||!g.specialties.some(x=>x.id===s))return null;
    return {actorId:g.actorId,sessionMarker:g.sessionMarker,generation:g.generation,vehicleId:g.vehicleId,specialty:s};
  }
  function invalidate(){
    serial.current++;leaseToken.current=null;setLease(null);setNotice('');
  }
  useEffect(()=>{
    alive.current=true;
    const reset=()=>{invalidate();};
    const visibility=()=>{if(!foreground())reset();};
    const connection=(e:Event)=>{if((e as CustomEvent).detail?.online===false)reset();};
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',reset);
    window.addEventListener('pagehide',reset);
    window.addEventListener('traksos-auth-external-change',reset);
    window.addEventListener('traksos-auth-expired',reset);
    window.addEventListener('traksos-connection',connection);
    return ()=>{
      alive.current=false;serial.current++;
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',reset);
      window.removeEventListener('pagehide',reset);
      window.removeEventListener('traksos-auth-external-change',reset);
      window.removeEventListener('traksos-auth-expired',reset);
      window.removeEventListener('traksos-connection',connection);
    };
  },[]);
  useEffect(()=>{invalidate();setSelected('');},[props.enabled,props.grant?.actorId,props.grant?.sessionMarker,props.grant?.generation,props.grant?.vehicleId,renderToken]);
  useEffect(()=>{
    if(!lease)return;
    const timer=setInterval(()=>{
      const g=latest.current.props.grant;
      if(!g||getToken()!==leaseToken.current||!visibleQuote(lease,context(),Date.now(),performance.now(),g.maxClockSkewMs)){
        invalidate();setNotice('Предложение больше не актуально. Запросите стоимость заново.');
      }else tick(x=>x+1);
    },500);
    return ()=>clearInterval(timer);
  },[lease]);
  async function request(){
    const c=context(),token=getToken(),g=latest.current.props.grant;
    if(!c||!token||!g||inFlight.current)return;
    inFlight.current=true;const ticket=++serial.current;
    setBusy(true);leaseToken.current=null;setLease(null);setNotice('');
    const started=Date.now(),monoStart=performance.now();
    try{
      const raw=await post<unknown>('/api/consult/specialty/quote',{vehicleId:c.vehicleId,specialty:c.specialty});
      if(!alive.current||ticket!==serial.current||getToken()!==token||!sameQuoteContext(context(),c))return;
      const next=leaseQuote(raw,c,started,Date.now(),monoStart,performance.now(),g.maxClockSkewMs);
      if(next){leaseToken.current=token;setLease(next);}else setNotice('Стоимость пока недоступна. Запросите актуальное предложение.');
    }catch{
      if(alive.current&&ticket===serial.current&&getToken()===token&&sameQuoteContext(context(),c))
        setNotice('Не удалось получить стоимость. Проверьте связь.');
    }finally{
      inFlight.current=false;
      if(alive.current)setBusy(false);
    }
  }
  const grant=props.grant;
  if(props.enabled!==true||!grant||!me||me.id!==grant.actorId||!validSpecialties(grant.specialties))return null;
  const quote=leaseToken.current===renderToken?visibleQuote(lease,context(),Date.now(),performance.now(),grant.maxClockSkewMs):null;
  function review(){
    const g=latest.current.props.grant;
    if(!g||getToken()!==renderToken||getToken()!==leaseToken.current)return;
    const current=visibleQuote(lease,context(),Date.now(),performance.now(),g.maxClockSkewMs);
    if(current&&lease)latest.current.props.onReview(current,lease);
  }
  return <section className="card stack">
    <b>Специализация консультации</b>
    <Field label="Направление">
      <select className="field" value={selected} disabled={busy} onChange={e=>{invalidate();setSelected(e.target.value);}}>
        <option value="">Выберите направление</option>
        {grant.specialties.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </Field>
    <button type="button" className="btn" disabled={busy||!context()} onClick={()=>void request()}>{busy?'Запрашиваем стоимость…':'Узнать стоимость'}</button>
    {notice&&<div className="banner warn" role="status">{notice}</div>}
    {lease&&!quote&&<div className="banner warn" role="status">Предложение больше не актуально. Запросите стоимость заново.</div>}
    {quote&&<div className="stack">
      <div className="sum"><span>Консультация по телефону</span><b>{formatConsultQuote(quote.total)}</b></div>
      <span className="note">Без выезда. Цена предложения, не подтверждение оплаты или наличия мастера.</span>
      <button type="button" className="btn" onClick={review}>Проверить условия заказа</button>
    </div>}
  </section>;
}
