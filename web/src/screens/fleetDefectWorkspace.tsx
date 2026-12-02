import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeDefectPage,decodeDefectDetail,filterDefectPage,statuses,priorities,type VehicleScope,type DefectPage,type Status,type Priority} from './fleetDefectView.ts';

type Props={enabled:boolean;sessionKey:string;scope:VehicleScope;vehicleLabel:string;isCurrent:()=>boolean;
  loadPage:(scope:VehicleScope,after:string|null)=>Promise<unknown>;
  loadDetail:(scope:VehicleScope,defectId:string)=>Promise<unknown>};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.scope.organizationId,p.scope.vehicleId]);
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const eventLabels:Record<string,string>={reported:'Неисправность зарегистрирована',triaged:'Приоритет определён',
  assigned:'Ответственный назначен',deferred:'Ремонт отложен',repair_started:'Ремонт начат',
  repair_reported:'Ремонт заявлен выполненным',confirmed:'Устранение подтверждено',reopened:'Неисправность открыта повторно'};
// Inactive until the parent provides a live, verified capability and scoped loaders.
export function FleetDefectWorkspace(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <DefectSession key={identity(p)} {...p}/>;
}
function DefectSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),invalid=useRef(false),request=useRef(0);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [page,setPage]=useState<DefectPage|null>(null),[after,setAfter]=useState<string|null>(null);
  const [detail,setDetail]=useState<ReturnType<typeof decodeDefectDetail>>(null);
  const [status,setStatus]=useState<Status|'all'>('all'),[priority,setPriority]=useState<Priority|'all'>('all');
  const [overdue,setOverdue]=useState(false),[query,setQuery]=useState('');
  const current=()=>alive.current&&!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{invalid.current=true;request.current++;setHidden(true);setPage(null);setDetail(null);};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;request.current++;window.removeEventListener('traksos-auth-external-change',hide);
      window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const load=async(cursor:string|null)=>{
    if(!current())return;const seq=++request.current;
    setBusy(true);setFailed(false);setPage(null);setDetail(null);
    try{
      const raw=await latest.current.loadPage({...p.scope},cursor);
      if(!current()||seq!==request.current)return;
      const decoded=decodeDefectPage(raw,p.scope,cursor);if(!decoded)throw Error('invalid_page');
      setAfter(cursor);setPage(decoded);
    }catch{if(current()&&seq===request.current)setFailed(true);}
    finally{if(current()&&seq===request.current)setBusy(false);}
  };
  const open=async(id:string)=>{
    if(!current()||!page?.items.some(v=>v.defectId===id))return;
    const seq=++request.current;setBusy(true);setFailed(false);setDetail(null);
    try{
      const raw=await latest.current.loadDetail({...p.scope},id);
      if(!current()||seq!==request.current)return;
      const decoded=decodeDefectDetail(raw,p.scope,id);if(!decoded)throw Error('invalid_detail');
      setDetail(decoded);
    }catch{if(current()&&seq===request.current)setFailed(true);}
    finally{if(current()&&seq===request.current)setBusy(false);}
  };
  if(hidden||invalid.current||token.current!==getToken()||!p.isCurrent())return null;
  const items=filterDefectPage(page?.items??[],{status,priority,overdue,query});
  return <section className="card stack" aria-label="Технические неисправности">
    <b>Технические неисправности · {p.vehicleLabel}</b>
    <span className="note">Устранение отдельного дефекта не означает допуск транспорта к эксплуатации.</span>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load(null)}>{page?'Обновить список':'Показать неисправности'}</button>
    {busy&&<span role="status">Загрузка…</span>}
    {failed&&<span role="alert">Не удалось проверить данные. Обновите список или проверьте доступ.</span>}
    {page&&<>
      <span className="note">Фильтры действуют на текущей странице.</span>
      <label className="stack">Поиск по описанию<input value={query} maxLength={200} onChange={e=>setQuery(e.target.value)}/></label>
      <label className="stack">Статус<select value={status} onChange={e=>setStatus(e.target.value as Status|'all')}><option value="all">Все</option>{Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="stack">Срочность<select value={priority} onChange={e=>setPriority(e.target.value as Priority|'all')}><option value="all">Все</option>{Object.entries(priorities).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="row"><input type="checkbox" checked={overdue} onChange={e=>setOverdue(e.target.checked)}/>Только просроченные</label>
      {!items.length&&<p>{page.items.length?'На этой странице нет совпадений.':after?'На этой странице нет записей.':'Нет зарегистрированных неисправностей в доступном списке.'}</p>}
      {items.map(v=><article className="stack" key={v.defectId}>
        <b>{v.description}</b><span>{statuses[v.status]} · {priorities[v.priority]}{v.overdue?' · Просрочена':''}</span>
        <span className="note">{v.dueMs===null?'Срок не назначен':'Срок: '+date(v.dueMs)} · {v.responsibleId?'Ответственный назначен':'Без ответственного'}</span>
        <button className="btn ghost small" disabled={busy} type="button" onClick={()=>void open(v.defectId)}>Карточка и история</button>
      </article>)}
      {page.nextAfter&&<button className="btn ghost small" disabled={busy} type="button" onClick={()=>void load(page.nextAfter)}>Следующая страница</button>}
      {after&&<button className="btn ghost small" disabled={busy} type="button" onClick={()=>void load(null)}>В начало</button>}
    </>}
    {detail&&<article className="card stack" aria-label="Карточка неисправности">
      <b>{detail.description}</b><span>{statuses[detail.status]} · {priorities[detail.priority]}</span>
      <b>История</b><ol>{detail.history.map((e,i)=><li key={i}>{date(e.atMs)} · {eventLabels[e.kind]}{e.reason?' — '+e.reason:''}</li>)}</ol>
      <button className="btn ghost small" type="button" onClick={()=>setDetail(null)}>Закрыть карточку</button>
    </article>}
  </section>;
}
