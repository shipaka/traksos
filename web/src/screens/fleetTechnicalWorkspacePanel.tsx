import {FleetPartFailurePanel} from './fleetPartFailurePanel.tsx';
import {partFailureCapabilityMatches,type PartFailureCapability} from './fleetPartFailureCapability.ts';
import {FleetOwnerOverviewPanel} from './fleetOwnerOverviewPanel.tsx';
import {ComponentTaskActions} from './componentTaskActions.tsx';
import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {priorities,statuses,type Priority} from './fleetDefectView.ts';
import {decodeTechnicalWorkspace,filterTechnicalQueue,type TechnicalRequest,type QueueItem} from './fleetTechnicalWorkspaceView.ts';
type Props={enabled:boolean;sessionKey:string;request:TechnicalRequest;isCurrent:()=>boolean;
  load:(req:TechnicalRequest)=>Promise<unknown>;
  openVehicle?:(scope:{organizationId:string;vehicleId:string})=>void;
  openDefect?:(scope:{organizationId:string;vehicleId:string;defectId:string})=>void;
  openSheets?:(scope:{organizationId:string;vehicleId:string})=>void;
  taskActionsEnabled?:boolean;
  partFailureCapability?:PartFailureCapability;
  openCosts?:(organizationId:string)=>void;
  openStock?:(organizationId:string)=>void;openPurchases?:(organizationId:string)=>void};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.request]);
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const hours=(v:number)=>(v/3600000).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ч';
function Metric({label,value}:{label:string;value:string|number}){
  return <div className="card stack"><b>{value}</b><span>{label}</span></div>;
}
function Coverage({complete}:{complete:boolean}){
  return !complete?<span className="note">Неполные данные: показано только подтверждённое доступное покрытие.</span>:null;
}
export function FleetTechnicalWorkspacePanel(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),seq=useRef(0);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [report,setReport]=useState<ReturnType<typeof decodeTechnicalWorkspace>>(null);
  const [query,setQuery]=useState(''),[priority,setPriority]=useState<Priority|'all'>('all'),
    [status,setStatus]=useState<QueueItem['status']|'all'>('all'),[overdue,setOverdue]=useState(false),[unassigned,setUnassigned]=useState(false);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;seq.current++;setHidden(true);setReport(null);};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;seq.current++;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const load=async()=>{
    if(!current())return;const n=++seq.current;
    setBusy(true);setFailed(false);setReport(null);
    try{
      const req={...p.request,period:p.request.period?{...p.request.period}:null};
      const raw=await latest.current.load(req);if(!current()||seq.current!==n)return;
      const decoded=decodeTechnicalWorkspace(raw,req);if(!decoded)throw Error('invalid_workspace');setReport(decoded);
    }catch{if(current()&&seq.current===n)setFailed(true);}
    finally{if(current()&&seq.current===n)setBusy(false);}
  };
  if(hidden||revoked.current||token.current!==getToken()||!p.isCurrent())return null;
  const open=(kind:'vehicle'|'defect'|'sheet',d:QueueItem)=>{
    if(!current()||!report?.defects?.queue.some(x=>x.vehicleId===d.vehicleId&&x.defectId===d.defectId))return;
    const scope={organizationId:p.request.organizationId,vehicleId:d.vehicleId};
    if(kind==='vehicle')latest.current.openVehicle?.(scope);
    else if(kind==='defect')latest.current.openDefect?.({...scope,defectId:d.defectId});
    else latest.current.openSheets?.(scope);
  };
  const rows=filterTechnicalQueue(report?.defects?.queue??[],{query,priority,status,overdue,unassigned});
  const d=report?.defects,r=report?.readiness,s=report?.stock,b=report?.purchases,plan=report?.planning;
  const failureCapability=p.partFailureCapability;
  const failureVisible=report?.audience==='owner'&&partFailureCapabilityMatches(failureCapability,p.request,p.sessionKey);
  const taskLabels={planned:'Запланирована',assigned:'Назначена',accepted:'Принята'};
  return <section className="card stack" aria-label="Технический рабочий стол">
    <b>{p.request.audience==='mechanic'?'Рабочий стол механика':'Техническое состояние автопарка'}</b>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{report?'Обновить сводку':'Показать сводку'}</button>
    {busy&&<span role="status">Загрузка…</span>}{failed&&<span role="alert">Сводка не подтверждена. Проверьте доступ и обновите данные.</span>}
    {report&&<>
      <span className="note">Снимок на {date(report.asOfMs)} (МСК). Не является допуском транспорта к эксплуатации.</span>
      {report.audience==='owner'&&report.ownerOverview&&<FleetOwnerOverviewPanel report={report} openCosts={p.openCosts?()=>{if(current())latest.current.openCosts?.(p.request.organizationId);}:undefined}/>}
      {report.vehicles?<><Coverage complete={report.vehicles.complete}/><Metric label="ТС в доступном составе" value={report.vehicles.observedCount}/></>:<span>Состав ТС недоступен.</span>}
      {d?<><Coverage complete={d.complete}/>
        <Metric label="Открытые неисправности" value={d.observedUnresolved}/>
        <Metric label="Критические" value={d.observedCritical}/><Metric label="Просроченные" value={d.observedOverdue}/>
        <Metric label="Без ответственного" value={d.observedUnassigned}/><Metric label="В ремонте" value={d.observedInRepair}/>
        <Metric label="Ожидают подтверждения" value={d.observedAwaitingConfirmation}/>
        <Metric label="ТС с неисправностями" value={d.observedAffectedVehicles}/>
        <b>Очередь внимания</b><span className="note">Фильтры действуют на загруженные 30 записей, не на весь реестр.</span>
        <label className="stack">Поиск по ТС или неисправности<input value={query} maxLength={200} onChange={e=>setQuery(e.target.value)}/></label>
        <label className="stack">Приоритет<select value={priority} onChange={e=>setPriority(e.target.value as Priority|'all')}><option value="all">Все</option>{Object.entries(priorities).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label className="stack">Статус<select value={status} onChange={e=>setStatus(e.target.value as QueueItem['status']|'all')}><option value="all">Все</option>{Object.entries(statuses).filter(([k])=>k!=='resolved').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label className="row"><input type="checkbox" checked={overdue} onChange={e=>setOverdue(e.target.checked)}/>Просроченные</label>
        <label className="row"><input type="checkbox" checked={unassigned} onChange={e=>setUnassigned(e.target.checked)}/>Без ответственного</label>
        {!rows.length&&<p>{d.queue.length?'В загруженной очереди нет совпадений.':d.complete?'Открытых дефектов нет.':'В доступной выборке записей нет.'}</p>}
        {rows.map(x=><article className="card stack" key={x.vehicleId+':'+x.defectId}>
          <b>{x.vehicleLabel}</b><span>{x.description}</span>
          <span>{priorities[x.priority]} · {statuses[x.status]}{x.overdue?' · Просрочена':''}</span>
          <span className="note">{x.dueMs===null?'Срок не задан':'Срок: '+date(x.dueMs)} · {x.assigned?'Ответственный назначен':'Без ответственного'}</span>
          {p.openVehicle&&<button type="button" className="btn ghost small" onClick={()=>open('vehicle',x)}>Автомобиль</button>}
          {p.openDefect&&<button type="button" className="btn ghost small" onClick={()=>open('defect',x)}>Неисправность и история</button>}
          {p.openSheets&&<button type="button" className="btn ghost small" onClick={()=>open('sheet',x)}>Ведомости автомобиля</button>}
        </article>)}
        {d.more&&<span className="note">Есть другие неисправности. Полный реестр открывается отдельно.</span>}
      </>:<span>Реестр неисправностей недоступен.</span>}
      {report.planningEnabled&&<><b>Плановое обслуживание</b>{plan?<>
        <Coverage complete={plan.complete}/><Metric label="Активные плановые задачи" value={plan.observedOpen}/>
        <Metric label="Просроченные задачи" value={plan.observedOverdue}/><Metric label="Принятые задачи" value={plan.observedAccepted}/>
        {report.audience==='owner'&&<Metric label="Без ответственного" value={plan.observedUnassigned}/>}
        {!plan.queue.length&&<span className="note">{plan.complete?'Активных доступных задач нет.':'В доступной выборке задач нет.'}</span>}
        {plan.queue.map(t=><article key={t.key} className="card stack"><b>{t.vehicleLabel} · {t.componentLabel}</b>
          <span>{taskLabels[t.state]}{t.overdue?' · Просрочена':''}</span>
          <span className="note">{t.plannedAtMs===null?'Плановая дата не указана':'План: '+date(t.plannedAtMs)+' (МСК)'}</span>
          {p.openVehicle&&<button type="button" className="btn ghost small" onClick={()=>{if(current()&&report.planning?.queue.some(x=>x.key===t.key))latest.current.openVehicle?.({organizationId:p.request.organizationId,vehicleId:t.vehicleId});}}>Автомобиль</button>}
          {p.taskActionsEnabled&&<ComponentTaskActions key={t.key+':'+t.version} scope={{organizationId:p.request.organizationId,vehicleId:t.vehicleId,componentId:t.componentId,installationEventId:t.installationEventId,policyRevisionId:t.policyRevisionId}}
            row={{key:t.key,version:t.version,state:t.state}} audience={p.request.audience}
            isCurrent={()=>current()&&latest.current.taskActionsEnabled===true&&report.planning?.queue.some(x=>x.key===t.key&&x.version===t.version)===true} refresh={()=>void load()}/>}
        </article>)}{plan.more&&<span className="note">Показаны первые 50 задач.</span>}
      </>:<span>Плановые задачи сейчас недоступны.</span>}</>}
      {report.audience==='owner'&&<>
        {failureVisible&&failureCapability&&<FleetPartFailurePanel key={failureCapability.revision}
          enabled={true} audience="owner" organizationId={p.request.organizationId}
          sessionKey={JSON.stringify([p.sessionKey,failureCapability.revision])}
          isCurrent={()=>current()&&latest.current.partFailureCapability?.revision===failureCapability.revision&&
            partFailureCapabilityMatches(latest.current.partFailureCapability,latest.current.request,latest.current.sessionKey)}/>}
        <b>Техническая готовность</b>
        {r?<><span className="note">{date(r.period.fromMs)} — {date(r.period.toMs)} (МСК). Готовность рассчитана по известному времени; покрытие показано отдельно.</span>
          <Metric label="Готовность" value={r.readinessPct===null?'Нет данных':r.readinessPct+'%'}/>
          <Metric label="Покрытие наблюдений" value={r.coveragePct===null?'Нет данных':r.coveragePct+'%'}/>
          <Metric label="Подтверждённый простой (ТС-часы)" value={hours(r.downMs)}/>
          <Metric label="Неизвестное время (ТС-часы)" value={hours(r.unknownMs)}/>
          <Metric label="Противоречивые данные (в составе неизвестного)" value={hours(r.conflictMs)}/>
        </>:<span>Исторические данные готовности недоступны.</span>}
        <b>Склад и потребность</b>
        {s?<><Coverage complete={s.complete}/><Metric label="Позиций с расчётным дефицитом" value={s.observedShortageSkuCount}/>
          <Metric label="Позиций без полного расчёта" value={s.observedUnknownSkuCount}/>
          {p.openStock&&<button className="btn ghost small" type="button" onClick={()=>{if(current())latest.current.openStock?.(p.request.organizationId);}}>Склад и потребности</button>}
        </>:<span>Сводка склада недоступна.</span>}
        <b>Закупки</b>
        {b?<><Coverage complete={b.complete}/><Metric label="На согласовании" value={b.observedAwaitingApproval}/>
          <Metric label="Ожидают поступления" value={b.observedAwaitingDelivery}/><Metric label="Закрыты с недопоставкой" value={b.observedClosedShort}/>
          {p.openPurchases&&<button className="btn ghost small" type="button" onClick={()=>{if(current())latest.current.openPurchases?.(p.request.organizationId);}}>Реестр закупок</button>}
        </>:<span>Сводка закупок недоступна.</span>}
      </>}
    </>}
  </section>;
}
