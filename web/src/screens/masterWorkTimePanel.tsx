import {useEffect,useState} from 'react';
import {get,getToken,ApiError} from '../api.ts';
import {Field,Loading} from '../ui.tsx';
import {decodeWorkTime,durationLabel,moscowDate,phaseLabels,readWorkTimeCapability,workTimeQuery,
  type WorkTimeView,type WorkTimeQuery} from './masterWorkTimeView.ts';

type ReadState<T>={data:T|null;error:string|null;denied:boolean};
function usePrivateRead<T>(path:string,decode:(raw:unknown)=>T|null){
  const [token]=useState(getToken);
  const [state,setState]=useState<ReadState<T>>({data:null,error:null,denied:false});
  useEffect(()=>{
    let active=true;
    const valid=()=>active&&!!token&&getToken()===token&&document.visibilityState==='visible';
    if(valid())get<unknown>(path).then(raw=>{
      if(!valid())return;
      const data=decode(raw);
      setState({data,error:data===null?'Неполный или несовместимый ответ сервера':null,denied:false});
    }).catch(err=>{
      if(!valid())return;
      const denied=err instanceof ApiError&&[401,403,404].includes(err.status);
      setState({data:null,error:denied?null:'Не удалось загрузить статистику',denied});
    });
    return()=>{active=false;};
  },[path,token]); // decoder and period immutable for this keyed mount
  return getToken()===token&&document.visibilityState==='visible'?state:
    {data:null,error:null,denied:true};
}

export function MasterWorkTimePanel(){
  const [fence,setFence]=useState(0);
  const [visible,setVisible]=useState(()=>document.visibilityState==='visible');
  useEffect(()=>{
    const invalidate=()=>{setVisible(document.visibilityState==='visible');setFence(n=>n+1);};
    document.addEventListener('visibilitychange',invalidate);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return()=>{
      document.removeEventListener('visibilitychange',invalidate);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[]);
  return visible&&getToken()?<CapabilityGate key={fence}/>:null;
}
function CapabilityGate(){
  const state=usePrivateRead('/api/performer/work-time/capability',
    raw=>readWorkTimeCapability(raw)?true:null);
  return state.data===true?<WorkTimeForm/>:null;
}
function WorkTimeForm(){
  const [open,setOpen]=useState(false);
  return <div className="card">
    <button className="btn ghost" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      {open?'Скрыть статистику времени':'Статистика времени работы'}
    </button>
    {open&&<PeriodForm/>}
  </div>;
}
function PeriodForm(){
  const [today]=useState(()=>moscowDate());
  const [from,setFrom]=useState(today.slice(0,8)+'01'),[through,setThrough]=useState(today);
  const [submitted,setSubmitted]=useState<{query:WorkTimeQuery;revision:number}|null>(null);
  const q=workTimeQuery(from,through,today);
  return <div className="stack">
    <span className="note">Личная аналитика по текущим назначенным выездным заявкам. Даты по Москве включительно.</span>
    <Field label="С"><input className="field" type="date" min="2015-01-01" max={today} value={from}
      onChange={e=>{setFrom(e.target.value);setSubmitted(null);}}/></Field>
    <Field label="По"><input className="field" type="date" min={from||'2015-01-01'} max={today} value={through}
      onChange={e=>{setThrough(e.target.value);setSubmitted(null);}}/></Field>
    {!q&&<span className="note">Выберите корректный период до 366 дней, не позднее сегодня.</span>}
    <button className="btn small" disabled={!q} onClick={()=>q&&setSubmitted(s=>({query:q,revision:(s?.revision??0)+1}))}>
      Показать время
    </button>
    {submitted&&q&&submitted.query.query===q.query&&<Result key={q.query+':'+submitted.revision}
      query={submitted.query} retry={()=>setSubmitted(s=>s&&({...s,revision:s.revision+1}))}/>}
  </div>;
}
function Result({query,retry}:{query:WorkTimeQuery;retry:()=>void}){
  const state=usePrivateRead('/api/performer/work-time/period?'+query.query,
    raw=>decodeWorkTime(raw,query));
  if(state.denied)return <span className="note">Статистика сейчас недоступна.</span>;
  if(!state.data)return <><Loading error={state.error}/>{state.error&&
    <button className="btn ghost small" onClick={retry}>Повторить</button>}</>;
  return <WorkTimeRows report={state.data}/>;
}
function WorkTimeRows({report:r}:{report:WorkTimeView}){
  return <div className="stack">
    <span className="note">Наблюдаемая часть времени, не полный табель и не основание для оплаты.</span>
    {r.phases.map(p=><div key={p.phase} className="stack" style={{gap:4}}>
      <div className="sum"><span>{phaseLabels[p.phase]}</span><b>{p.state==='unavailable'?'Недоступно':durationLabel(p.durationMs)}</b></div>
      {p.state==='observed_partial'&&<span className="note">{p.phase==='road'?'По событиям заявки':'По добровольным записям мастера'} · частичные данные</span>}
      {p.phase==='road'&&p.ordersWithoutUsableEvidence!==null&&p.ordersWithoutUsableEvidence>0&&
        <span className="note">Заявок без пригодных наблюдений: {p.ordersWithoutUsableEvidence}</span>}
    </div>)}
    <div className="sum total"><span>Активное наблюдаемое время</span><b>{durationLabel(r.activeObservedMs)}</b></div>
    <span className="note">Ожидание запчастей не входит в активное время.</span>
    {r.conflictMs>0&&<div className="sum"><span>Исключённые пересечения</span><b>{durationLabel(r.conflictMs)}</b></div>}
    {r.incompleteObservations>0&&<span className="note">Неполных наблюдений: {r.incompleteObservations}</span>}
    {r.onsiteCoverage&&<span className="note">Заявок с добровольными записями: {r.onsiteCoverage.ordersWithOnsiteReports} из {r.onsiteCoverage.arrivedOrders} с подтверждённым прибытием.</span>}
    {r.onsiteCoverage&&r.onsiteCoverage.rejectedOnsiteReports>0&&<span className="note">Отклонённых записей: {r.onsiteCoverage.rejectedOnsiteReports}</span>}
    <span className="note">Незаполненные интервалы не означают простой. Прежние назначения после смены исполнителя не входят в сводку.</span>
  </div>;
}
