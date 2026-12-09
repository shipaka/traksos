import {useEffect,useRef,useState} from 'react';
import {get,post} from '../api.ts';
import {checkQuote,zones,type Site,type Quote} from './plannedVisitEstimateValidation.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
import {checkScope,checkShared} from './plannedVisitScopeValidation.ts';
const root='/api/planned-visits/negotiations';
const rub=(v:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(v/100);
export function PlannedVisitEstimatePanel({row,disabled,onShared}:{row:Negotiation;disabled:boolean;onShared:()=>void}){
  const [site,setSite]=useState<Site>({regionId:'spb',zoneId:'spb',address:'',tier:'eco'});
  const [quote,setQuote]=useState<Quote|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [staleQuote,setStaleQuote]=useState(false),[ackPending,setAckPending]=useState(false),[sharePending,setSharePending]=useState(false),[notice,setNotice]=useState('');
  const [description,setDescription]=useState(''),[shareConfirmed,setShareConfirmed]=useState(false);
  const [opened,setOpened]=useState(false),[online,setOnline]=useState(()=>navigator.onLine);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{alive.current=false;window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  const expired=Date.parse(row.startsAt)<=Date.now();
  function edit(patch:Partial<Site>){setSite(s=>({...s,...patch}));setQuote(null);setStaleQuote(false);setAckPending(false);setShareConfirmed(false);setNotice('');setError('');}
  async function send(ack:boolean){
    if(lock.current||disabled||!navigator.onLine||Date.parse(row.startsAt)<=Date.now()||site.address.trim().length<3||sharePending||(ack&&(!quote||staleQuote))||(!ack&&ackPending))return;
    const exact={...site,address:site.address.trim()},prior=ack?quote!:undefined;
    lock.current=true;setBusy(true);setError('');
    if(!ack){setStaleQuote(true);setShareConfirmed(false);}else setAckPending(true);
    try{
      const data=await post(root+'/'+encodeURIComponent(row.id)+'/estimate'+(ack?'/acknowledge':''),ack?{version:row.version,quoteId:prior!.quoteId}:{version:row.version,site:exact});
      const result=checkQuote(data,row,exact,prior);
      if(alive.current){setQuote(result);setStaleQuote(false);setAckPending(false);setNotice('');}
    }catch(e){if(alive.current){setError(e instanceof Error?e.message:'Расчёт не подтверждён');if(ack)setNotice('Ознакомление не подтверждено. Проверьте тот же расчёт; новый не создаётся.');else setNotice('Предыдущий расчёт устарел. Получите актуальный перед подтверждением.');}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function reconcile(exact:Quote,task:string){
    const path=root+'/'+encodeURIComponent(row.id)+'/scope?version='+row.version;
    try{const current=checkScope(await get(path),row);if(!alive.current)return;
      if(current.kind==='planned_scope_empty'){setSharePending(false);setNotice('Переданные условия не найдены в актуальном чтении. Можно повторить тот же запрос.');return;}
      checkShared(current,row,exact,task);setSharePending(false);setError('');setNotice('Условия найдены на сервере.');onShared();
    }catch{if(alive.current){setNotice('Результат передачи не установлен. Повторите проверку, не отправляя условия заново.');}}
  }
  async function checkShare(){if(lock.current||disabled||!navigator.onLine||!quote||!sharePending)return;
    lock.current=true;setBusy(true);try{await reconcile(quote,description.trim());}finally{lock.current=false;if(alive.current)setBusy(false);}}
  async function share(){
    if(lock.current||disabled||!navigator.onLine||staleQuote||ackPending||sharePending||!quote?.acknowledged||!shareConfirmed||description.trim().length<5||Date.parse(row.startsAt)<=Date.now())return;
    const exact=quote,task=description.trim();lock.current=true;setBusy(true);setError('');setNotice('');setSharePending(true);
    try{
      checkShared(await post(root+'/'+encodeURIComponent(row.id)+'/scope',{version:row.version,quoteId:exact.quoteId,description:task}),row,exact,task);
      if(alive.current){setSharePending(false);onShared();}
    }catch(e){if(alive.current){setError(e instanceof Error?e.message:'Передача условий не подтверждена.');await reconcile(exact,task);}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  if(row.side!=='owner'||row.status!=='selected')return null;
  if(!opened)return <button type="button" className="btn ghost small" disabled={disabled||expired} onClick={()=>setOpened(true)}>Рассчитать стоимость выезда</button>;
  return <section className="stack card" aria-label="Предварительная стоимость">
    <h3>Предварительная стоимость</h3>
    <p className="note">Расчёт по действующим тарифам на предложенное время (МСК), не цена конкретного мастера. Не включает фактическую работу, ожидание и запчасти. Адрес сохраняется в расчёте владельца. Он передаётся мастеру только по отдельному действию ниже.</p>
    <label className="stack">Регион<select className="field" disabled={busy||disabled||ackPending||sharePending} value={site.regionId} onChange={e=>{const regionId=e.currentTarget.value as Site['regionId'];edit({regionId,zoneId:zones[regionId][0][0]});}}>
      <option value="spb">Санкт-Петербург</option><option value="lo">Ленинградская область</option>
    </select></label>
    <label className="stack">Тарифная зона<select className="field" disabled={busy||disabled||ackPending||sharePending} value={site.zoneId} onChange={e=>edit({zoneId:e.currentTarget.value})}>{zones[site.regionId].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label className="stack">Адрес выезда<input className="field" value={site.address} maxLength={500} disabled={busy||disabled||ackPending||sharePending} placeholder="Город, улица, номер дома" onChange={e=>edit({address:e.currentTarget.value})}/></label>
    <label className="stack">Уровень тарифа<select className="field" value={site.tier} disabled={busy||disabled||ackPending||sharePending} onChange={e=>edit({tier:e.currentTarget.value as Site['tier']})}>
      <option value="eco">Эконом</option><option value="comfort">Комфорт</option><option value="pro">Профессиональный</option>
    </select></label>
    <p className="note">Для других регионов требуется индивидуальное согласование; тариф СПб не применяется автоматически.</p>
    <button className="btn" type="button" disabled={busy||disabled||!online||expired||ackPending||sharePending||site.address.trim().length<3} onClick={()=>void send(false)}>{busy?'Проверяем…':'Получить расчёт'}</button>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {!online&&<p role="status">Нет сети</p>}
    {quote&&<div className="stack">{staleQuote&&<p role="status">Последний расчёт (устарел, не для подтверждения).</p>}
      <span>{quote.snapshot.tariff.night?'Ночной тариф':'Дневной тариф'}</span>
      <span>Выезд: {rub(quote.snapshot.tariff.callOut)}</span>
      <span>Сервисный сбор: {rub(quote.snapshot.clientFee)}</span>
      <b>Выезд со сбором: {rub(quote.snapshot.callOutWithFee)}</b>
      {quote.snapshot.tariff.hour!==null&&<span>Ориентир за час работы: {rub(quote.snapshot.tariff.hour)} (не включён в сумму выезда)</span>}
      {quote.acknowledged&&!staleQuote?<p role="status">Ознакомление с расчётом подтверждено. Брони, заказа и оплаты нет.</p>:<button className="btn ghost" type="button" disabled={busy||disabled||!online||expired||staleQuote||sharePending} onClick={()=>void send(true)}>{ackPending?'Проверить ознакомление с тем же расчётом':'Ознакомился с расчётом'}</button>}
      {ackPending&&<button type="button" className="btn ghost small" disabled={busy||disabled} onClick={()=>{if(window.confirm('Отказаться от проверки этого расчёта? Его ознакомление могло быть сохранено, но условия мастеру не переданы.')){setAckPending(false);setStaleQuote(true);setError('');setNotice('Получите новый расчёт перед передачей условий.');}}}>Отказаться от проверки и пересчитать</button>}
      <p className="note">При изменении времени, адреса или тарифов потребуется новый расчёт. Ознакомление не является согласием на списание.</p>
      {quote.acknowledged&&!staleQuote&&!ackPending&&<>
        <label className="stack">Описание работ<textarea className="field" rows={3} maxLength={1000} value={description} disabled={busy||disabled||ackPending||sharePending} onChange={e=>{setDescription(e.currentTarget.value);setShareConfirmed(false);}}/></label>
        <label><input type="checkbox" checked={shareConfirmed} disabled={busy||disabled||ackPending||sharePending} onChange={e=>setShareConfirmed(e.currentTarget.checked)}/> Передать выбранному мастеру адрес, описание и полный расчёт, включая сервисный сбор</label>
        <button className="btn" type="button" disabled={busy||disabled||!online||expired||sharePending||!shareConfirmed||description.trim().length<5} onClick={()=>void share()}>Передать условия мастеру</button>
        {sharePending&&<button type="button" className="btn ghost" disabled={busy||disabled||!online} onClick={()=>void checkShare()}>Проверить передачу без повтора</button>}
        <p className="note">После передачи изменение условий требует новой версии предложения. Это ещё не заказ и не бронирование.</p>
      </>}
    </div>}
  </section>;
}
