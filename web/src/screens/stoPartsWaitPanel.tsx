import {useEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeWait,forecastIso,reasons,type Reason,type Side,type WaitView} from './stoPartsWaitView.ts';
const fmt=(v:string)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const elapsed=(ms:number)=>{const m=Math.floor(ms/60000);return m<1?'менее минуты':Math.floor(m/60)+' ч '+m%60+' мин';};
export function StoPartsWaitPanel({bookingId,side,status}:{bookingId:string;side:Side;status:string}){
  const {me}=useMe();
  if(!me||!getToken()||(side==='station'?!me.roles.includes('service'):!me.roles.includes('client')||!!me.owner_id))return null;
  return <WaitBody key={me.id+':'+bookingId+':'+side+':'+status} bookingId={bookingId} side={side}/>;
}
function WaitBody({bookingId,side}:{bookingId:string;side:Side}){
  const [data,setData]=useState<WaitView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [reason,setReason]=useState<Reason>('unknown'),[forecast,setForecast]=useState('');
  const epoch=useRef(0),working=useRef(false),token=getToken();
  const pending=useRef<{intervalId:string;requestId:string;expectedRevision:number;reason:Reason;forecastAt:string|null}|null>(null);
  const path='/api/sto-parts-wait/'+encodeURIComponent(bookingId)+'/'+side;
  const valid=(n:number)=>epoch.current===n&&!!token&&token===getToken()&&!document.hidden;
  async function load(n:number){
    try{
      const result=decodeWait(await get<unknown>(path),bookingId,side);
      if(!valid(n))return;
      setData(result);setError('');
      const d=result.items.find(i=>i.id===result.currentIntervalId)?.details;
      setReason(d?.reason??'unknown');
      setForecast(d?.forecastAt?new Date(Date.parse(d.forecastAt)+10800000).toISOString().slice(0,16):'');
    }catch{if(valid(n)){setData(null);setError('Сведения недоступны. Обновите карточку.');}}
  }
  function refresh(){
    if(working.current)return;
    const n=++epoch.current;setData(null);setError('');
    if(!document.hidden)void load(n);
  }
  useEffect(()=>{
    function reset(){
      ++epoch.current;setData(null);setError('');setBusy(false);working.current=false;pending.current=null;
      if(!document.hidden&&token===getToken())void load(epoch.current);
    }
    reset();
    document.addEventListener('visibilitychange',reset);
    window.addEventListener('traksos-auth-external-change',reset);
    window.addEventListener('traksos-auth-expired',reset);
    return ()=>{++epoch.current;document.removeEventListener('visibilitychange',reset);window.removeEventListener('traksos-auth-external-change',reset);window.removeEventListener('traksos-auth-expired',reset);};
  },[bookingId,side,token]);
  async function save(){
    const i=data?.items.find(i=>i.id===data.currentIntervalId);
    if(side!=='station'||!i||working.current||token!==getToken()||document.hidden)return;
    let f:string|null;
    try{f=forecastIso(forecast);}catch{setError('Проверьте дату и время по Москве.');return;}
    const revision=i.details?.revision??0;
    const old=pending.current;
    const same=old&&old.intervalId===i.id&&old.expectedRevision===revision&&old.reason===reason&&old.forecastAt===f;
    let payload:NonNullable<typeof pending.current>;
    try{payload=same?old:{intervalId:i.id,requestId:crypto.randomUUID(),expectedRevision:revision,reason,forecastAt:f};}
    catch{setError('Безопасное сохранение недоступно.');return;}
    pending.current=payload;working.current=true;setBusy(true);setError('');
    const n=++epoch.current;
    try{
      await post(path,payload);
      if(valid(n)){pending.current=null;setData(null);await load(n);}
    }catch{
      if(valid(n)){setData(null);await load(n);if(valid(n))setError('Сохранение не подтверждено. Проверьте обновлённые сведения перед повтором.');}
    }finally{if(valid(n)){working.current=false;setBusy(false);}}
  }
  if(!token||token!==getToken()||document.hidden)return null;
  const current=data?.items.find(i=>i.id===data.currentIntervalId);
  return <section className="card stack" aria-label="Ожидание запчастей">
    <b>Ожидание запчастей</b>
    <button className="btn ghost small" disabled={busy} onClick={refresh}>Обновить</button>
    {error&&<span className="note" role="alert">{error}</span>}
    {!data&&!error&&<span className="note">Загрузка сведений…</span>}
    {data&&<>
      <span className="note">{data.state==='unknown'?'СТО ждёт запчасть. Начало ожидания не зафиксировано.':data.state==='recorded'?'Ожидание продолжается.':'Активного ожидания нет.'}</span>
      {data.items.map(i=><div key={i.id} className="stack">
        <span>{fmt(i.startedAt)} — {i.endedAt?fmt(i.endedAt):'продолжается'} (МСК)</span>
        <span className="note">Учтено: {elapsed(i.duration)} · {i.details?reasons[i.details.reason]:'Причина не уточнена'}</span>
        <span className="note">{i.details?.forecastAt?'Прогноз СТО: '+fmt(i.details.forecastAt)+' МСК':'Прогноз не указан'}</span>
      </div>)}
      {data.truncated&&<span className="note">Показаны последние 100 интервалов.</span>}
      <span className="note">Учтены только зафиксированные интервалы. Прогноз не гарантирует срок поставки.</span>
      {side==='station'&&current&&<div className="stack">
        <label>Причина<select className="field" disabled={busy} value={reason} onChange={e=>setReason(e.target.value as Reason)}>{Object.entries(reasons).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
        <label>Прогноз поступления (МСК, необязательно)<input className="field" type="datetime-local" disabled={busy} value={forecast} onChange={e=>setForecast(e.target.value)}/></label>
        <button className="btn" disabled={busy} onClick={save}>Сохранить сведения</button>
      </div>}
    </>}
  </section>;
}
