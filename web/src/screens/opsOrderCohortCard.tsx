import {OpsReviewAdvice} from './opsReviewAdvice.tsx';
import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {SERVICES} from '../dict.ts';
const base='/api/admin/demand/cohort';
const reasonLabels={not_connected:'Нет подключённых исполнителей',temporarily_unavailable:'Временно недоступны',
  no_response:'Не ответили',offers_withdrawn:'Предложения отозваны',unknown:'Причина неизвестна'};
type Reason=keyof typeof reasonLabels;
type Counts={total:number;completed:number;currentNoPerformer:number;cancelled:number;other:number;
  hadRecordedAbsence:number;acceptedAfterRecordedAbsence:number;waitingNow:number;dispatched:number;absence:Record<Reason,number>};
type Report={status:'unknown';reason:string}|{status:'observed';summary:Counts;byService:(Counts&{service:string})[];
  byHour:(Counts&{hour:number})[];byZone:(Counts&{service:string;zone:string;night:boolean})[];
  asOf:string;unknownZone:number;unknownService:number;advice?:unknown};
const mskDay=(n:number)=>new Date(n+3*3600000).toISOString().slice(0,10);
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=10000;
function validCounts(x:unknown):x is Counts{
  if(!object(x)||!object(x.absence))return false;
  const keys=['total','completed','currentNoPerformer','cancelled','other','hadRecordedAbsence','acceptedAfterRecordedAbsence','waitingNow','dispatched'] as const;
  if(!keys.every(k=>count(x[k]))||!Object.keys(reasonLabels).every(k=>count((x.absence as Record<string,unknown>)[k])))return false;
  const r=x as unknown as Counts;
  return r.completed+r.currentNoPerformer+r.cancelled+r.other===r.total&&
    Object.keys(reasonLabels).reduce((n,k)=>n+r.absence[k as Reason],0)===r.currentNoPerformer&&
    r.acceptedAfterRecordedAbsence<=r.hadRecordedAbsence&&r.hadRecordedAbsence<=r.total&&
    r.waitingNow<=r.other&&r.dispatched<=r.total;
}
function decode(x:unknown,start:string,end:string,wait:number):Report{
  if(!object(x)||x.timezone!=='Europe/Moscow'||x.waitMinutes!==wait||
    x.from!==new Date(start+'T00:00:00+03:00').toISOString()||x.until!==new Date(end+'T00:00:00+03:00').toISOString()||
    typeof x.asOf!=='string'||!Number.isFinite(Date.parse(x.asOf)))throw Error('Invalid period');
  if(x.status==='unknown'&&typeof x.reason==='string'&&x.summary===null)return {status:'unknown',reason:x.reason};
  if(x.status!=='observed'||x.coverage!=='retained_creation_cohort_current_state'||x.historicalTestProvenanceConfirmed!==false||
    x.regionalShortageConfirmed!==false||x.guestDemandMeasured!==false||x.automaticCampaign!==false||
    !validCounts(x.summary)||!count(x.unknownZone)||!count(x.unknownService)||
    !Array.isArray(x.byService)||x.byService.length>10||!Array.isArray(x.byHour)||x.byHour.length!==24||
    !Array.isArray(x.byZone)||x.byZone.length>180)throw Error('Invalid cohort');
  const services=x.byService as unknown[],hours=x.byHour as unknown[],zones=x.byZone as unknown[];
  if(!services.every(v=>object(v)&&validCounts(v)&&typeof v.service==='string')||
    !hours.every((v,i)=>object(v)&&validCounts(v)&&v.hour===i)||
    !zones.every(v=>object(v)&&validCounts(v)&&typeof v.service==='string'&&typeof v.zone==='string'&&typeof v.night==='boolean'))
    throw Error('Invalid group');
  for(const rows of [services,hours,zones]){
    if(rows.reduce<number>((n,v)=>n+(v as Counts).total,0)!==x.summary.total)throw Error('Inconsistent totals');
  }
  return x as unknown as Report;
}
export function OpsOrderCohortCard(){
  const token=getToken();
  if(!token)return null;
  return <Card key={token} token={token}/>;
}
function Card({token}:{token:string}){
  const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [start,setStart]=useState(()=>mskDay(Date.now()-7*86400000)),[end,setEnd]=useState(()=>mskDay(Date.now()));
  const [wait,setWait]=useState(15),[report,setReport]=useState<Report|null>(null);
  const [view,setView]=useState<'service'|'hour'|'zone'>('service'),[page,setPage]=useState(0);
  const mounted=useRef(false),epoch=useRef(0),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){++epoch.current;flight.current=false;setAvailable(false);setBusy(false);setReport(null);setPage(0);setError('');}
    function check(){invalidate();const n=epoch.current;if(!current(n))return;
      void get<{available:boolean}>(base+'/availability').then(r=>{if(current(n)&&r?.available===true)setAvailable(true);}).catch(()=>{});}
    check();document.addEventListener('visibilitychange',check);
    for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,invalidate);
    return ()=>{mounted.current=false;++epoch.current;flight.current=false;document.removeEventListener('visibilitychange',check);
      for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,invalidate);};
  },[token]);
  async function load(){
    const n=epoch.current;if(!available||flight.current||!current(n))return;
    setReport(null);setError('');setPage(0);
    const a=Date.parse(start+'T00:00:00+03:00'),b=Date.parse(end+'T00:00:00+03:00');
    if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||b-a>30*86400000||b>Date.now()){
      setError('Выберите завершённый период до 30 дней по Москве. Конец не включается.');return;}
    flight.current=true;setBusy(true);
    try{const r=decode(await post<unknown>(base,{startDay:start,endDayExclusive:end,waitMinutes:wait}),start,end,wait);
      if(current(n))setReport(r);}
    catch{if(current(n))setError('Не удалось получить наблюдение заявок.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!available||getToken()!==token)return null;
  const r=report?.status==='observed'?report:null;
  const service=(s:string)=>SERVICES[s]?.name??'Неизвестная услуга';
  const rows=r?(view==='service'?r.byService.map(v=>({label:service(v.service),data:v})):
    view==='hour'?r.byHour.map(v=>({label:String(v.hour).padStart(2,'0')+':00',data:v})):
    r.byZone.map(v=>({label:service(v.service)+' · '+(v.zone==='unknown'?'Неизвестная зона':v.zone)+' · '+(v.night?'Ночь':'День'),data:v}))):[];
  return <section className="card stack">
    <b>Уточнённая аналитика заявок</b>
    <div className="note">Заявки, созданные за период, в текущем состоянии на момент отчёта. Не включает весь спрос посетителей и не доказывает дефицит исполнителей. Историческая очистка тестовых записей не подтверждена.</div>
    <fieldset className="stack" disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
      <label className="stack">Начало (МСК)<input type="date" className="field" value={start} onChange={e=>{setStart(e.target.value);setReport(null);}}/></label>
      <label className="stack">Конец (МСК, не включается)<input type="date" className="field" value={end} onChange={e=>{setEnd(e.target.value);setReport(null);}}/></label>
      <label className="stack">Длительный текущий поиск<select className="field" value={wait} onChange={e=>{setWait(+e.target.value);setReport(null);}}>
        {[5,10,15,30,60,120].map(v=><option key={v} value={v}>{v} мин</option>)}</select></label>
      <button type="button" className="btn ghost" onClick={()=>void load()}>Сформировать отчёт</button>
    </fieldset>
    {busy&&<div className="note" role="status">Загрузка…</div>}
    {error&&<div className="banner warn" role="alert">{error}</div>}
    {report?.status==='unknown'&&<div className="banner warn">{report.reason==='cohort_limit'?'Слишком много заявок. Сократите период.':'Некорректная выборка. Итоги недоступны.'}</div>}
    {r&&<>
      <div className="note">Срез: {new Date(r.asOf).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК. Неизвестная зона: {r.unknownZone}; услуга: {r.unknownService}.</div>
      {([['Создано','total'],['Выполнено','completed'],['Сейчас без исполнителя','currentNoPerformer'],['Отменено','cancelled'],['Другие статусы','other'],['Был зафиксирован отказ поиска','hadRecordedAbsence'],['Позднее зафиксировано принятие','acceptedAfterRecordedAbsence'],['Длительный текущий поиск','waitingNow']] as const).map(([label,key])=><div key={key} className="sum"><span>{label}</span><b>{r.summary[key]}</b></div>)}
      <div className="note">История отказа, последующее принятие и длительное ожидание могут пересекаться с текущими статусами; складывать их нельзя.</div>
      <b>Причины текущего отсутствия исполнителя</b>
      {(Object.keys(reasonLabels) as Reason[]).map(k=><div key={k} className="sum"><span>{reasonLabels[k]}</span><span>{r.summary.absence[k]}</span></div>)}
      <label className="stack">Группировка<select className="field" value={view} onChange={e=>{setView(e.target.value as typeof view);setPage(0);}}>
        <option value="service">Услуги</option><option value="hour">Часы создания (МСК)</option><option value="zone">Услуги, зоны и смены</option>
      </select></label>
      <div className="scroll-x"><table><thead><tr><th>Группа</th><th>Заявки</th><th>Сейчас без исполнителя</th><th>Выполнено</th><th>Принято после отказа</th><th>Ждут</th></tr></thead>
        <tbody>{rows.slice(page*20,(page+1)*20).map((v,i)=><tr key={i}><td>{v.label}</td><td>{v.data.total}</td>
          <td>{v.data.currentNoPerformer}</td><td>{v.data.completed}</td><td>{v.data.acceptedAfterRecordedAbsence}</td><td>{v.data.waitingNow}</td></tr>)}</tbody></table></div>
      {rows.length>20&&<div className="sum"><button className="btn ghost" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Назад</button>
        <span>{page+1} / {Math.ceil(rows.length/20)}</span><button className="btn ghost" disabled={(page+1)*20>=rows.length} onClick={()=>setPage(p=>p+1)}>Далее</button></div>}
      <OpsReviewAdvice key={r.asOf} raw={r.advice} groups={r.byZone}/>
      <button className="btn ghost" onClick={()=>setReport(null)}>Скрыть отчёт</button>
    </>}
  </section>;
}
