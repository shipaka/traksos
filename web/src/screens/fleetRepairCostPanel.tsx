import {useEffect,useRef,useState} from 'react';
import {getToken,post} from '../api.ts';
import {buildRepairCostRequest,decodeRepairCostView,formatRepairKopecks,formatRepairMean,
  validRepairCostOptions,type RepairCostOption,type RepairCostView} from './fleetRepairCostView.ts';

type Props={enabled:boolean;sessionKey:string;ownerId:string;accessRevision:string;
  options:readonly RepairCostOption[];isCurrent:()=>boolean};
const scope=(p:Props)=>JSON.stringify([p.sessionKey,p.ownerId,p.accessRevision,p.options]);
const labels={labor:'Труд',materials:'Запчасти и материалы',downtime:'Простой',other:'Прочие расходы'};
const coverage={complete:'Полные данные',partial:'Частичные данные',unavailable:'Данные недоступны'};
const status={comparable:'Достаточно данных для сравнения',incomplete_evidence:'Неполные данные — сравнение средних недоступно',
  insufficient_sample:'Недостаточно завершённых ремонтов для сравнения'};
const todayMoscow=()=>new Date(Date.now()+10800000).toISOString().slice(0,10);

// Parent must obtain options and revision from a live authorized source.
// No local registry, inferred organization or financial input.
export function FleetRepairCostPanel(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken()||!p.accessRevision||!validRepairCostOptions(p.options))return null;
  return <RepairCostSession key={scope(p)} {...p}/>;
}
function RepairCostSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(scope(p)),alive=useRef(false),invalid=useRef(false);
  const generation=useRef(0),lock=useRef(false);
  const [hidden,setHidden]=useState(false),[opened,setOpened]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [cohort,setCohort]=useState(''),[from,setFrom]=useState(''),[through,setThrough]=useState('');
  const [report,setReport]=useState<RepairCostView|null>(null);
  const inScope=()=>!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&scope(latest.current)===initial.current;
  const current=()=>alive.current&&inScope()&&document.visibilityState!=='hidden';
  const reset=()=>{generation.current++;lock.current=false;setBusy(false);setFailed(false);setReport(null);};
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{reset();setOpened(false);setCohort('');setFrom('');setThrough('');setHidden(true);};
    const auth=()=>{invalid.current=true;hide();};
    // A hidden financial view must be re-mounted with a freshly verified
    // parent capability/revision. Do not retain it across backgrounding.
    const visibility=()=>{if(document.visibilityState==='hidden'){invalid.current=true;hide();}};
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    document.addEventListener('visibilitychange',visibility);
    if(document.visibilityState==='hidden')visibility();
    return()=>{alive.current=false;generation.current++;lock.current=false;
      window.removeEventListener('traksos-auth-external-change',auth);
      window.removeEventListener('traksos-auth-expired',auth);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const request=buildRepairCostRequest(p.options,cohort,from,through,Date.now());
  const option=p.options.find(o=>o.cohortKey===cohort);
  const load=async()=>{
    if(!current()||lock.current||!request||!option)return;
    const g=++generation.current;lock.current=true;setBusy(true);setFailed(false);setReport(null);
    try{
      const raw=await post<unknown>('/api/fleet/repair-cost-comparison',request);
      if(!current()||g!==generation.current)return;
      const decoded=decodeRepairCostView(raw,p.ownerId,option,request);
      if(!decoded)throw Error('invalid_repair_cost_report');
      setReport(decoded);
    }catch{if(current()&&g===generation.current)setFailed(true);}
    finally{if(current()&&g===generation.current){lock.current=false;setBusy(false);}}
  };
  if(hidden||!inScope())return null;
  return <section className="card stack" aria-label="Сравнение собственного ремонта и СТО">
    <button className="btn ghost" type="button" aria-expanded={opened} disabled={busy}
      onClick={()=>{reset();setOpened(!opened);}}>{opened?'Скрыть сравнение':'Сравнить собственный ремонт и СТО'}</button>
    {opened&&<form className="stack" onSubmit={e=>{e.preventDefault();void load();}}>
      <span className="note">Только сопоставимые подтверждённые ремонты. Неизвестная стоимость не считается нулём. Даты по Москве, обе даты включены, только завершённые дни.</span>
      <label>Работы и категория техники <select value={cohort} disabled={busy} onChange={e=>{reset();setCohort(e.currentTarget.value);}}>
        <option value="">Выберите группу работ</option>
        {p.options.map(o=><option key={o.cohortKey} value={o.cohortKey}>{o.label}</option>)}
      </select></label>
      <label>С <input type="date" min="2015-01-01" max={todayMoscow()} value={from} disabled={busy}
        onChange={e=>{reset();setFrom(e.currentTarget.value);}}/></label>
      <label>По <input type="date" min={from||'2015-01-01'} max={todayMoscow()} value={through} disabled={busy}
        onChange={e=>{reset();setThrough(e.currentTarget.value);}}/></label>
      {option&&<span className="note">Для сравнения необходимо не менее {option.minimumSample} полностью оценённых ремонтов в каждой группе.</span>}
      <button className="btn primary" type="submit" disabled={!request||busy}>{busy?'Загрузка…':report?'Обновить отчёт':'Показать отчёт'}</button>
      {failed&&<span role="alert">Не удалось проверить отчёт. Проверьте доступ и повторите запрос.</span>}
      {report&&<div className="stack" role="status">
        <b>{status[report.comparisonStatus]}</b>
        {report.summaries.map(s=><div className="stack" key={s.mode}>
          <b>{s.mode==='internal'?'Собственный ремонт':'Сторонние СТО'}</b>
          <span>{coverage[s.cohortCoverage]}. Завершено: {s.completedRepairs}; полностью оценено: {s.fullyCostedRepairs}.</span>
          {s.components.map(c=><div className="stack" key={c.kind}>
            <span>{labels[c.kind]}: {formatRepairKopecks(c.totalKopecks??c.observedKopecks)}
              {c.totalKopecks===null&&c.observedKopecks!==null?' (частичная сумма)':''}</span>
            <span className="note">Полные: {c.completeCount}; частичные: {c.partialCount}; неизвестные: {c.unavailableCount}.</span>
          </div>)}
          <b>Полная сумма: {formatRepairKopecks(s.totalKopecks)}</b>
          <b>Средняя стоимость: {report.comparisonStatus==='comparable'?formatRepairMean(s.averageKopecks):'Не показана — нет сопоставимой выборки'}</b>
        </div>)}
        <b>Разница средних (СТО минус собственный ремонт): {formatRepairMean(report.difference)}</b>
        <span className="note">Срез подтверждений: {new Date(report.asOfMs).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} (МСК).</span>
        <span className="note">Разница не доказывает экономию или качество ремонта. Знак «≈» означает округление до копейки. Никаких изменений комиссий, заявок или платежей.</span>
      </div>}
    </form>}
  </section>;
}
