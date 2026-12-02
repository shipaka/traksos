import {useEffect,useRef,useState} from 'react';
import {API_URL,getToken} from '../api.ts';
import {Field,useMe} from '../ui.tsx';
import {formatConsultQuote} from './consultSpecialtyQuoteView.ts';
import {consultTariffOriginAllowed} from './consultTariffSecurePost.ts';
import {createConsultSpecialtyReviewPost} from './consultSpecialtyReviewTransport.ts';
import {ConsultSpecialtyReviewSession,reviewGrantKey,type ReviewGrant} from './consultSpecialtyReviewSession.ts';
type Props=Readonly<{enabled?:boolean;grant:ReviewGrant|null;currentGrant:()=>ReviewGrant|null}>;
const sandbox=()=>{try{return sessionStorage.getItem('traksos.sandboxMode')==='1';}catch{return true;}};
const foreground=()=>document.visibilityState==='visible'&&navigator.onLine;
/** Review-only candidate in existing card/field style. Parent must supply
 * canonical capability, actual offer references/labels and live generation.
 * No purchase button, consent capability, storage or legacy checkout.
 */
export function ConsultSpecialtyReviewWorkspace(props:Props){
  const {me}=useMe(),latest=useRef({props,me});latest.current={props,me};
  const alive=useRef(false),renderToken=getToken(),sessionToken=useRef<string|null>(null);
  const [selected,setSelected]=useState(''),[description,setDescription]=useState(''),[problem,setProblem]=useState('');
  const [method,setMethod]=useState<''|'online'|'invoice'>('');
  const [,refresh]=useState(0);
  const activeGrant=():ReviewGrant|null=>{
    const {props:p,me:m}=latest.current,g=p.grant,key=reviewGrantKey(g);
    if(!alive.current||p.enabled!==true||!g||!key||key!==reviewGrantKey(p.currentGrant())||!m||
      m.id!==g.scope.actorId||m.roles.length!==1||
      (m.roles[0]==='client'?(m.owner_id!==null||g.scope.clientId!==m.id):m.roles[0]==='driver'?m.owner_id!==g.scope.clientId:true)||
      !foreground()||!getToken()||getToken()!==sessionToken.current||!consultTariffOriginAllowed(location.origin,API_URL,sandbox()))return null;
    return g;
  };
  const coordinator=useRef<ConsultSpecialtyReviewSession|null>(null);
  if(!coordinator.current){
    const post=createConsultSpecialtyReviewPost({origin:()=>location.origin,apiBase:()=>API_URL,sandbox,token:getToken,
      active:()=>!!activeGrant(),fetch:(url,init)=>fetch(url,init)});
    coordinator.current=new ConsultSpecialtyReviewSession({grant:activeGrant,active:()=>!!activeGrant(),wall:()=>Date.now(),mono:()=>performance.now(),post});
  }
  const session=coordinator.current,scope=reviewGrantKey(props.grant);
  const redraw=()=>refresh(x=>x+1);
  function reset(){session.invalidate();setSelected('');setDescription('');setProblem('');setMethod('');redraw();}
  useEffect(()=>{
    alive.current=true;
    const invalidate=()=>{sessionToken.current=null;reset();};
    const visibility=()=>{if(!foreground())invalidate();else{sessionToken.current=getToken();redraw();}};
    const online=()=>{sessionToken.current=getToken();redraw();};
    document.addEventListener('visibilitychange',visibility);window.addEventListener('online',online);
    for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,invalidate);
    const timer=setInterval(redraw,500);
    return ()=>{alive.current=false;session.invalidate();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('online',online);
      for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,invalidate);};
  },[session]);
  useEffect(()=>{sessionToken.current=getToken();reset();},[session,scope,props.enabled,renderToken]);
  const grant=activeGrant(),state=session.snapshot();
  if(!grant)return null;
  const change=()=>{session.invalidate();redraw();};
  const run=async(fn:()=>Promise<void>)=>{const task=fn();redraw();try{await task;}finally{if(alive.current)redraw();}};
  const draftReady=!!description.trim()&&!!method&&grant.methods.includes(method);
  const terms=state.terms,quote=state.lease?.quote;
  return <section className="card stack">
    <b>Телефонная консультация</b>
    <Field label="Специализация"><select className="field" value={selected} disabled={state.busy} onChange={e=>{change();setSelected(e.target.value);}}>
      <option value="">Выберите направление</option>{grant.specialties.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    <Field label="Описание проблемы"><textarea className="field" maxLength={1000} value={description} disabled={state.busy}
      onChange={e=>{change();setDescription(e.target.value);}} placeholder="Что произошло с транспортом?"/></Field>
    <Field label="Краткая неисправность (необязательно)"><input className="field" maxLength={40} value={problem} disabled={state.busy}
      onChange={e=>{change();setProblem(e.target.value);}}/></Field>
    <Field label="Способ оплаты"><select className="field" value={method} disabled={state.busy} onChange={e=>{change();setMethod(e.target.value as typeof method);}}>
      <option value="">Выберите способ</option>{grant.methods.map(m=><option key={m} value={m}>{m==='online'?'Безналичная оплата':'По счёту'}</option>)}</select></Field>
    <button className="btn" type="button" disabled={!selected||!draftReady||state.busy} onClick={()=>void run(()=>session.quote(selected))}>
      {state.busy&&!quote?'Запрашиваем стоимость…':'Узнать стоимость'}</button>
    {quote&&<div className="stack"><div className="sum"><span>Стоимость консультации</span><b>{formatConsultQuote(quote.total)}</b></div>
      <span className="note">Без выезда. Предложение действует ограниченное время.</span>
      <button className="btn" type="button" disabled={!draftReady||state.busy||!!terms} onClick={()=>{if(method)void run(()=>session.review({description,problem:problem.trim()?problem:null,paymentMethod:method}));}}>
        {state.busy?'Проверяем условия…':'Проверить условия'}</button></div>}
    {terms&&<div className="stack" role="status">
      <b>Условия предложения</b>
      <div>Специализация: {grant.specialties.find(s=>s.id===terms.specialty)?.name}</div>
      <div>Транспорт: {terms.vehicle?[terms.vehicle.brand,terms.vehicle.model,terms.vehicle.year].filter(Boolean).join(' '):'Без указания транспорта'}</div>
      <div>Описание: {terms.description}</div>{terms.problem&&<div>Неисправность: {terms.problem}</div>}
      <div>Оплата: {terms.paymentMethod==='online'?'Безналичная оплата':'По счёту'}</div>
      <div>Оферта: {grant.offers.clientLabel}</div><div>Персональные данные: {grant.offers.privacyLabel}</div>
      <div className="sum"><span>Итого</span><b>{formatConsultQuote(terms.total)}</b></div>
      <span className="note">Только просмотр условий. Оформление заявки и оплата здесь пока недоступны.</span>
    </div>}
    {state.notice&&<div className="banner warn" role="status">{state.notice}</div>}
  </section>;
}
