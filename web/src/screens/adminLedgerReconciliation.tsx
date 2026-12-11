import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post,ApiError} from '../api.ts';
import {useMe} from '../ui.tsx';
import {requireMatchingRecord,requireMatchingLedgerCase} from './ledgerShopHistoryPresentation20261209.ts';

import {ledgerPeriodError, moscowObservationTime, isNextLedgerVersion} from './adminLedgerIncidentQa20261210.ts';

const scans='/api/admin/payment-ledger-scans';
const exceptions='/api/admin/payment-ledger-exceptions';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Start={runId:string;fromDate:string;untilDate:string;batchSize:number};
type Run={id:string;fromDate:string;untilDate:string;batchSize:number;state:'pending'|'running'|'exhausted';pageVersion:number;unknownCount:string;inconsistentCount:string;internallyLinkedCount:string;coverage:'partial';bankOutcomeConfirmed:false};
type Case={paymentId:string;firstSeenAt:string;lastSeenAt:string;distinctEvidence:string};
type Detail=Case&{evidence:{id:string;reason:string;grossRecordedMinor:string|null;linkedBalanceMinor:string|null;lastSeenAt:string}[];truncated:boolean};
type Cases={items:Case[];truncated:boolean};
type RunFilter='all'|'pending'|'running'|'exhausted';
type SavedRun=Omit<Run,'afterPaymentId'>&{createdAt:string;updatedAt:string};
type Registry={items:SavedRun[];hasMore:boolean;nextRunId:string|null};
const runLabels:Record<Run['state'],string>={pending:'Ожидает проверки',running:'Не завершён',exhausted:'Обход завершён'};
function newId(){
  const b=crypto.getRandomValues(new Uint8Array(16));
  b[6]=(b[6]!&15)|64;b[8]=(b[8]!&63)|128;
  const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
const validPeriod=(from:string,until:string)=>ledgerPeriodError(from,until)==='';
function money(v:string|null){
  if(v===null||!/^[-]?\d+$/.test(v))return 'Не установлено';
  const n=BigInt(v),a=(n<0n?-n:n).toString().padStart(3,'0');
  return (n<0n?'−':'')+a.slice(0,-2)+','+a.slice(-2)+' ₽';
}

export function AdminLedgerReconciliation(){
  const {me}=useMe();
  const [open,setOpen]=useState(false);
  if(!me?.roles.includes('admin'))return null;
  return <div className="card stack">
    <b>Внутренняя сверка платежей</b>
    <p className="note">Проверка записей платформы. Не подтверждает поступление денег в банк.</p>
    <button type="button" className="btn ghost small" onClick={()=>setOpen(v=>!v)}>{open?'Скрыть сверку':'Открыть сверку'}</button>
    <div hidden={!open} style={open?undefined:{display:'none'}}><LedgerPanel key={me.id+':'+(getToken()??'')} /></div>
  </div>;
}
function LedgerPanel(){
  const [from,setFrom]=useState(''),[until,setUntil]=useState('');
  const [resumeId,setResumeId]=useState('');
  const [pending,setPending]=useState<Start|null>(null);
  const [run,setRun]=useState<Run|null>(null);
  const [cases,setCases]=useState<Cases|null>(null);
  const [filter,setFilter]=useState<RunFilter>('all');
  const [registry,setRegistry]=useState<Registry|null>(null);
  const [pageCursor,setPageCursor]=useState<string|null>(null);
  const [detail,setDetail]=useState<Detail|null>(null);
  const [paymentId,setPaymentId]=useState('');
  const [copyStatus,setCopyStatus]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [uncertain,setUncertain]=useState(false);
  const mounted=useRef(true),flight=useRef(false);
  const token=useRef(getToken());
  const caseOpener=useRef<HTMLButtonElement|null>(null);
  const caseSearch=useRef<HTMLButtonElement>(null);
  const periodError=from&&until?ledgerPeriodError(from,until):'';
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  async function request<T>(fn:()=>Promise<T>,accept:(value:T)=>void,onFailure?:(error:unknown)=>void){
    if(flight.current||!mounted.current||getToken()!==token.current)return;
    flight.current=true;setBusy(true);setError('');
    try{
      const value=await fn();
      if(mounted.current&&getToken()===token.current)accept(value);
    }catch(e){
      if(mounted.current&&getToken()===token.current){
        setError(e instanceof Error?e.message:'Не удалось получить ответ');
        onFailure?.(e);
      }
    }finally{
      flight.current=false;
      if(mounted.current&&getToken()===token.current)setBusy(false);
    }
  }
  function start(){
    if(flight.current||uncertain||!validPeriod(from,until))return;
    let input:Start;
    try{input=pending??{runId:newId(),fromDate:from,untilDate:until,batchSize:25};}
    catch{setError('Не удалось создать идентификатор запуска.');return;}
    setPending(input);setResumeId(input.runId);
    void request(async()=>requireMatchingRecord(input.runId,(await post<{run:Run}>(scans,input)).run),r=>{setRun(r);setPending(null);setUncertain(false);setRegistry(null);setDetail(null);},e=>{if(e instanceof ApiError&&e.status===400&&e.code==='invalid_scan_period'){setPending(null);setResumeId('');setUncertain(false);}});
  }
  function read(id:string){
    if(flight.current||!uuid.test(id)||(pending&&id!==pending.runId)||(uncertain&&run?.id!==id))return;
    if(!pending&&!uncertain){setRun(null);setDetail(null);}
    void request(async()=>requireMatchingRecord(id,await get<Run>(scans+'/'+id)),r=>{setRun(r);setPending(null);setUncertain(false);setResumeId(r.id);setDetail(null);});
  }
  function advance(){
    if(!run||run.state==='exhausted'||uncertain)return;
    const id=run.id,version=run.pageVersion;
    setResumeId(id);
    void request(async()=>{const next=requireMatchingRecord(id,(await post<{run:Run}>(scans+'/'+id+'/advance',{expectedPageVersion:version})).run);if(!isNextLedgerVersion(version,next.pageVersion))throw new Error('Версия ответа не подтверждена. Получите сохранённый прогресс.');return next;},r=>{setRun(r);setUncertain(false);setCases(null);setDetail(null);setRegistry(null);},()=>setUncertain(true));
  }
  function loadRegistry(state:RunFilter,before:string|null){
    if(flight.current||pending)return;
    setFilter(state);setPageCursor(before);setRegistry(null);
    const query=new URLSearchParams({state,limit:'20'});
    if(before)query.set('beforeRunId',before);
    void request(()=>get<Registry>(scans+'?'+query.toString()),setRegistry);
  }
  function choose(saved:SavedRun){
    if(flight.current||pending||uncertain||!uuid.test(saved.id))return;
    // A list is not a checkpoint: discard the selected snapshot until
    // the server returns current progress for that specific run.
    setRun(null);setDetail(null);setResumeId(saved.id);
    read(saved.id);
  }
  function readCase(id:string){
    if(flight.current||!uuid.test(id))return;
    setDetail(null);setPaymentId(id);setCopyStatus('');
    void request(async()=>requireMatchingLedgerCase(id,await get<Detail>(exceptions+'/'+id+'?limit=100')),setDetail);
  }
  function otherRun(){
    if(flight.current||pending||uncertain)return;
    setRun(null);setResumeId('');setError('');setDetail(null);
  }
  if(getToken()!==token.current)return null;
  return <div className="stack">
    <p className="note">Период по дате создания платежа, Москва: начало включительно, конец не включён. Только внутренние проводки проведённых платежей без возвратов. Покрытие неполное.</p>
    <div className="grid2">
      <label className="stack">С даты<input type="date" className="field" value={from} disabled={busy||!!pending||!!run} onChange={e=>setFrom(e.target.value)}/></label>
      <label className="stack">До даты (не включая)<input type="date" className="field" aria-invalid={!!periodError} aria-describedby={periodError?'ledger-period-error':undefined} value={until} disabled={busy||!!pending||!!run} onChange={e=>setUntil(e.target.value)}/></label>
    </div>
    {periodError&&<span id="ledger-period-error" role="alert" className="note">{periodError}</span>}
    <button type="button" className="btn small" disabled={busy||uncertain||!!run||!validPeriod(from,until)} onClick={start}>{pending?'Повторить тот же запуск':'Создать запуск сверки'}</button>
    <label className="stack">ID запуска для восстановления<input className="field" value={resumeId} disabled={busy||!!pending||uncertain} onChange={e=>setResumeId(e.target.value)} placeholder="UUID запуска"/></label>
    <button type="button" className="btn ghost small" disabled={busy||!uuid.test(resumeId)} onClick={()=>read(resumeId)}>Получить сохранённый прогресс</button>
    {pending&&<p className="note">Ответ запуска не подтверждён. Сохраните ID и повторите тот же запуск или получите его состояние.</p>}
    {!run&&resumeId&&!pending&&!uncertain&&<button type="button" className="btn ghost small" disabled={busy} onClick={otherRun}>Другой запуск</button>}
    <div className="stack">
      <b>Сохранённые запуски</b>
      <label className="stack">Статус запуска
        <select className="field" value={filter} disabled={busy||!!pending}
          onChange={e=>{setFilter(e.target.value as RunFilter);setRegistry(null);setPageCursor(null);}}>
          <option value="all">Все</option><option value="pending">Ожидающие</option>
          <option value="running">Незавершённые</option><option value="exhausted">Обход завершён</option>
        </select>
      </label>
      <button type="button" className="btn ghost small" disabled={busy||!!pending} onClick={()=>loadRegistry(filter,null)}>Загрузить сохранённые запуски</button>
      {registry&&<>
        <p className="note">Сохранённые состояния на момент загрузки. Для продолжения будет получен актуальный прогресс.</p>
        {!registry.items.length&&<p className="note">Запусков с таким статусом нет.</p>}
        {registry.items.map(saved=><button type="button" className="opt" key={saved.id} disabled={busy||!!pending||uncertain}
          onClick={()=>choose(saved)}>
          <span>{saved.fromDate} — {saved.untilDate}</span>
          <small>{runLabels[saved.state]} · Пакетов: {saved.pageVersion}</small>
          <small style={{overflowWrap:'anywhere'}}>{saved.id}</small>
        </button>)}
        {registry.hasMore&&registry.nextRunId&&<button type="button" className="btn ghost small" disabled={busy||!!pending}
          onClick={()=>loadRegistry(filter,registry.nextRunId)}>Следующая страница запусков</button>}
      </>}
      {pageCursor&&!registry&& !busy&&<button type="button" className="btn ghost small" disabled={!!pending}
        onClick={()=>loadRegistry(filter,pageCursor)}>Повторить загрузку страницы</button>}
      {pageCursor&&<button type="button" className="btn ghost small" disabled={busy||!!pending}
        onClick={()=>loadRegistry(filter,null)}>К началу списка запусков</button>}
    </div>
    {run&&<div className="stack">
      <b>Запуск {run.id}</b>
      <span className="note">{run.fromDate} — {run.untilDate} (до даты) · Пакетов: {run.pageVersion}</span>
      <div className="sum"><span>Внутренне согласованы</span><b>{run.internallyLinkedCount}</b></div>
      <div className="sum"><span>Расхождения</span><b>{run.inconsistentCount}</b></div>
      <div className="sum"><span>Недостаточно данных</span><b>{run.unknownCount}</b></div>
      <p role="status">{run.state==='exhausted'?'Обход завершён. Это не подтверждение банковских платежей.':run.state==='pending'?'Запуск создан':'Обход не завершён'}</p>
      {uncertain&&<p className="banner warn">Ответ пакета не подтверждён. Получите сохранённый прогресс по ID перед продолжением.</p>}
      <button type="button" className="btn small" disabled={busy||uncertain||run.state==='exhausted'} onClick={advance}>Проверить следующий пакет</button>
      <button type="button" className="btn ghost small" disabled={busy||uncertain||!!pending} onClick={otherRun}>Другой запуск</button>
    </div>}
    <section className="stack" aria-label="Общая история расхождений">
    <b>Общая история расхождений · все запуски</b>
    <p className="note">Этот реестр не относится только к выбранному запуску. Последние 100 случаев или поиск по точному ID платежа.</p>
    <label className="stack">ID платежа<input className="field" placeholder="UUID платежа" value={paymentId} disabled={busy} onChange={e=>{setPaymentId(e.target.value.trim());setDetail(null);setCopyStatus('');}}/></label>
    {paymentId&&!uuid.test(paymentId)&&<span className="note" role="status">Введите полный UUID платежа.</span>}
    <button type="button" className="btn ghost small" disabled={busy||!uuid.test(paymentId)} ref={caseSearch} onClick={e=>{caseOpener.current=e.currentTarget;readCase(paymentId);}}>Найти случай по ID</button>
    <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{setCases(null);setDetail(null);setCopyStatus('');void request(()=>get<Cases>(exceptions+'?limit=100'),setCases);}}>Загрузить историю расхождений</button>
    {cases&&<>
      {cases.truncated&&<p className="note">Показаны последние 100 случаев, список неполный.</p>}
      {!cases.items.length&&<p className="note">Зарегистрированных случаев нет. Это не доказательство отсутствия расхождений.</p>}
      {cases.items.map(c=><button type="button" className="opt" key={c.paymentId} disabled={busy} onClick={e=>{caseOpener.current=e.currentTarget;readCase(c.paymentId);}}>
        <span style={{overflowWrap:'anywhere'}}>{c.paymentId}</span><small>Вариантов расхождения: {c.distinctEvidence}</small><small>Первое: {moscowObservationTime(c.firstSeenAt)} · Последнее: {moscowObservationTime(c.lastSeenAt)}</small>
      </button>)}
    </>}
    {detail&&<div className="stack">
      <b>История наблюдений · общая, не результат выбранного запуска</b><span style={{overflowWrap:'anywhere'}}>{detail.paymentId}</span>
      <button type="button" className="btn ghost small" disabled={busy} onClick={async()=>{const id=detail.paymentId;try{await navigator.clipboard.writeText(id);if(mounted.current&&getToken()===token.current)setCopyStatus('ID скопирован');}catch{if(mounted.current&&getToken()===token.current)setCopyStatus('Автокопирование недоступно. Выделите ID вручную.');}}}>Скопировать ID платежа</button>
      {copyStatus&&<span className="note" role="status">{copyStatus}</span>}
      <p className="note">Исторические данные. Случаи не закрываются автоматически.</p><span className="note">Первое наблюдение: {moscowObservationTime(detail.firstSeenAt)} · Последнее: {moscowObservationTime(detail.lastSeenAt)}</span>
      {detail.evidence.map(e=><div className="stack" key={e.id}>
        <span>{e.reason==='invalid_recorded_total'?'Некорректная сумма':'Несогласованные проводки'}</span>
        <div className="sum"><span>Записанная сумма</span><b>{money(e.grossRecordedMinor)}</b></div>
        <div className="sum"><span>Баланс связанных проводок</span><b>{money(e.linkedBalanceMinor)}</b></div>
        <small className="note">{moscowObservationTime(e.lastSeenAt)}</small>
      </div>)}
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>readCase(detail.paymentId)}>Повторить чтение истории</button>
      {detail.truncated&&<span className="note">История показана не полностью.</span>}
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{setDetail(null);requestAnimationFrame(()=>{const target=caseOpener.current; if(target?.isConnected&&!target.disabled)target.focus();else caseSearch.current?.focus();});}}>Закрыть историю</button>
    </div>}
    </section>
    {busy&&<p role="status">Запрос выполняется…</p>}
    {error&&<p role="alert" className="banner warn">{error}</p>}
  </div>;
}
