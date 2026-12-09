import {useEffect,useRef,useState} from 'react';
import {get,post} from '../api.ts';
import {checkQuote,zones,type Site,type Quote} from './plannedVisitEstimateValidation.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
import {checkShared,checkScope} from './plannedVisitScopeValidation.ts';
const root='/api/planned-visits/negotiations';
const rub=(v:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(v/100);
export function PlannedVisitEstimatePanel({row,disabled,onShared}:{row:Negotiation;disabled:boolean;onShared:()=>void}){
  const [site,setSite]=useState<Site>({regionId:'spb',zoneId:'spb',address:'',tier:'eco'});
  const [quote,setQuote]=useState<Quote|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [description,setDescription]=useState(''),[shareConfirmed,setShareConfirmed]=useState(false);
  const [staleQuote,setStaleQuote]=useState(false),[ackUncertain,setAckUncertain]=useState(false);
  const [pendingShare,setPendingShare]=useState<{quote:Quote;task:string}|null>(null);
  const [shareRetryAllowed,setShareRetryAllowed]=useState(false);
  const [opened,setOpened]=useState(false),[online,setOnline]=useState(()=>navigator.onLine);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{alive.current=false;window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  const expired=Date.parse(row.startsAt)<=Date.now();
  function edit(patch:Partial<Site>){if(pendingShare||ackUncertain)return;setSite(s=>({...s,...patch}));setQuote(null);setStaleQuote(false);setShareConfirmed(false);setError('');}
  async function send(ack:boolean){
    if(lock.current||disabled||pendingShare||!navigator.onLine||Date.parse(row.startsAt)<=Date.now()||site.address.trim().length<3||(ack&&(!quote||staleQuote))||(!ack&&ackUncertain))return;
    const exact={...site,address:site.address.trim()},prior=ack?quote!:undefined;
    lock.current=true;setBusy(true);setError('');
    if(!ack){setStaleQuote(!!quote);setShareConfirmed(false);}
    try{
      const data=await post(root+'/'+encodeURIComponent(row.id)+'/estimate'+(ack?'/acknowledge':''),ack?{version:row.version,quoteId:prior!.quoteId}:{version:row.version,site:exact});
      const result=checkQuote(data,row,exact,prior);
      if(alive.current){setQuote(result);setStaleQuote(false);setAckUncertain(false);}
    }catch(e){if(alive.current){setError(ack?'Ознакомление не подтверждено. Можно проверить только тот же расчёт: повтор использует прежний quoteId.':e instanceof Error?e.message:'Расчёт не подтверждён');if(ack)setAckUncertain(true);else setStaleQuote(!!quote);}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function reconcileShare(exact:{quote:Quote;task:string}){
    setShareRetryAllowed(false);
    try{
      const data=await get(root+'/'+encodeURIComponent(row.id)+'/scope?version='+row.version);
      if(!alive.current)return;
      const scope=checkScope(data,row);
      if(scope.kind==='planned_scope_empty'){
        setShareRetryAllowed(true);setError('Свежая проверка: условий пока нет. Можно вручную повторить только тот же запрос.');
      }else{
        checkShared(scope,row,exact.quote,exact.task);
        setPendingShare(null);setError('');onShared();
      }
    }catch{if(alive.current)setError('Исход передачи не установлен или условия отличаются. Сверка не подтвердила запись. Повторная отправка заблокирована.');}
  }
  async function verifyShare(){
    if(lock.current||disabled||!pendingShare||!navigator.onLine)return;
    lock.current=true;setBusy(true);
    try{await reconcileShare(pendingShare);}finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function share(){
    if(lock.current||disabled||!navigator.onLine||staleQuote||ackUncertain||Date.parse(row.startsAt)<=Date.now())return;
    if(pendingShare&&!shareRetryAllowed)return;
    if(!pendingShare&&(!quote?.acknowledged||!shareConfirmed||description.trim().length<5))return;
    const exact=pendingShare??{quote:quote!,task:description.trim()};
    lock.current=true;setBusy(true);setError('');setPendingShare(exact);setShareRetryAllowed(false);
    try{
      checkShared(await post(root+'/'+encodeURIComponent(row.id)+'/scope',{version:row.version,quoteId:exact.quote.quoteId,description:exact.task}),row,exact.quote,exact.task);
      if(alive.current){setPendingShare(null);onShared();}
    }catch{if(alive.current){setError('Передача условий не подтверждена. Проверяем состояние без повторной записи.');await reconcileShare(exact);}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  if(row.side!=='owner'||row.status!=='selected')return null;
  const formLocked=busy||disabled||!!pendingShare||ackUncertain;
  if(!opened)return <button type="button" className="btn ghost small" disabled={disabled||expired} onClick={()=>setOpened(true)}>Рассчитать стоимость выезда</button>;
  return <section className="stack card" aria-label="Предварительная стоимость">
    <h3>Предварительная стоимость</h3>
    <p className="note">Расчёт по действующим тарифам на предложенное время (МСК), не цена конкретного мастера. Не включает фактическую работу, ожидание и запчасти. Адрес сохраняется в расчёте владельца. Он передаётся мастеру только по отдельному действию ниже.</p>
    <label className="stack">Регион<select className="field" disabled={formLocked} value={site.regionId} onChange={e=>{const regionId=e.currentTarget.value as Site['regionId'];edit({regionId,zoneId:zones[regionId][0][0]});}}>
      <option value="spb">Санкт-Петербург</option><option value="lo">Ленинградская область</option>
    </select></label>
    <label className="stack">Тарифная зона<select className="field" disabled={formLocked} value={site.zoneId} onChange={e=>edit({zoneId:e.currentTarget.value})}>{zones[site.regionId].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <label className="stack">Адрес выезда<input className="field" value={site.address} maxLength={500} disabled={formLocked} placeholder="Город, улица, номер дома" onChange={e=>edit({address:e.currentTarget.value})}/></label>
    <label className="stack">Уровень тарифа<select className="field" value={site.tier} disabled={formLocked} onChange={e=>edit({tier:e.currentTarget.value as Site['tier']})}>
      <option value="eco">Эконом</option><option value="comfort">Комфорт</option><option value="pro">Профессиональный</option>
    </select></label>
    <p className="note">Для других регионов требуется индивидуальное согласование; тариф СПб не применяется автоматически.</p>
    <button className="btn" type="button" disabled={formLocked||!online||expired||site.address.trim().length<3} onClick={()=>void send(false)}>{busy?'Проверяем…':'Получить расчёт'}</button>
    {error&&<p role="alert">{error}</p>}
    {!online&&<p role="status">Нет сети</p>}
    {pendingShare&&<div className="stack"><p role="status">Передача условий требует сверки. Черновик зафиксирован.</p><button className="btn ghost small" type="button" disabled={busy||disabled||!online} onClick={()=>void verifyShare()}>Проверить передачу без повтора</button>{shareRetryAllowed&&<button className="btn" type="button" disabled={busy||disabled||!online||expired} onClick={()=>void share()}>Повторить тот же запрос передачи</button>}</div>}
    {quote&&<div className="stack">
      {staleQuote&&<p role="status" className="banner warn">Предыдущий расчёт устарел. До успешного обновления его нельзя подтверждать или передавать.</p>}
      <span>{quote.snapshot.tariff.night?'Ночной тариф':'Дневной тариф'}</span>
      <span>Выезд: {rub(quote.snapshot.tariff.callOut)}</span>
      <span>Сервисный сбор: {rub(quote.snapshot.clientFee)}</span>
      <b>Выезд со сбором: {rub(quote.snapshot.callOutWithFee)}</b>
      {quote.snapshot.tariff.hour!==null&&<span>Ориентир за час работы: {rub(quote.snapshot.tariff.hour)} (не включён в сумму выезда)</span>}
      {quote.acknowledged&&!staleQuote?<p role="status">Ознакомление с расчётом подтверждено. Брони, заказа и оплаты нет.</p>:<button className="btn ghost" type="button" disabled={busy||disabled||!online||expired||staleQuote||!!pendingShare} onClick={()=>void send(true)}>{ackUncertain?'Повторить ознакомление с тем же расчётом':'Ознакомился с расчётом'}</button>}
      {ackUncertain&&<p className="note">Расчёт №{quote.quoteId}. Повтор не создаёт новый расчёт; отдельного чтения статуса ознакомления пока нет.</p>}
      {ackUncertain&&<button type="button" className="btn ghost small" disabled={busy||disabled} onClick={()=>{if(window.confirm('Отказаться от проверки этого расчёта? Ознакомление могло быть сохранено, но условия мастеру не переданы.')){setAckUncertain(false);setStaleQuote(true);setError('Получите новый расчёт перед передачей условий.');}}}>Отказаться от проверки и пересчитать</button>}
      <p className="note">При изменении времени, адреса или тарифов потребуется новый расчёт. Ознакомление не является согласием на списание.</p>
      {quote.acknowledged&&!staleQuote&&<>
        <label className="stack">Описание работ<textarea className="field" rows={3} maxLength={1000} value={description} disabled={formLocked} onChange={e=>{setDescription(e.currentTarget.value);setShareConfirmed(false);}}/></label>
        <label><input type="checkbox" checked={shareConfirmed} disabled={formLocked} onChange={e=>setShareConfirmed(e.currentTarget.checked)}/> Передать выбранному мастеру адрес, описание и полный расчёт, включая сервисный сбор</label>
        <button className="btn" type="button" disabled={formLocked||!online||expired||!shareConfirmed||description.trim().length<5} onClick={()=>void share()}>Передать условия мастеру</button>
        <p className="note">После передачи изменение условий требует новой версии предложения. Это ещё не заказ и не бронирование.</p>
      </>}
    </div>}
  </section>;
}
