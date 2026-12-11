import { useLayoutEffect, useRef, useState } from 'react';
import { api, getToken } from '../api.ts';
import { useMe } from '../ui.tsx';
import { componentNames, outcomeNames, dispositionNames, initialIncidentFilters, incidentQuery,
  parseIncidentList, parseIncidentDetail, type IncidentFilters, type IncidentOperation } from './adminOperationIncidentView.ts';

import {moscowObservationTime} from './adminLedgerIncidentQa20261210.ts';

const path='/api/admin/operation-incidents';
const time=moscowObservationTime;
type List=ReturnType<typeof parseIncidentList>;
type Detail=ReturnType<typeof parseIncidentDetail>;

export function AdminOperationIncidents(){
  const {me,mode}=useMe(),token=getToken();
  if(!me?.roles.includes('admin')||mode!=='admin'||!token)return null;
  return <IncidentSession key={JSON.stringify([me.id,token])} token={token}/>;
}
function IncidentSession({token}:{token:string}){
  const [filters,setFilters]=useState<IncidentFilters>(initialIncidentFilters);
  const [list,setList]=useState<List|null>(null),[detail,setDetail]=useState<Detail|null>(null);
  const [selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [fetchedAt,setFetchedAt]=useState(''),[active,setActive]=useState(true);
  const [uuidError,setUuidError]=useState(''),[copyStatus,setCopyStatus]=useState<{id:string;ok:boolean}|null>(null);const historyOpener=useRef<HTMLButtonElement|null>(null);const [filtersDirty,setFiltersDirty]=useState(true);const uuidInput=useRef<HTMLInputElement>(null);
  const historyTitle=useRef<HTMLHeadingElement>(null);
  const mounted=useRef(false),generation=useRef(0),request=useRef<AbortController|null>(null);
  useLayoutEffect(()=>{
    // Only react to the explicit, confirmed history read. Do not steal
    // focus if the operator has moved to another control while it loaded.
    if(detail&&(document.activeElement===document.body||document.activeElement===historyOpener.current))
      historyTitle.current?.focus();
  },[detail]);
  const cancel=()=>{generation.current++;request.current?.abort();request.current=null;};
  const reset=()=>{cancel();setList(null);setDetail(null);setSelected('');setBusy(false);setError('');setFetchedAt('');setUuidError('');setCopyStatus(null);};
  useLayoutEffect(()=>{
    mounted.current=true;
    const invalidate=()=>{reset();setActive(false);mounted.current=false;};
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{mounted.current=false;cancel();
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);};
  },[]);
  const update=(patch:Partial<IncidentFilters>)=>{reset();setFiltersDirty(true);setFilters(f=>({...f,...patch}));};
  const load=async(correlationId?:string)=>{
    if(!mounted.current||getToken()!==token)return;
    let query='';
    if(!correlationId){try{query=incidentQuery(filters);}catch(reason){setUuidError(reason instanceof Error?reason.message:'Проверьте фильтры');uuidInput.current?.focus();return;}}
    cancel();setError('');setUuidError('');setCopyStatus(null);setBusy(true);setDetail(null);setSelected(correlationId??'');
    if(!correlationId){setList(null);setFetchedAt('');}
    const ticket=generation.current,controller=new AbortController();request.current=controller;
    const current=()=>mounted.current&&generation.current===ticket&&getToken()===token&&!controller.signal.aborted;
    try{
      const url=correlationId?path+'/'+encodeURIComponent(correlationId)+'?limit=100':path+'?'+query;
      const raw=await api<unknown>('GET',url,undefined,{signal:controller.signal});
      if(!current())return;
      if(correlationId)setDetail(parseIncidentDetail(raw,correlationId));
      else {setList(parseIncidentList(raw,filters));setFetchedAt(new Date().toISOString());setFiltersDirty(false);}
    }catch{
      if(current())setError(correlationId?'Не удалось загрузить историю этой операции. Повторите чтение.':'Не удалось получить достоверные данные. Проверьте доступ и подключение; повторите запрос.');
    }finally{if(current()){setBusy(false);request.current=null;}}
  };
  if(!active||getToken()!==token)return null;
  return <section className="stack" aria-label="Инциденты операций">
    <p className="note">Здесь только операции, зарегистрированные в серверном реестре. Пустая выборка не означает отсутствие сбоев платформы. HTTP-журнал ниже ведётся отдельно.</p>
    <div className="grid2">
      <label>Состояние<select className="field" value={filters.scope} onChange={e=>update({scope:e.target.value as IncidentFilters['scope']})}>
        <option value="open">Требуют внимания</option><option value="history">История инцидентов</option>
      </select></label>
      <label>Подсистема<select className="field" value={filters.component} onChange={e=>update({component:e.target.value as IncidentFilters['component']})}>
        <option value="">Все</option>{Object.entries(componentNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
      <label>UUID операции<input ref={uuidInput} className="field" value={filters.correlationId} maxLength={40} aria-invalid={!!uuidError} aria-describedby="incident-uuid-help" onChange={e=>update({correlationId:e.target.value})}/><small id="incident-uuid-help">Полный UUID операции, 36 символов (не код HTTP-запроса).</small>{uuidError&&<span role="alert">{uuidError}</span>}</label>
      <label>Лимит записей<select className="field" value={filters.limit} onChange={e=>update({limit:Number(e.target.value)})}>
        {[25,50,100,200].map(n=><option key={n} value={n}>{n}</option>)}
      </select></label>
    </div>
    {filtersDirty&&<p className="note" role="status">Фильтры ещё не применены. Нажмите «Обновить список инцидентов», чтобы применить выбранные условия.</p>}
    <button type="button" className="btn ghost" onClick={()=>void load()} disabled={busy}>{busy&&!selected?'Загрузка…':'Обновить список инцидентов'}</button>
    {error&&!selected&&<div className="banner warn" role="alert">{error}</div>}
    {list&&<p className="note" role="status">Показано: {list.items.length}. Всего зарегистрированных инцидентов по выбранным фильтрам: {list.matchingCount===null?'Не определено':list.matchingCount}. {list.truncated?'Есть ещё записи; уточните фильтры.':'Лимит не превышен.'} Запрос: {time(fetchedAt)}.</p>}
    {list&&<div className="card stack">
      <b>Контроль сроков операций</b>
      <span className="note">Состояние только ответившего процесса на момент запроса, не всей платформы.</span>
      <span>{list.monitor.state==='sandbox_pilot'?'Пилот в изолированной песочнице':list.monitor.state==='not_configured'?'Планировщик не подключён':'Состояние неизвестно'}</span>
      {list.monitor.inFlight&&<span>Выполняется проверка.</span>}
      {list.monitor.last?<><span>{list.monitor.last.label}</span>
        <span>Отмечено просроченных операций: {list.monitor.last.processed} · завершено пакетов: {list.monitor.last.completedBatches}</span>
        <small>Время наблюдения: {list.monitor.last.observedAtMs===null?'Не определено':time(new Date(list.monitor.last.observedAtMs).toISOString())}</small>
      </>:<span className="note">Результата проверки пока нет.</span>}
    </div>}
    {list&&!list.items.length&&<p className="note">Для этих фильтров зарегистрированных инцидентов не найдено.</p>}
    {list?.items.map(op=><div className="card stack" key={op.correlationId}>
      <OperationSummary op={op}/>
      <button type="button" className="btn ghost small" aria-label={'Скопировать UUID операции '+op.correlationId} onClick={async()=>{try{await navigator.clipboard.writeText(op.correlationId);if(mounted.current&&getToken()===token)setCopyStatus({id:op.correlationId,ok:true});}catch{if(mounted.current&&getToken()===token)setCopyStatus({id:op.correlationId,ok:false});}}}>Скопировать UUID операции</button>
      {copyStatus?.id===op.correlationId&&copyStatus.ok&&<small role="status">UUID скопирован</small>}
      {copyStatus?.id===op.correlationId&&!copyStatus.ok&&<small role="status">Не удалось скопировать. Выделите UUID в строке вручную.</small>}
      <button type="button" className="btn ghost" disabled={busy} aria-label={'Открыть историю операции '+op.correlationId} onClick={e=>{historyOpener.current=e.currentTarget;void load(op.correlationId);}}>
        {selected===op.correlationId&&busy?'Загрузка истории…':'Открыть историю операции'}
      </button>
      {selected===op.correlationId&&error&&<div role="alert" className="banner warn">{error} <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load(op.correlationId)}>Повторить загрузку истории</button></div>}
      {selected===op.correlationId&&detail&&<div className="stack">
        <h3 ref={historyTitle} tabIndex={-1}>Текущее состояние при запросе истории</h3><OperationSummary op={detail.operation}/>
        <b>События (новые сверху)</b>
        {detail.truncated&&<p className="note">История ограничена последними 100 событиями.</p>}
        {!detail.events.length&&<p className="note">Событий в выборке нет.</p>}
        {detail.events.map(e=><div className="stack" key={e.eventId}><b>{e.kind}</b><span>{e.reason}</span><small>{time(e.occurredAt)}</small></div>)}
        <button type="button" className="btn ghost" onClick={()=>{setSelected('');setDetail(null);requestAnimationFrame(()=>historyOpener.current?.focus());}}>Закрыть историю</button>
      </div>}
    </div>)}
  </section>;
}
function OperationSummary({op}:{op:IncidentOperation}){
  return <div className="stack">
    <b>{componentNames[op.component]} · {outcomeNames[op.outcome]}</b>
    <span>{dispositionNames[op.disposition]}</span>
    {op.operationKind==='financial'&&op.disposition==='reconcile'&&<p className="note">Исход требует сверки. Повторное списание или выплата из этого журнала невозможны.</p>}
    <small style={{overflowWrap:'anywhere'}}>UUID: {op.correlationId}</small>
    <small>Начало: {time(op.startedAt)} · срок: {time(op.deadlineAt)}</small>
    <small>Обновлено: {time(op.updatedAt)} · завершённых повторов: {op.retriesCompleted}</small>
    {op.retryNotBefore&&<small>Повтор не ранее: {time(op.retryNotBefore)}</small>}
  </div>;
}
