import {VehicleHistoryFinancialCard,PostingAmount} from './vehicleHistoryFinancialCard.tsx';
import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {componentHistorySessionKey} from './fleetComponentReplacementView.ts';
import {decodeTechnicalHistory,technicalHistoryPath,historyRows,type TechnicalHistoryView,type HistoryFilter,type HistoryRow,type TechnicalReport} from './vehicleTechnicalHistoryView.ts';
export type TechnicalHistoryCapability={enabled:boolean;organizationId:string;isCurrent:()=>boolean;
  openCostComparison?:(scope:{organizationId:string;vehicleId:string})=>void;
  openPosting?:(scope:{organizationId:string;vehicleId:string;source:'ledger_entries'|'service_payment_events';operationId:string})=>void};
type Props=TechnicalHistoryCapability&{vehicleId:string;sessionKey:string};
const periods=[30,90,365] as const;
const filters:Record<HistoryFilter,string>={all:'Все записи',work:'Работы',components:'Компоненты',service:'Обслуживание',materials:'Расходные материалы',expenses:'Связанные расходы'};
const sources={internal_repair:'Внутренний ремонт',external_repair:'Внешний ремонт',inspection:'Осмотр'};
const changes={installed:'Установка',removed:'Снятие',repositioned:'Перестановка'};
const coverageLabels={complete:'Полное покрытие источника',partial:'Неполные данные',unavailable:'Недоступно'};
const sectionLabels={internal:'Внутренние работы',external:'Внешние работы',components:'Компоненты',cycles:'Циклы ТО',postings:'Финансовые связи'};
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const km=(v:number|null)=>v===null?'Пробег неизвестен':v.toLocaleString('ru-RU')+' км';
export function VehicleTechnicalHistoryPanel(p:Props){
  const key=componentHistorySessionKey(p.sessionKey,p.organizationId,p.vehicleId);
  if(!p.enabled||!key||!p.isCurrent()||!getToken())return null;
  return <Session key={key} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),alive=useRef(false),revoked=useRef(false),epoch=useRef(0),lock=useRef(false);
  const scope=useRef(componentHistorySessionKey(p.sessionKey,p.organizationId,p.vehicleId));
  const [days,setDays]=useState<number>(90),[filter,setFilter]=useState<HistoryFilter>('all'),[query,setQuery]=useState('');
  const [result,setResult]=useState<TechnicalHistoryView|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [shown,setShown]=useState(25),[expanded,setExpanded]=useState<string|null>(null);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    document.visibilityState==='visible'&&latest.current.enabled&&latest.current.isCurrent()&&
    scope.current===componentHistorySessionKey(latest.current.sessionKey,latest.current.organizationId,latest.current.vehicleId);
  const clear=()=>{epoch.current++;lock.current=false;setResult(null);setBusy(false);setError(false);setShown(25);setExpanded(null);};
  useEffect(()=>{
    alive.current=true;
    const revoke=()=>{revoked.current=true;clear();};
    window.addEventListener('traksos-auth-external-change',revoke);window.addEventListener('traksos-auth-expired',revoke);
    document.addEventListener('visibilitychange',clear);
    return()=>{alive.current=false;epoch.current++;window.removeEventListener('traksos-auth-external-change',revoke);
      window.removeEventListener('traksos-auth-expired',revoke);document.removeEventListener('visibilitychange',clear);};
  },[]);
  const load=async()=>{
    if(!current()||lock.current)return;
    clear();lock.current=true;const n=epoch.current,toMs=Date.now();setBusy(true);
    const req={organizationId:p.organizationId,vehicleId:p.vehicleId,fromMs:toMs-days*86400000,toMs};
    try{const path=technicalHistoryPath(req);if(!path)throw Error('scope');
      const raw=await get<unknown>(path);if(!current()||epoch.current!==n)return;
      const r=decodeTechnicalHistory(raw,req);if(!r)throw Error('invalid_history');setResult(r);
    }catch{if(current()&&epoch.current===n)setError(true);}
    finally{if(epoch.current===n){lock.current=false;if(current())setBusy(false);}}
  };
  if(revoked.current||!token.current||token.current!==getToken()||!p.isCurrent())return null;
  const report=result?.status==='available'?result.report:null;
  const rows=report?historyRows(report,filter,query):[];
  const openPosting=(w:TechnicalReport['works'][number],ref:TechnicalReport['works'][number]['postingRefs'][number])=>{
    if(current()&&result?.status==='available'&&result.report.works.some(x=>x.workKey===w.workKey&&
      x.postingRefs.some(y=>y.source===ref.source&&y.operationId===ref.operationId)))
      latest.current.openPosting?.({organizationId:p.organizationId,vehicleId:p.vehicleId,...ref});
  };
  return <div className="stack" aria-label="Единая техническая история">
    <b>Подтверждённое обслуживание и компоненты</b>
    <span className="note">Работы, операции с компонентами и циклы ТО — разные факты. Не суммируйте их как количество ремонтов.</span>
    <label>Период <select value={days} disabled={busy} onChange={e=>{const n=Number(e.target.value);if([30,90,365].includes(n)){clear();setDays(n);}}}>
      {periods.map(n=><option key={n} value={n}>{n} дней</option>)}</select></label>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{result?'Обновить техническую историю':'Загрузить техническую историю'}</button>
    {busy&&<span role="status">Загрузка…</span>}
    {error&&<span role="alert">История не подтверждена. Обновите данные и проверьте доступ.</span>}
    {result?.status==='unavailable'&&<span role="status">Техническая история недоступна, это не означает отсутствие работ.</span>}
    {report&&<>
      <span className="note">Срез: {date(report.asOfMs)} (МСК).</span>
      {Object.entries(report.coverage).map(([k,v])=><span className="note" key={k}>{sectionLabels[k as keyof typeof sectionLabels]}: {coverageLabels[v]}</span>)}
      {report.postingDetails&&<VehicleHistoryFinancialCard details={report.postingDetails} report={report}
        openPosting={p.openPosting?(key,ref)=>{const w=report.works.find(w=>w.workKey===key);if(w)openPosting(w,{source:ref.source,operationId:ref.operationId});}:undefined}
        compare={p.openCostComparison?()=>{if(current())latest.current.openCostComparison?.({organizationId:p.organizationId,vehicleId:p.vehicleId});}:undefined}/>}
      <label>Тип записи <select value={filter} onChange={e=>{setFilter(e.target.value as HistoryFilter);setShown(25);setExpanded(null);}}>
        {Object.entries(filters).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>Поиск в загруженной истории<input value={query} maxLength={200} onChange={e=>{setQuery(e.target.value);setShown(25);setExpanded(null);}}/></label>
      {!rows.length&&<span className="note">В доступных данных нет записей по выбранному фильтру.</span>}
      {rows.slice(0,shown).map(row=><article className="card stack" key={row.key}>
        <button type="button" className="btn ghost" aria-expanded={expanded===row.key} onClick={()=>setExpanded(k=>k===row.key?null:row.key)}>
          {row.type==='work'?sources[row.work.kind]:row.type==='component'?changes[row.change.kind]+' · '+row.change.label:'ТО · '+row.cycle.label} · {date(row.atMs)}
        </button>
        {row.type==='work'&&<span>{row.work.summary}</span>}
        {expanded===row.key&&<Detail row={row} report={report} canOpen={!!p.openPosting} openPosting={openPosting}/>}
      </article>)}
      {shown<rows.length&&<button type="button" className="btn ghost small" onClick={()=>setShown(n=>n+25)}>Показать ещё</button>}
    </>}
  </div>;
}
function Detail({row,report,canOpen,openPosting}:{row:HistoryRow;report:TechnicalReport;canOpen:boolean;
  openPosting:(w:TechnicalReport['works'][number],ref:TechnicalReport['works'][number]['postingRefs'][number])=>void}){
  if(row.type==='work'){
    const w=row.work;
    return <div className="stack">
      <span>Подтверждено: {date(w.confirmedAtMs)}</span>
      <b>Материалы по отчёту работ</b>
      {w.materials===null?<span>Состав материалов недоступен.</span>:w.materials.length?<>{w.materials.map(m=><span key={m.skuId+':'+m.issueId}>Позиция {m.skuId} · количество: {m.quantity}</span>)}</>:<span>В отчёте нет строк материалов.</span>}
      <span className="note">Запись расхода материала не доказывает его установку.</span>
      <b>Связанные финансовые операции</b>
      {w.postingRefs.length?w.postingRefs.map(r=><div key={r.source+':'+r.operationId} className="stack">
        <span>{r.source==='ledger_entries'?'Операция по заказу':'Операция СТО'} · {r.operationId}</span>
        {report.postingDetails?.works.find(x=>x.workKey===w.workKey)?.operations.filter(o=>o.source===r.source&&o.operationId===r.operationId).map(o=><PostingAmount key={o.source+':'+o.operationId} operation={o}/>)}
        {canOpen&&<button className="btn ghost small" type="button" onClick={()=>openPosting(w,r)}>Открыть операцию</button>}
      </div>):<span>Подтверждённых связей в выборке нет.</span>}
      <span className="note">Проводки не подтверждают полную оплату. Распределение по работам и деталям недоступно.</span>
    </div>;
  }
  if(row.type==='component'){
    const c=row.change,w=report.works.find(w=>w.workKey===c.workKey);
    return <div className="stack"><span>{km(c.odometerKm)}</span><span>Артикул: {c.article??'Не указан'}</span><span>Серийный номер: {c.serial??'Не указан'}</span>
      <span>{c.fromPosition??'—'} → {c.toPosition??'—'}</span><span>Источник: {sources[c.sourceType]}</span>
      <span>{w?'Связанная работа: '+w.summary:c.workKey?'Связь с работой вне выбранной выборки':'Подтверждённая связь с работой не указана'}</span></div>;
  }
  const c=row.cycle,w=report.works.find(w=>w.workKey===c.workKey);
  return <div className="stack"><span>Подтверждено: {date(c.confirmedAtMs)}</span><span>Пробег при обслуживании: {km(c.baselineKm)}</span>
    {w&&<span>Связанная работа: {w.summary}</span>}<span className="note">Новый интервал ТО не обнуляет физический ресурс компонента.</span></div>;
}
