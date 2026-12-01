import {useEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeNight,localMoscowMs,nightActions,type NightView} from './stoNightAgreementView.ts';
type Party='station'|'customer';
const labels={pending:'Ожидает подтверждения',confirmed:'Согласовано обеими сторонами',expired:'Срок подтверждения истёк',withdrawn:'Соглашение отозвано',stale:'Требуется пересогласование',elapsed:'Интервал завершился'};
const fmt=(ms:number)=>new Date(ms).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const hm=(m:number)=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export function StoNightAgreementPanel({bookingId,party,status}:{bookingId:string;party:Party;status:string}){
  const {me}=useMe();
  if(!me||!getToken()||(party==='station'?!me.roles.includes('service'):!me.roles.some(r=>r==='client'||r==='driver')))return null;
  return <Body key={me.id+':'+bookingId+':'+party+':'+status} bookingId={bookingId} party={party}/>;
}
function Body({bookingId,party}:{bookingId:string;party:Party}){
  const [data,setData]=useState<NightView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [start,setStart]=useState(''),[end,setEnd]=useState(''),[expiry,setExpiry]=useState('');
  const epoch=useRef(0),working=useRef(false),token=getToken();
  const path='/api/bookings/'+encodeURIComponent(bookingId)+'/night-agreement';
  const valid=(n:number)=>n===epoch.current&&!!token&&token===getToken()&&!document.hidden;
  async function load(n:number){
    try{const x=decodeNight(await get<unknown>(path),bookingId,party);if(valid(n)){setData(x);setError('');}}
    catch{if(valid(n)){setData(null);setError('Согласование недоступно. Обновите карточку.');}}
  }
  function refresh(){if(working.current)return;setData(null);setError('');void load(++epoch.current);}
  useEffect(()=>{
    function reset(){
      ++epoch.current;setData(null);setError('');setBusy(false);working.current=false;
      setStart('');setEnd('');setExpiry('');
      if(!document.hidden&&token===getToken())void load(epoch.current);
    }
    reset();document.addEventListener('visibilitychange',reset);
    window.addEventListener('traksos-auth-external-change',reset);window.addEventListener('traksos-auth-expired',reset);
    return ()=>{++epoch.current;document.removeEventListener('visibilitychange',reset);window.removeEventListener('traksos-auth-external-change',reset);window.removeEventListener('traksos-auth-expired',reset);};
  },[bookingId,party,token]);
  async function action(kind:'propose'|'accept'|'withdraw'){
    if(!data||working.current||!nightActions(data)[kind]||token!==getToken()||document.hidden)return;
    const binding={expectedRevision:data.latestRevision,expectedBookingRevision:data.binding.bookingRevision,expectedScheduleRevision:data.binding.scheduleRevision};
    let body:unknown={...binding,kind};
    if(kind==='propose'){
      try{
        const a=localMoscowMs(start),b=localMoscowMs(end),e=localMoscowMs(expiry);
        if(b<=a||e<=data.observedAtMs||e>a)throw Error();
        body={...binding,kind,startLocal:start,endLocal:end,expiresMs:e};
      }catch{setError('Укажите корректные даты начала, окончания и срока подтверждения по Москве.');return;}
    }
    working.current=true;setBusy(true);setError('');const n=++epoch.current;
    try{await post(path,body);if(valid(n)){setStart('');setEnd('');setExpiry('');setData(null);await load(n);}}
    catch{if(valid(n)){setData(null);await load(n);if(valid(n))setError('Действие не подтверждено. Проверьте обновлённое согласование перед повтором.');}}
    finally{if(valid(n)){working.current=false;setBusy(false);}}
  }
  if(!token||token!==getToken()||document.hidden)return null;
  const actions=data?nightActions(data):null;
  return <section className="card stack" aria-label="Ночной приём по согласованию">
    <b>Ночной приём по согласованию</b>
    <button className="btn ghost small" disabled={busy} onClick={refresh}>Обновить</button>
    {error&&<span className="note" role="alert">{error}</span>}
    {!data&&!error&&<span className="note">Загрузка…</span>}
    {data&&<>
      <span>{data.state?labels[data.state]:'Предложений пока нет'}</span>
      {data.agreement&&<dl className="kv">
        <dt>Интервал (МСК)</dt><dd>{fmt(data.agreement.startMs)} — {fmt(data.agreement.endMs)}</dd>
        <dt>Предложил</dt><dd>{data.agreement.proposedBy==='station'?'СТО':'Клиент'}</dd>
        <dt>Подтвердить до</dt><dd>{fmt(data.agreement.expiresMs)} МСК</dd>
      </dl>}
      <span className="note">Согласование не резервирует пост или мастера, не меняет график СТО, стоимость и статус записи.</span>
      {actions?.accept&&<button className="btn" disabled={busy} onClick={()=>action('accept')}>Подтвердить предложенный интервал</button>}
      {actions?.withdraw&&<button className="btn ghost" disabled={busy} onClick={()=>action('withdraw')}>Отозвать согласование (не отменяет заявку)</button>}
      {actions?.propose&&<div className="stack">
        <span className="note">Допустимое ночное окно {hm(data.policy.startMinute)}–{hm(data.policy.endMinute)} МСК, до {data.policy.maxDurationMinutes} мин. на интервал.</span>
        <label>Начало (МСК)<input className="field" type="datetime-local" value={start} disabled={busy} onChange={e=>setStart(e.target.value)}/></label>
        <label>Окончание (МСК)<input className="field" type="datetime-local" value={end} disabled={busy} onChange={e=>setEnd(e.target.value)}/></label>
        <label>Подтвердить до (МСК)<input className="field" type="datetime-local" value={expiry} disabled={busy} onChange={e=>setExpiry(e.target.value)}/></label>
        <button className="btn" disabled={busy||!start||!end||!expiry} onClick={()=>action('propose')}>Предложить интервал</button>
      </div>}
    </>}
  </section>;
}
