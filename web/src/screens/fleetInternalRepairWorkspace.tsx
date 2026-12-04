import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeInternalRepairPage,decodeInternalRepairDetail,filterInternalRepairs,repairLabels,repairEventLabels,type State,type VehicleScope,type RepairScope} from './fleetInternalRepairView.ts';
type Props={enabled:boolean;sessionKey:string;scope:VehicleScope;vehicleLabel:string;isCurrent:()=>boolean;
  loadPage:(s:VehicleScope,after:string|null)=>Promise<unknown>;loadDetail:(s:RepairScope)=>Promise<unknown>;
  openDefect?:(s:VehicleScope&{defectId:string})=>void;openMaterial?:(s:VehicleScope&{skuId:string;issueId:string})=>void;
  openPassport?:(s:VehicleScope)=>void;skuLabel?:(id:string)=>string|null};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.scope.organizationId,p.scope.vehicleId]);
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
export function FleetInternalRepairWorkspace(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),seq=useRef(0);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [page,setPage]=useState<ReturnType<typeof decodeInternalRepairPage>>(null),[after,setAfter]=useState<string|null>(null);
  const [detail,setDetail]=useState<ReturnType<typeof decodeInternalRepairDetail>>(null);
  const [state,setState]=useState<State|'all'>('all'),[query,setQuery]=useState(''),[overdue,setOverdue]=useState(false);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;seq.current++;setHidden(true);setPage(null);setDetail(null);};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;seq.current++;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const load=async(cursor:string|null)=>{
    if(!current())return;const n=++seq.current;setBusy(true);setFailed(false);setPage(null);setDetail(null);
    try{const raw=await latest.current.loadPage({...p.scope},cursor);if(!current()||n!==seq.current)return;
      const d=decodeInternalRepairPage(raw,p.scope,cursor);if(!d)throw Error('invalid_repair_page');setPage(d);setAfter(cursor);
    }catch{if(current()&&n===seq.current)setFailed(true);}
    finally{if(current()&&n===seq.current)setBusy(false);}
  };
  const open=async(repairId:string)=>{
    if(!current()||!page?.items.some(x=>x.scope.repairId===repairId))return;
    const n=++seq.current,s={...p.scope,repairId};setBusy(true);setFailed(false);setDetail(null);
    try{const raw=await latest.current.loadDetail(s);if(!current()||n!==seq.current)return;
      const d=decodeInternalRepairDetail(raw,s);if(!d)throw Error('invalid_repair_detail');setDetail(d);
    }catch{if(current()&&n===seq.current)setFailed(true);}
    finally{if(current()&&n===seq.current)setBusy(false);}
  };
  if(hidden||revoked.current||token.current!==getToken()||!p.isCurrent())return null;
  const items=filterInternalRepairs(page?.items??[],state,query,overdue);
  return <section className="card stack" aria-label="Внутренние ремонты">
    <b>Внутренние ремонты · {p.vehicleLabel}</b>
    <span className="note">Работы собственными силами, отдельно от внешних заказов. Подтверждение ремонта не является допуском к эксплуатации.</span>
    {p.openPassport&&<button type="button" className="btn ghost small" onClick={()=>{if(current())latest.current.openPassport?.({...p.scope});}}>Технический паспорт</button>}
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load(null)}>{page?'Обновить':'Показать ремонты'}</button>
    {busy&&<span role="status">Загрузка…</span>}{failed&&<span role="alert">Данные не подтверждены. Проверьте доступ и обновите список.</span>}
    {page&&<>
      <span className="note">Фильтры текущей страницы, не всего реестра.</span>
      <label className="stack">Поиск по описанию<input value={query} maxLength={200} onChange={e=>setQuery(e.target.value)}/></label>
      <label className="stack">Статус<select value={state} onChange={e=>setState(e.target.value as State|'all')}><option value="all">Все</option>{Object.entries(repairLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="row"><input type="checkbox" checked={overdue} onChange={e=>setOverdue(e.target.checked)}/>Просроченные</label>
      {!items.length&&<p>В загруженной странице нет подходящих записей.</p>}
      {items.map(x=><article className="card stack" key={x.scope.repairId}>
        <b>{x.description}</b><span>{repairLabels[x.state]}{x.overdue?' · Просрочен':''}</span>
        <span className="note">{x.plannedEndMs===null?'Срок не назначен':'Срок: '+date(x.plannedEndMs)} · Связанных дефектов: {x.defectCount}</span>
        <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void open(x.scope.repairId)}>Карточка ремонта</button>
      </article>)}
      {page.nextAfter&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load(page.nextAfter)}>Следующая страница</button>}
      {after&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load(null)}>В начало</button>}
    </>}
    {detail&&<article className="card stack">
      <b>{detail.description}</b><span>{repairLabels[detail.state]}</span>
      {detail.report&&<>
        <b>{detail.state==='confirmed'?'Подтверждённый отчёт':'Отчёт на проверке'}</b>
        <span>{detail.report.workSummary}</span><span>Окончание: {date(detail.report.finishedAtMs)} (МСК)</span>
        <span>Трудозатраты: {(detail.report.laborMs/3600000).toLocaleString('ru-RU',{maximumFractionDigits:2})} чел.-ч</span>
        <span>Участников: {detail.report.workerCount}</span>
        <b>Материалы</b>
        {detail.report.materials.length===0&&<span>В отчёте материалы не указаны.</span>}
        {detail.report.materials.map((m,i)=><div className="stack" key={m.skuId+':'+m.issueId}>
          <span>{p.skuLabel?.(m.skuId)||'Позиция '+(i+1)} · {m.quantity} шт.</span>
          {p.openMaterial&&<button type="button" className="btn ghost small" onClick={()=>{if(current())latest.current.openMaterial?.({...p.scope,skuId:m.skuId,issueId:m.issueId});}}>Выдача со склада</button>}
        </div>)}
      </>}
      <b>Связанные неисправности: {detail.defectIds.length}</b>
      {p.openDefect&&detail.defectIds.map((defectId,i)=><button type="button" className="btn ghost small" key={defectId} onClick={()=>{if(current())latest.current.openDefect?.({...p.scope,defectId});}}>Неисправность {i+1}</button>)}
      <b>История ремонта</b><ol>{detail.events.map((e,i)=><li key={i}>{date(e.atMs)} · {repairEventLabels[e.kind]}{e.reason?' — '+e.reason:''}</li>)}</ol>
      <button type="button" className="btn ghost small" onClick={()=>setDetail(null)}>Закрыть карточку</button>
    </article>}
  </section>;
}
