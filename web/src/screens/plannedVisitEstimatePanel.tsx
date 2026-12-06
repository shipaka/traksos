import {useEffect,useRef,useState} from 'react';
import {post} from '../api.ts';
import {checkQuote,zones,type Site,type Quote} from './plannedVisitEstimateValidation.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
const root='/api/planned-visits/negotiations';
const rub=(v:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(v/100);
export function PlannedVisitEstimatePanel({row,disabled}:{row:Negotiation;disabled:boolean}){
  const [site,setSite]=useState<Site>({regionId:'spb',zoneId:'spb',address:'',tier:'eco'});
  const [quote,setQuote]=useState<Quote|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [opened,setOpened]=useState(false),[online,setOnline]=useState(()=>navigator.onLine);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{alive.current=false;window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  const expired=Date.parse(row.startsAt)<=Date.now();
  function edit(patch:Partial<Site>){setSite(s=>({...s,...patch}));setQuote(null);setError('');}
  async function send(ack:boolean){
    if(lock.current||disabled||!navigator.onLine||Date.parse(row.startsAt)<=Date.now()||site.address.trim().length<3||(ack&&!quote))return;
    const exact={...site,address:site.address.trim()},prior=ack?quote!:undefined;
    lock.current=true;setBusy(true);setError('');
    if(!ack)setQuote(null);
    try{
      const data=await post(root+'/'+encodeURIComponent(row.id)+'/estimate'+(ack?'/acknowledge':''),ack?{version:row.version,quoteId:prior!.quoteId}:{version:row.version,site:exact});
      const result=checkQuote(data,row,exact,prior);
      if(alive.current)setQuote(result);
    }catch(e){if(alive.current){setError(e instanceof Error?e.message:'Расчёт не подтверждён');if(ack)setQuote(null);}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  if(row.side!=='owner'||row.status!=='selected')return null;
  if(!opened)return <button type="button" className="btn ghost small" disabled={disabled||expired} onClick={()=>setOpened(true)}>Рассчитать стоимость выезда</button>;
  return <section className="stack card" aria-label="Предварительная стоимость">
    <h3>Предварительная стоимость</h3>
    <p className="note">Расчёт по действующим тарифам на предложенное время (МСК), не цена конкретного мастера. Не включает фактическую работу, ожидание и запчасти. Адрес сохраняется в расчёте владельца, но здесь не отправляется мастеру.</p>
    <label className="stack">Регион<select className="field" disabled={busy||disabled} value={site.regionId} onChange={e=>{const regionId=e.currentTarget.value as Site['regionId'];edit({regionId,zoneId:zones[regionId][0][0]});}}>
      <option value="spb">Санкт-Петербург</option><option value="lo">Ленинградская область</option>
    </select></label>
    <label className="stack">Тарифная зона<select className="field" disabled={busy||disabled} value={site.zoneId} onChange={e=>edit({zoneId:e.currentTarget.value})}>{zones[site.regionId].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label className="stack">Адрес выезда<input className="field" value={site.address} maxLength={500} disabled={busy||disabled} placeholder="Город, улица, номер дома" onChange={e=>edit({address:e.currentTarget.value})}/></label>
    <label className="stack">Уровень тарифа<select className="field" value={site.tier} disabled={busy||disabled} onChange={e=>edit({tier:e.currentTarget.value as Site['tier']})}>
      <option value="eco">Эконом</option><option value="comfort">Комфорт</option><option value="pro">Профессиональный</option>
    </select></label>
    <p className="note">Для других регионов требуется индивидуальное согласование; тариф СПб не применяется автоматически.</p>
    <button className="btn" type="button" disabled={busy||disabled||!online||expired||site.address.trim().length<3} onClick={()=>void send(false)}>{busy?'Проверяем…':'Получить расчёт'}</button>
    {error&&<p role="alert">{error}</p>}
    {!online&&<p role="status">Нет сети</p>}
    {quote&&<div className="stack">
      <span>{quote.snapshot.tariff.night?'Ночной тариф':'Дневной тариф'}</span>
      <span>Выезд: {rub(quote.snapshot.tariff.callOut)}</span>
      <span>Сервисный сбор: {rub(quote.snapshot.clientFee)}</span>
      <b>Выезд со сбором: {rub(quote.snapshot.callOutWithFee)}</b>
      {quote.snapshot.tariff.hour!==null&&<span>Ориентир за час работы: {rub(quote.snapshot.tariff.hour)} (не включён в сумму выезда)</span>}
      {quote.acknowledged?<p role="status">Ознакомление с расчётом подтверждено. Брони, заказа и оплаты нет.</p>:<button className="btn ghost" type="button" disabled={busy||disabled||!online||expired} onClick={()=>void send(true)}>Ознакомился с расчётом</button>}
      <p className="note">При изменении времени, адреса или тарифов потребуется новый расчёт. Ознакомление не является согласием на списание.</p>
    </div>}
  </section>;
}
