import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {formatConsultQuote} from './consultSpecialtyQuoteView.ts';
import {type ConsultSpecialtyConsentFlow,type ConsentOutcome} from './consultSpecialtyConsentFlow.ts';
import {receiptKey,reviewKey,liveReceipt,liveReview,consentNotice,type ReceiptGrant,type ReviewPresentation} from './consultSpecialtyConsentView.ts';

type Props={
  enabled?:boolean;
  /** Retained at authenticated root, backed by approved durable journal. */
  flow:ConsultSpecialtyConsentFlow;
  receipt:ReceiptGrant|null;
  currentReceipt:()=>ReceiptGrant|null;
  review:ReviewPresentation|null;
  currentReview:()=>ReviewPresentation|null;
};
const foreground=()=>document.visibilityState==='visible'&&navigator.onLine;
export function ConsultSpecialtyConsentPanel(props:Props){
  const {me}=useMe();
  const [checked,setChecked]=useState<string|null>(null);
  const [outcome,setOutcome]=useState<{scope:string;result:ConsentOutcome}|null>(null);
  const [busy,setBusy]=useState(false);
  const [,tick]=useState(0);
  const latest=useRef({props,me});latest.current={props,me};
  const serial=useRef(0),alive=useRef(false),running=useRef(false);
  const token=getToken();
  function grant():ReceiptGrant|null{
    const {props:p,me:m}=latest.current;
    return p.enabled===true&&m&&m.roles.length===1&&['client','driver'].includes(m.roles[0])&&
      !!p.receipt&&m.id===p.receipt.scope.actorId&&foreground()&&!!getToken()&&
      liveReceipt(p.receipt,p.currentReceipt())?p.receipt:null;
  }
  function review(g:ReceiptGrant|null):ReviewPresentation|null{
    const p=latest.current.props;
    return liveReview(p.review,p.currentReview(),g,Date.now(),performance.now())?p.review:null;
  }
  function invalidate(){serial.current++;setChecked(null);setOutcome(null);}
  useEffect(()=>{
    alive.current=true;
    const visibility=()=>{if(!foreground())invalidate();};
    const reset=()=>invalidate();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',reset);
    window.addEventListener('pagehide',reset);
    window.addEventListener('traksos-auth-external-change',reset);
    window.addEventListener('traksos-auth-expired',reset);
    const timer=setInterval(()=>tick(x=>x+1),500);
    return ()=>{
      alive.current=false;serial.current++;clearInterval(timer);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',reset);
      window.removeEventListener('pagehide',reset);
      window.removeEventListener('traksos-auth-external-change',reset);
      window.removeEventListener('traksos-auth-expired',reset);
    };
  },[]);
  const g=grant(),scope=receiptKey(g),r=review(g),key=reviewKey(r,g,Date.now(),performance.now());
  useEffect(()=>{invalidate();},[scope,token,props.flow]);
  useEffect(()=>{setChecked(null);},[key]);
  async function act(mode:'submit'|'recover'){
    const current=grant(),s=receiptKey(current),present=review(current),k=reviewKey(present,current,Date.now(),performance.now());
    if(!current||!s||!token||getToken()!==token||running.current)return;
    if(mode==='submit'&&(!present||!k||checked!==k||outcome?.scope===s))return;
    running.current=true;const ticket=++serial.current,flow=latest.current.props.flow;
    setBusy(true);setChecked(null);setOutcome(null);
    const live=()=>alive.current&&serial.current===ticket&&getToken()===token&&
      latest.current.props.flow===flow&&receiptKey(grant())===s;
    try{
      // Only I performs transport/reservation. No retry or fallback here.
      const result=mode==='submit'&&present
        ?await flow.submit(present.lease,present.terms,true,present.skewMs):await flow.recover();
      if(live()){
        // An unknown/blocked result is never displayed as a failed order.
        const stillReviewed=mode==='recover'||liveReview(present,latest.current.props.currentReview(),grant(),Date.now(),performance.now());
        setOutcome({scope:s,result:stillReviewed?result:{kind:'unknown'}});
      }
    }catch{if(live())setOutcome({scope:s,result:{kind:'unknown'}});}
    finally{running.current=false;if(alive.current)setBusy(false);}
  }
  if(!g||!scope)return null;
  const result=outcome?.scope===scope?outcome.result:null;
  return <section className="card stack">
    <b>Подтверждение консультации</b>
    {r&&key&&<div className="stack">
      <div><b>Специализация:</b> {r.specialtyLabel}</div>
      <div><b>Транспорт:</b> {r.vehicleLabel}</div>
      <div><b>Описание:</b> {r.description}</div>
      <div><b>Оплата:</b> {r.paymentLabel}</div>
      <div><b>Условия:</b> {r.offerLabel}</div>
      <div className="sum"><span>Итого</span><b>{formatConsultQuote(r.lease.quote.total)}</b></div>
      <label><input type="checkbox" checked={checked===key} disabled={busy||!!result}
        onChange={e=>setChecked(e.target.checked?key:null)}/> Я проверил условия и согласен создать заявку по указанной цене.</label>
      <button type="button" className="btn" disabled={busy||!!result||checked!==key} onClick={()=>void act('submit')}>Подтвердить заявку</button>
    </div>}
    {!r&&<span className="note">Для новой заявки сначала получите и проверьте актуальные условия.</span>}
    {result&&<div className={result.kind==='recorded'?'banner':'banner warn'} role="status">{consentNotice(result)}</div>}
    <button type="button" className="btn" disabled={busy} onClick={()=>void act('recover')}>{busy?'Проверяем…':'Проверить результат предыдущего обращения'}</button>
    <span className="note">Проверка результата не создаёт новую заявку и не подтверждает оплату.</span>
  </section>;
}
