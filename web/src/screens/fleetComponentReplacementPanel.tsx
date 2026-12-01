import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {componentHistoryPath,componentHistorySessionKey,decodeComponentHistory,type ComponentHistoryView,type ComponentChange} from './fleetComponentReplacementView.ts';
type Props={enabled:boolean;organizationId:string;vehicleId:string;sessionKey:string;isCurrent:()=>boolean};
const periodOptions=[30,90,365] as const;
type Days=typeof periodOptions[number];
const kinds={installed:'Установка',removed:'Снятие',repositioned:'Перестановка'};
const sources={internal_repair:'Внутренний ремонт',external_repair:'Внешний ремонт',inspection:'Осмотр'};
const time=(ms:number)=>new Date(ms).toLocaleString('ru-RU');
const batch=25;
export function FleetComponentReplacementPanel(p:Props){
  const key=componentHistorySessionKey(p.sessionKey,p.organizationId,p.vehicleId);
  if(!p.enabled||!key||!p.isCurrent()||!getToken())return null;
  return <Session key={key} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),alive=useRef(false),invalid=useRef(false),generation=useRef(0),lock=useRef(false);
  const scope=useRef(componentHistorySessionKey(p.sessionKey,p.organizationId,p.vehicleId));
  const [days,setDays]=useState<Days>(90),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [result,setResult]=useState<ComponentHistoryView|null>(null),[shown,setShown]=useState(batch);
  const [shownPairs,setShownPairs]=useState(batch);
  const current=()=>alive.current&&!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&document.visibilityState==='visible'&&
    componentHistorySessionKey(latest.current.sessionKey,latest.current.organizationId,latest.current.vehicleId)===scope.current;
  const clear=()=>{generation.current++;lock.current=false;setResult(null);setBusy(false);setError(false);setShown(batch);setShownPairs(batch);};
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{invalid.current=true;clear();};
    const visibility=()=>{clear();}; // returning requires an explicit new authorized read
    window.addEventListener('traksos-auth-external-change',hide);
    window.addEventListener('traksos-auth-expired',hide);
    document.addEventListener('visibilitychange',visibility);
    return()=>{alive.current=false;generation.current++;
      window.removeEventListener('traksos-auth-external-change',hide);
      window.removeEventListener('traksos-auth-expired',hide);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const load=async()=>{
    if(lock.current||!current())return;
    clear();lock.current=true;setBusy(true);
    const epoch=generation.current,toMs=Date.now();
    const requested={organizationId:p.organizationId,vehicleId:p.vehicleId,fromMs:toMs-days*86400000,toMs};
    try{
      const path=componentHistoryPath(requested);if(!path)throw new Error('invalid_scope');
      const raw=await get<unknown>(path);
      if(!current()||epoch!==generation.current)return;
      const decoded=decodeComponentHistory(raw,requested);
      if(!decoded)throw new Error('invalid_report');
      setResult(decoded);
    }catch{if(current()&&epoch===generation.current)setError(true);}
    finally{if(epoch===generation.current){lock.current=false;if(current())setBusy(false);}}
  };
  if(invalid.current||!token.current||getToken()!==token.current||!p.isCurrent())return null;
  const available=result?.status==='available'?result:null;
  return <div className="stack" aria-label="История компонентов">
    <b>История установленных и заменённых компонентов</b>
    <span className="note">Только записанные операции по этой машине. Покупки не считаются установкой. Снятие и установка в одном ремонте не подтверждают причину отказа.</span>
    <label>Период <select value={days} disabled={busy} onChange={e=>{
      const n=Number(e.target.value) as Days;if(periodOptions.includes(n)){clear();setDays(n);}
    }}>{periodOptions.map(n=><option key={n} value={n}>{n} дней</option>)}</select></label>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{result?'Обновить компоненты':'Загрузить компоненты'}</button>
    {busy&&<span role="status">Загрузка истории…</span>}
    {error&&<span role="alert">Не удалось проверить историю компонентов. Повторите запрос.</span>}
    {result?.status==='unavailable'&&<span role="status">Подтверждённая история сейчас недоступна. Это не означает, что замен не было.</span>}
    {available&&<>
      <span className="note">Срез: {time(available.asOfMs)}. Установки: {available.counts.installed}; снятия: {available.counts.removed}; перестановки: {available.counts.repositioned}.</span>
      {!available.changes.length&&<span className="note">В доступном журнале за этот период записей нет.</span>}
      {available.pairs.length>0&&<div className="stack"><b>Снятие и установка в одном записанном ремонте ({available.pairs.length})</b>
        {available.pairs.slice(0,shownPairs).map(pair=><div className="stack" key={pair.installed.eventId+':'+pair.installed.component.componentId}>
          <span>{pair.removed.component.label} ({pair.removed.component.article??'артикул неизвестен'}) → {pair.installed.component.label} ({pair.installed.component.article??'артикул неизвестен'})</span>
          <span className="note">Позиция {pair.position} · {time(pair.installed.atMs)}</span>
        </div>)}
        {shownPairs<available.pairs.length&&<button type="button" className="btn ghost small" onClick={()=>setShownPairs(n=>n+batch)}>Ещё пары</button>}
      </div>}
      {available.changes.slice(Math.max(0,available.changes.length-shown)).reverse().map(c=><ChangeRow key={c.eventId+':'+c.component.componentId} c={c}/>)}
      {shown<available.changes.length&&<button type="button" className="btn ghost small" onClick={()=>setShown(n=>n+batch)}>Показать ещё операции</button>}
    </>}
  </div>;
}
function ChangeRow({c}:{c:ComponentChange}){
  return <div className="stack">
    <b>{kinds[c.kind]} · {c.component.label}</b>
    <span>{time(c.atMs)} · {c.odometerKm===null?'Пробег неизвестен':c.odometerKm.toLocaleString('ru-RU')+' км'}</span>
    <span>Производитель: {c.component.manufacturer??'Не указан'} · Артикул: {c.component.article??'Не указан'}</span>
    <span>Серийный номер: {c.component.serial??'Не указан'}</span>
    <span className="note">{c.fromPosition??'—'} → {c.toPosition??'—'} · Источник: {sources[c.evidence.sourceType]}</span>
  </div>;
}
