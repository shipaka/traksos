import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {SERVICES} from '../dict.ts';
const base='/api/admin/commission-local-preview';
const zones={spb:['spb'],lo:['kad30','gat','tos','vyb','lug','kir','ust']} as const;
const services=['electric','air','autonomy','tyre','hydraulics','diag','tow'];
type Draft={service:string;region:'spb'|'lo';zone:string;fromMs:number;untilMs:number;hours:{fromHour:number;untilHour:number}|null;workerRateBps:number;reason:string};
type Preview={status:'unknown';reason:string}|{status:'preview';windows:{fromMs:number;untilMs:number}[];eligibleMinutes:number;conflicts:string[];review:string};
const time=(n:number)=>new Date(n).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
const local=(n:number)=>new Date(n+3*3600000).toISOString().slice(0,16);
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
function decode(x:unknown,d:Draft):Preview{
  if(!object(x)||x.activationSupported!==false||x.rateApplied!==false||x.existingOrdersChanged!==false||x.clientFeeChanged!==false||
    x.timezone!=='Europe/Moscow'||typeof x.asOf!=='string'||!Number.isFinite(Date.parse(x.asOf)))throw Error('Invalid preview');
  if(x.status==='unknown'&&typeof x.reason==='string')return {status:'unknown',reason:x.reason};
  if(x.status!=='preview'||!object(x.scope)||x.scope.service!==d.service||x.scope.region!==d.region||x.scope.zone!==d.zone||
    x.fromMs!==d.fromMs||x.untilMs!==d.untilMs||x.workerRateBps!==d.workerRateBps||
    JSON.stringify(x.hours)!==JSON.stringify(d.hours)||!Array.isArray(x.windows)||x.windows.length>32||
    !Array.isArray(x.conflicts)||x.conflicts.length>1000||!x.conflicts.every(v=>typeof v==='string')||
    new Set(x.conflicts).size!==x.conflicts.length||typeof x.eligibleMinutes!=='number'||!Number.isFinite(x.eligibleMinutes)||
    x.standardTermsAfterWindow!=='existing_order_creation_policy')throw Error('Invalid preview scope');
  let previous=d.fromMs,total=0;
  const windows=x.windows.map((w:unknown)=>{
    if(!object(w)||typeof w.fromMs!=='number'||typeof w.untilMs!=='number'||!Number.isSafeInteger(w.fromMs)||
      !Number.isSafeInteger(w.untilMs)||w.fromMs<previous||w.untilMs<=w.fromMs||w.untilMs>d.untilMs)throw Error('Invalid window');
    previous=w.untilMs;total+=(w.untilMs-w.fromMs)/60000;
    return {fromMs:w.fromMs,untilMs:w.untilMs};
  });
  const review=!windows.length?'empty_window':x.conflicts.length?'existing_campaign_conflict':'no_observed_conflict';
  if(x.review!==review||x.eligibleMinutes!==total)throw Error('Invalid preview totals');
  return {status:'preview',windows,eligibleMinutes:total,conflicts:x.conflicts as string[],review};
}
export function LocalCommissionPreviewCard(){
  const token=getToken();if(!token)return null;
  return <Card key={token} token={token}/>;
}
function Card({token}:{token:string}){
  const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [service,setService]=useState(''),[region,setRegion]=useState<'spb'|'lo'>('spb'),[zone,setZone]=useState('spb');
  const [from,setFrom]=useState(()=>local(Date.now()+3600000)),[until,setUntil]=useState(()=>local(Date.now()+86400000));
  const [allDay,setAllDay]=useState(false),[hourFrom,setHourFrom]=useState('22'),[hourUntil,setHourUntil]=useState('6');
  const [rate,setRate]=useState('0'),[reason,setReason]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
  const mounted=useRef(false),epoch=useRef(0),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){++epoch.current;flight.current=false;setAvailable(false);setBusy(false);setPreview(null);setError('');setReason('');}
    function check(){invalidate();const n=epoch.current;if(!current(n))return;
      void get<{available:boolean}>(base+'/availability').then(r=>{if(current(n)&&r?.available===true)setAvailable(true);}).catch(()=>{});}
    check();document.addEventListener('visibilitychange',check);
    for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,invalidate);
    return ()=>{mounted.current=false;++epoch.current;flight.current=false;document.removeEventListener('visibilitychange',check);
      for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,invalidate);};
  },[token]);
  const clear=()=>{setPreview(null);setError('');};
  async function load(){
    const n=epoch.current;if(!available||flight.current||!current(n))return;
    clear();
    const a=Date.parse(from+':00+03:00'),b=Date.parse(until+':00+03:00'),raw=rate.trim().replace(',','.');
    if(!services.includes(service)||!Number.isFinite(a)||!Number.isFinite(b)||a<Date.now()||b<=a||b-a>31*86400000||
      !/^\d(?:\.\d{1,2})?$/.test(raw)||Number(raw)>5||(!allDay&&hourFrom===hourUntil)||reason.trim().length<10){
      setError('Проверьте услугу, будущий период до 31 дня, часы, ставку 0–5% и причину.');return;}
    const d:Draft={service,region,zone,fromMs:a,untilMs:b,hours:allDay?null:{fromHour:Number(hourFrom),untilHour:Number(hourUntil)},
      workerRateBps:Math.round(Number(raw)*100),reason:reason.trim()};
    flight.current=true;setBusy(true);
    try{const p=decode(await post<unknown>(base,d),d);if(current(n))setPreview(p);}
    catch{if(current(n))setError('Предпросмотр недоступен. Ставка не изменена.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!available||getToken()!==token)return null;
  return <section className="card stack">
    <b>Планирование локальной комиссии</b>
    <div className="note">Только предварительная проверка. Не создаёт и не включает акцию. Клиентский сбор и существующие заявки не изменяются.</div>
    <fieldset className="stack" disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
      <label className="stack">Услуга<select className="field" value={service} onChange={e=>{setService(e.target.value);clear();}}>
        <option value="">Выберите</option>{services.map(s=><option key={s} value={s}>{SERVICES[s]?.name??s}</option>)}</select></label>
      <label className="stack">Регион<select className="field" value={region} onChange={e=>{const r=e.target.value as 'spb'|'lo';setRegion(r);setZone(zones[r][0]);clear();}}>
        <option value="spb">Санкт-Петербург</option><option value="lo">Ленинградская область</option></select></label>
      <label className="stack">Зона<select className="field" value={zone} onChange={e=>{setZone(e.target.value);clear();}}>
        {zones[region].map(s=><option key={s} value={s}>{s}</option>)}</select></label>
      <label className="stack">Начало (МСК)<input type="datetime-local" className="field" value={from} onChange={e=>{setFrom(e.target.value);clear();}}/></label>
      <label className="stack">Окончание (МСК, не включается)<input type="datetime-local" className="field" value={until} onChange={e=>{setUntil(e.target.value);clear();}}/></label>
      <label><input type="checkbox" checked={allDay} onChange={e=>{setAllDay(e.target.checked);clear();}}/> Весь день</label>
      {!allDay&&<div className="grid2">
        <label className="stack">Час начала (МСК)<select className="field" value={hourFrom} onChange={e=>{setHourFrom(e.target.value);clear();}}>
          {Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label>
        <label className="stack">Час окончания (МСК)<select className="field" value={hourUntil} onChange={e=>{setHourUntil(e.target.value);clear();}}>
          {Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label>
      </div>}
      <label className="stack">Комиссия исполнителя, %<input className="field" inputMode="decimal" value={rate} onChange={e=>{setRate(e.target.value);clear();}}/></label>
      <label className="stack">Причина (10–500 символов)<textarea className="field" rows={2} maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);clear();}}/></label>
      <button type="button" className="btn ghost" onClick={()=>void load()}>Проверить интервалы и пересечения</button>
    </fieldset>
    {busy&&<div role="status" className="note">Проверка…</div>}
    {error&&<div role="alert" className="banner warn">{error}</div>}
    {preview?.status==='unknown'&&<div className="banner warn">Нет достоверного списка действующих акций. Предпросмотр не подтверждён.</div>}
    {preview?.status==='preview'&&<>
      <div className="note">{preview.review==='empty_window'?'Нет подходящих интервалов.':preview.conflicts.length?'Есть пересечения с действующими общими акциями: '+preview.conflicts.length:'На момент проверки пересечений не обнаружено. Это не резервирование.'}</div>
      <div className="sum"><span>Минут действия по проекту</span><b>{preview.eligibleMinutes}</b></div>
      <details><summary>Интервалы ({preview.windows.length})</summary>{preview.windows.map(w=><div key={w.fromMs} className="note">{time(w.fromMs)} — {time(w.untilMs)}</div>)}</details>
      <div className="note">Активация локального тарифа не подключена. Действующие комиссии и общий порядок расчётов остаются прежними.</div>
    </>}
  </section>;
}
