import { useLayoutEffect, useRef, useState } from 'react';
import { get, getToken } from '../api.ts';
import { useMe } from '../ui.tsx';

const metricNames={
  process_rss_bytes:'Память процесса (RSS)',process_heap_used_bytes:'Память JavaScript',
  process_cpu_one_core_percent:'CPU процесса',filesystem_available_bytes:'Свободное место',
  postgres_roundtrip_ms:'Ответ PostgreSQL'
} as const;
const providerNames={sms_send:'SMS.ru',push_batch:'Push-уведомления',payment_lookup:'Статус платежа',
  refund_lookup:'Статус возврата',invoice_lookup:'Точка · статус счёта'} as const;
const otherNames={queues:'Фоновые очереди',backups:'Резервные копии',certificates:'Сертификаты',
  externalObserver:'Независимый наблюдатель',hostResourceLimits:'Ресурсы хоста'} as const;
const healthNames={unknown:'Данные неактуальны или отсутствуют',warning:'Предупреждение',
  critical:'Критическое предупреждение',no_open_alert:'Нет открытого предупреждения'} as const;
const writerNames={saved:'Записано',idle:'Нет новых интервалов',busy:'Запись выполняется',
  timeout:'Истекло время ожидания',unavailable:'Запись недоступна',clock_unavailable:'Часы недоступны'} as const;
type Dict=Record<string,unknown>;
const object=(v:unknown):Dict=>{
  if(v===null||typeof v!=='object'||Array.isArray(v))throw Error('invalid overview');
  return v as Dict;
};
const flag=(v:unknown)=>{if(typeof v!=='boolean')throw Error('invalid flag');return v;};
const count=(v:unknown)=>{
  if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)throw Error('invalid count');
  return v;
};
const positive=(v:unknown)=>{const n=count(v);if(n===0)throw Error('invalid interval');return n;};
const stamp=(v:unknown)=>{const n=count(v);if(n>8640000000000000)throw Error('invalid time');return n;};
const label=<T extends Record<string,string>>(v:unknown,labels:T):keyof T=>{
  if(typeof v!=='string'||!Object.hasOwn(labels,v))throw Error('invalid label');
  return v as keyof T;
};
const rate=(v:unknown)=>{
  if(v===null)return null;
  if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)throw Error('invalid rate');
  return v;
};
function percentile(v:unknown){
  const p=object(v);
  if(p.state==='observed'&&typeof p.upperBoundMs==='number'&&Number.isFinite(p.upperBoundMs)&&p.upperBoundMs>0)
    return '≤ '+p.upperBoundMs.toLocaleString('ru-RU')+' мс';
  if(p.upperBoundMs!==null)throw Error('invalid percentile');
  if(p.state==='overflow')return 'Выше диапазона измерений';
  if(p.state==='insufficient')return 'Недостаточно наблюдений';
  if(p.state==='invalid')return 'Нет достоверной оценки';
  throw Error('invalid percentile');
}
function source<T>(v:unknown,parse:(o:Dict)=>T){
  const s=object(v);
  if(s.state==='observed_partial')return {state:s.state,value:parse(object(s.value))} as const;
  if((s.state==='unknown'||s.state==='not_configured')&&s.value===null)return {state:s.state,value:null} as const;
  throw Error('invalid source');
}
function windowFields(o:Dict){
  return {complete:flag(o.completeWindow),windowMs:positive(o.windowMs),invalid:count(o.invalid),
    p95:percentile(o.p95),p99:percentile(o.p99)};
}
function parseOverview(raw:unknown){
  const o=object(raw),alerts=object(o.alerts);
  if(o.coverage!=='partial_sources_only'||o.overallHealth!=='unknown'||alerts.coverage!=='registered_series_only'||
    !Array.isArray(alerts.items)||alerts.items.length>200||!Array.isArray(o.providers)||o.providers.length!==5)
    throw Error('invalid overview');
  const evaluated=stamp(o.evaluatedAtMs);
  const seen=new Set<string>();
  const rows=alerts.items.map(raw=>{
    const r=object(raw),id=r.seriesId;
    if(typeof id!=='string'||!(/^[0-9a-f-]{36}$/i).test(id)||seen.has(id))throw Error('invalid series');
    seen.add(id);
    const metric=label(r.metric,metricNames),health=label(r.health,healthNames);
    const severity=r.severity===null?null:label(r.severity,{warning:'',critical:''});
    const observed=r.lastObservedAtMs===null?null:stamp(r.lastObservedAtMs);
    const checked=r.lastEvaluatedAtMs===null?null:stamp(r.lastEvaluatedAtMs);
    if(r.telemetry!=='unknown'&&r.telemetry!=='available')throw Error('invalid freshness');
    if(r.telemetry==='unknown'?health!=='unknown':
      (health!==(severity??'no_open_alert')||observed===null||checked===null||observed>evaluated||checked>evaluated))
      throw Error('invalid alert projection');
    return {id,metric,health,severity,observed};
  });
  const http=source(o.http,v=>{
    if(v.coverage!=='completed_node_response_window')throw Error('invalid HTTP coverage');
    const w=windowFields(v),completed=count(v.completed),errors=count(v.serverErrors),abandoned=count(v.abandoned),errorRate=rate(v.errorRate);
    if(errors>completed||(errorRate!==null&&(!w.complete||w.invalid!==0||!completed||Math.abs(errorRate-errors/completed)>1e-9)))
      throw Error('invalid HTTP aggregate');
    return {...w,completed,errors,abandoned,errorRate};
  });
  const writer=source(o.httpHistoryWriter,v=>{
    const last=v.lastResult===null?null:object(v.lastResult);
    return {running:flag(v.running),inFlight:flag(v.inFlight),pending:flag(v.pending),
      last:last?{state:label(last.state,writerNames),missing:count(last.missingIntervals),epochChanged:flag(last.epochChanged)}:null};
  });
  const providerSeen=new Set<string>();
  const providers=o.providers.map(raw=>{
    const v=object(raw),operation=label(v.operation,providerNames);
    if(providerSeen.has(operation))throw Error('duplicate provider');
    providerSeen.add(operation);
    return {operation,...source(v,p=>{
      if(p.operation!==operation||p.coverage!=='settled_provider_calls_only')throw Error('invalid provider coverage');
      const w=windowFields(p),c=object(p.counts),calls=count(p.calls);
      const completed=count(c.completed),rejected=count(c.rejected),ambiguous=count(c.ambiguous),timeout=count(c.timeout),noRecipient=count(c.no_recipient);
      if(completed+rejected+ambiguous+timeout!==calls)throw Error('invalid provider counts');
      const rates=[rate(p.rejectedRate),rate(p.ambiguousRate),rate(p.timeoutRate)];
      const expected=[rejected,ambiguous+timeout,timeout];
      if(rates.some((r,i)=>r!==null&&(!w.complete||w.invalid!==0||!calls||Math.abs(r-expected[i]!/calls)>1e-9)))
        throw Error('invalid provider rates');
      return {...w,calls,completed,rejected,ambiguous,timeout,noRecipient};
    })};
  });
  const other=object(o.otherSources);
  for(const k of Object.keys(otherNames))if(other[k]!=='unknown')throw Error('invalid coverage');
  return {evaluated,rows,truncated:flag(alerts.truncated),http,writer,providers};
}
type Overview=ReturnType<typeof parseOverview>;
const time=(n:number|null)=>n===null?'Нет измерения':new Date(n).toLocaleString('ru-RU');
const percent=(n:number|null)=>n===null?'Недостаточно достоверных данных':(n*100).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%';
const unavailable=(state:string)=>state==='not_configured'?'Источник не подключён':'Данные недоступны';
function WindowDetails({value}:{value:{complete:boolean;windowMs:number;invalid:number;p95:string;p99:string}}){
  return <div className="stack">
    <span className="note">Закрытые интервалы одного процесса · окно {value.windowMs/1000} сек.</span>
    <span>{value.complete?'Окно заполнено':'Неполное окно'} · некорректных наблюдений: {value.invalid}</span>
    <span>p95: {value.p95}</span><span>p99: {value.p99}</span>
    <span className="note">Для задержек показаны верхние границы диапазонов, а не точные перцентили.</span>
  </div>;
}
export function AdminTechnicalOverview(){
  const {me,mode}=useMe();
  const token=getToken();
  if(!me?.roles.includes('admin')||mode!=='admin'||!token)return null;
  return <TechnicalOverviewSession key={JSON.stringify([me.id,token])} token={token}/>;
}
function TechnicalOverviewSession({token}:{token:string}){
  const [data,setData]=useState<Overview|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const generation=useRef(0),active=useRef(false);
  useLayoutEffect(()=>{
    active.current=true;
    const invalidate=()=>{generation.current++;setData(null);setBusy(false);setError('');active.current=false;};
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{active.current=false;generation.current++;
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);};
  },[]);
  const load=async()=>{
    if(!active.current||getToken()!==token||busy)return;
    const g=++generation.current;
    setBusy(true);setData(null);setError('');
    const current=()=>active.current&&generation.current===g&&getToken()===token;
    try{
      const raw=await get<unknown>('/api/admin/technical-overview');
      if(current())setData(parseOverview(raw));
    }catch{
      if(current())setError('Не удалось загрузить технический обзор. Источник может быть не подключён. Обновите данные.');
    }finally{if(current())setBusy(false);}
  };
  return <section className="stack" aria-label="Технический мониторинг">
    <div className="card stack">
      <b>Технический мониторинг</b>
      <p className="note">Частичное покрытие. Общее состояние платформы не подтверждено. Данные отражают момент запроса, не обновляются автоматически.</p>
      <button type="button" className="btn ghost" onClick={()=>void load()} disabled={busy}>{busy?'Загружаем…':'Обновить технический обзор'}</button>
      {error&&<div role="alert" className="banner warn">{error}</div>}
      {data&&getToken()===token&&<span className="note" role="status">Оценка предупреждений: {time(data.evaluated)}</span>}
    </div>
    {data&&getToken()===token&&<>
      <div className="card stack">
        <b>Технические предупреждения</b>
        <span className="note">Только зарегистрированные серии наблюдений.</span>
        {data.truncated&&<span className="note">Список ограничен сервером.</span>}
        {!data.rows.length&&<span>Нет зарегистрированных серий в выборке.</span>}
        {data.rows.map(r=><div className="stack" key={r.id}>
          <b>{metricNames[r.metric]}</b><span>{healthNames[r.health]}</span>
          {r.health==='unknown'&&r.severity&&<span>Последнее предупреждение: {healthNames[r.severity]}</span>}
          <span className="note">Последнее измерение: {time(r.observed)}</span>
        </div>)}
      </div>
      <div className="card stack">
        <b>HTTP / API</b>
        {data.http.value?<><span>Завершено ответов: {data.http.value.completed}</span>
          <span>Ошибки 5xx: {data.http.value.errors} · доля: {percent(data.http.value.errorRate)}</span>
          <span>Прервано ответов: {data.http.value.abandoned}</span>
          <WindowDetails value={data.http.value}/></>:<span>{unavailable(data.http.state)}</span>}
      </div>
      <div className="card stack">
        <b>Запись истории HTTP</b>
        {data.writer.value?<><span>Планировщик: {data.writer.value.running?'Запущен':'Остановлен'}</span>
          <span>Запись в работе: {data.writer.value.inFlight?'Да':'Нет'} · пакет ожидает записи: {data.writer.value.pending?'Да':'Нет'}</span>
          {data.writer.value.last?<><span>Последний результат: {writerNames[data.writer.value.last.state]}</span>
            <span>Известных пропущенных интервалов в последнем результате: {data.writer.value.last.missing}</span>
            {data.writer.value.last.epochChanged&&<span>Начата новая серия измерений</span>}</>:<span>Нет результата записи</span>}</>:<span>{unavailable(data.writer.state)}</span>}
      </div>
      <div className="card stack">
        <b>Внешние сервисы</b>
        <span className="note">Завершение вызова не означает доставку сообщения или расчёт по платежу. Не учитываются ещё незавершённые вызовы.</span>
        {data.providers.map(p=><div className="stack" key={p.operation}>
          <b>{providerNames[p.operation]}</b>
          {p.value?<><span>Вызовов: {p.value.calls} · завершено: {p.value.completed}</span>
            <span>Отказов: {p.value.rejected} · неопределённых: {p.value.ambiguous} · таймаутов: {p.value.timeout}</span>
            <span>Без получателей (вне числа вызовов): {p.value.noRecipient}</span>
            <WindowDetails value={p.value}/></>:<span>{unavailable(p.state)}</span>}
        </div>)}
      </div>
      <div className="card stack"><b>Прочие источники</b>
        {Object.values(otherNames).map(name=><span key={name}>{name}: состояние неизвестно</span>)}
      </div>
    </>}
  </section>;
}
