import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {decodeStaffActivity,elapsed,type ActivityReport} from './ownerStaffActivityView.ts';
const base='/api/admin/owner-attention/staff-activity';
const date=(v:number)=>new Date(v).toISOString().slice(0,10);
export function OwnerStaffActivityCard({token}:{token:string}){
  const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [start,setStart]=useState(()=>date(Date.now()-7*86400000)),[end,setEnd]=useState(()=>date(Date.now()));
  const [report,setReport]=useState<ActivityReport|null>(null),[page,setPage]=useState(0);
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
    const a=Date.parse(start+'T00:00:00Z'),b=Date.parse(end+'T00:00:00Z');
    setReport(null);setPage(0);setError('');
    if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||b-a>93*86400000||b>Date.now()){
      setError('Выберите завершённый период до 93 дней. Конечная дата не включается.');return;}
    flight.current=true;setBusy(true);
    try{const r=decodeStaffActivity(await post<unknown>(base+'/report',{startDay:start,endDayExclusive:end}),start,end);
      if(current(n))setReport(r);}
    catch{if(current(n))setError('Не удалось получить подтверждённые наблюдения.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!available||getToken()!==token)return null;
  const size=20;
  return <section className="card stack">
    <b>Работа сотрудников за период</b>
    <div className="note">Фактические авторы ответов и решений, не текущие ответственные. Время календарное, не рабочие часы. История может быть неполной.</div>
    <fieldset className="stack" disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
      <label className="stack"><span className="label">Начало периода (UTC)</span><input type="date" className="field" value={start} onChange={e=>{setStart(e.target.value);setReport(null);}}/></label>
      <label className="stack"><span className="label">Конец (UTC, дата исключается)</span><input type="date" className="field" value={end} onChange={e=>{setEnd(e.target.value);setReport(null);}}/></label>
      <button type="button" className="btn ghost" onClick={()=>void load()}>Сформировать отчёт</button>
    </fieldset>
    {busy&&<div role="status" className="note">Загрузка…</div>}
    {error&&<div role="alert" className="banner warn">{error}</div>}
    {report&&<>
      {(['support','moderation'] as const).map(k=><div key={k} className="note">
        {k==='support'?'Поддержка':'Модерация'}: {report.sources[k].scanned} записей просмотрено; {report.sources[k].invalid} некорректных; {report.sources[k].unattributed} без достоверного автора.
        {report.sources[k].coverage==='partial'?' Неполные данные.':''}{report.sources[k].truncated?' Достигнут предел выборки.':''}
      </div>)}
      <div className="note">Повторное открытие до конца периода не означает ошибку. Не оценивается качество, зарплата или индивидуальная просрочка споров.</div>
      {!report.employees.length&&<div className="note">Нет атрибутированных событий в доступной истории.</div>}
      {report.employees.slice(page*size,(page+1)*size).map(r=><div key={r.actorId} className="card stack">
        <b>Сотрудник {r.actorId.slice(0,8)}</b>
        <div className="sum"><span>Первые ответы поддержки</span><b>{r.support.firstReplies.sampleCount}</b></div>
        <div className="sum"><span>Медиана / 90-й процентиль</span><span>{elapsed(r.support.firstReplies.medianMs)} / {elapsed(r.support.firstReplies.p90Ms)}</span></div>
        <div className="sum"><span>Ответы позже срока / с известным сроком</span><span>{r.support.replyLate} / {r.support.deadlineKnown}</span></div>
        <div className="sum"><span>Циклы решений</span><b>{r.moderation.decisionCycles.sampleCount}</b></div>
        <div className="note">Споры: {r.moderation.dispute}; обжалования: {r.moderation.appeal}; отзывы: {r.moderation.review}.</div>
        <div className="sum"><span>Медиана / 90-й процентиль решения</span><span>{elapsed(r.moderation.decisionCycles.medianMs)} / {elapsed(r.moderation.decisionCycles.p90Ms)}</span></div>
        <div className="sum"><span>Из них повторно открыты до среза</span><span>{r.moderation.reopenedObserved}</span></div>
      </div>)}
      {report.employees.length>size&&<div className="sum">
        <button type="button" className="btn ghost" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Назад</button>
        <span>{page+1} / {Math.ceil(report.employees.length/size)}</span>
        <button type="button" className="btn ghost" disabled={(page+1)*size>=report.employees.length} onClick={()=>setPage(p=>p+1)}>Далее</button>
      </div>}
      <button type="button" className="btn ghost" onClick={()=>{setReport(null);setPage(0);}}>Скрыть отчёт</button>
    </>}
  </section>;
}
