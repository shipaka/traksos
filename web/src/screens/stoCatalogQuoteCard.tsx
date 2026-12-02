import React,{useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {decodeStoQuoteView,formatStoQuoteMoney,formatStoQuoteQuantity,isStoQuoteFresh,
  sameStoQuoteScope,validStoQuoteScope,STO_QUOTE_MAX_AGE_MS,type StoQuoteScope,type StoQuoteView} from './stoCatalogQuoteView.ts';

import {StoCatalogQuoteDecisionControls,type StoQuoteDecisionCapability} from './stoCatalogQuoteDecisionControls.tsx';

import {StoCatalogQuoteStationEditor,type StoStationQuoteCapability} from './stoCatalogQuoteStationEditor.tsx';

type Props={scope:StoQuoteScope;isCurrent:(scope:StoQuoteScope)=>boolean;decisionCapability?:StoQuoteDecisionCapability;
  stationCapability?:StoStationQuoteCapability};
type Snapshot={scope:StoQuoteScope;value:StoQuoteView;receivedAt:number;bearer:string};
const statuses={sent:'Отправлена на согласование',accepted:'Предварительная смета согласована',
  rejected:'Отклонена',withdrawn:'Отозвана',superseded:'Заменена новой версией'};
function allowed(p:Props){
  try{return validStoQuoteScope(p.scope)&&!!getToken()&&navigator.onLine&&
    document.visibilityState==='visible'&&p.isCurrent(p.scope)===true;}
  catch{return false;}
}
/** Optional card; parent must supply current scope and irreversible epochs.
 * No storage, automatic fetch, or inferred consent; writes need separate capability. */
export function StoCatalogQuoteCard(p:Props){
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [phase,setPhase]=useState<'idle'|'loading'|'unavailable'>('idle');
  const latest=useRef(p),generation=useRef(0),mounted=useRef(false),busy=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  function clear(){
    generation.current++;busy.current=false;
    if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}
    if(mounted.current){setSnapshot(null);setPhase('idle');}
  }
  useLayoutEffect(()=>{
    const previous=latest.current;latest.current=p;
    if(!sameStoQuoteScope(previous.scope,p.scope)||!allowed(p))clear();
  },[p]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const events=['blur','pagehide','offline','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(e=>window.addEventListener(e,clear));
    document.addEventListener('visibilitychange',clear);
    return ()=>{mounted.current=false;clear();events.forEach(e=>window.removeEventListener(e,clear));
      document.removeEventListener('visibilitychange',clear);};
  },[]);
  const isCurrent=(scope:StoQuoteScope,bearer:string)=>mounted.current&&
    sameStoQuoteScope(scope,latest.current.scope)&&getToken()===bearer&&allowed(latest.current);
  async function load(){
    if(!allowed(p)||busy.current)return;
    const bearer=getToken();if(!bearer)return;
    const scope={...p.scope};
    clear();busy.current=true;const request=++generation.current;setPhase('loading');
    try{
      const data=await get<unknown>('/api/sto-repair-revisions/'+encodeURIComponent(scope.bookingId)+
        '/catalog/'+scope.side+'/current?centerId='+encodeURIComponent(scope.centerId));
      if(generation.current!==request||!isCurrent(scope,bearer))return;
      const value=decodeStoQuoteView(data,scope);
      setSnapshot({scope,value,bearer,receivedAt:performance.now()});setPhase('idle');
      timer.current=setTimeout(clear,STO_QUOTE_MAX_AGE_MS);
    }catch{if(generation.current===request&&isCurrent(scope,bearer))setPhase('unavailable');}
    finally{if(generation.current===request){busy.current=false;if(!isCurrent(scope,bearer))clear();}}
  }
  if(!allowed(p))return null;
  const value=snapshot&&sameStoQuoteScope(snapshot.scope,p.scope)&&snapshot.bearer===getToken()&&
    isStoQuoteFresh(snapshot.receivedAt,performance.now())?snapshot.value:null;
  return <section className="card stack" aria-label="Предварительная смета СТО">
    <b>Предварительная смета</b>
    <button className="btn ghost small" type="button" disabled={phase==='loading'} onClick={load}>
      {phase==='loading'?'Загрузка…':'Обновить смету'}
    </button>
    {phase==='unavailable'&&<span className="note" role="alert">Смета недоступна. Обновите данные позже.</span>}
    {!value?<span className="note">Загрузите актуальную смету.</span>:
      value.kind==='none'?<span>Предварительная смета ещё не отправлена.</span>:
      value.kind==='legacy'?<span>Версия {value.version}. {statuses[value.status]}. Построчной детализации нет.</span>:
      <>
        <span>Версия {value.version} · {statuses[value.status]}</span>
        {(['work','parts'] as const).map(category=><div key={category} className="stack">
          <b>{category==='work'?'Работы':'Запчасти'}</b>
          {value.lines.filter(l=>l.category===category).length===0?<span className="note">Нет позиций</span>:
            value.lines.filter(l=>l.category===category).map(l=><div key={l.itemId} className="stack">
              <span>{l.name}</span>
              <span>{formatStoQuoteQuantity(l.quantityMilli)} {l.unit} × {formatStoQuoteMoney(l.grossUnitKopecks)}
                {' = '}{formatStoQuoteMoney(l.grossKopecks)}</span>
              <span className="note">{l.taxKind==='unknown'?'Разбивка налога не указана':
                l.taxKind==='not_applicable'?'Налог не применяется':'Включённый налог: '+formatStoQuoteMoney(l.taxKopecks!)}</span>
            </div>)}
        </div>)}
        <span>Работы: {formatStoQuoteMoney(value.work)}</span>
        <span>Запчасти: {formatStoQuoteMoney(value.parts)}</span>
        <b>Итого: {formatStoQuoteMoney(value.total)}</b>
        <span className="note">{value.taxComplete?'Включённый налог: ':'Известная часть включённого налога: '}
          {formatStoQuoteMoney(value.knownTax)}{!value.taxComplete&&'. Разбивка неполная.'}</span>
        <span className="note">Это предварительная смета, не счёт и не подтверждение оплаты.</span>
      </>}
    {p.scope.side==='customer'&&p.decisionCapability&&
      <StoCatalogQuoteDecisionControls scope={p.scope} capability={p.decisionCapability}
        basis={value&&snapshot?snapshot:null} isReadCurrent={()=>allowed(latest.current)}
        invalidateRead={clear}/>}
    {p.scope.side==='station'&&p.stationCapability&&
      <StoCatalogQuoteStationEditor scope={p.scope} capability={p.stationCapability}
        basis={value&&snapshot?snapshot:null} isReadCurrent={()=>allowed(latest.current)}
        invalidateRead={clear}/>}
  </section>;
}
