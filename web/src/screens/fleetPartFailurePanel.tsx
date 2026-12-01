import {useEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {decodeFailureChoices,decodeFailureResult,filterFailureChoices,type FailureChoice,type FailureView} from './fleetPartFailureView.ts';

type Props={enabled:boolean;audience:'owner'|'mechanic';organizationId:string;sessionKey:string;isCurrent:()=>boolean};
const identity=(p:Props)=>JSON.stringify([p.organizationId,p.audience,p.sessionKey]);
const causeLabels={manufacturing:'Производственная',installation:'Монтаж',operation:'Эксплуатация',external:'Внешнее воздействие',other:'Другая',unknown:'Не установлена'};
export function FleetPartFailurePanel(p:Props){
  if(!p.enabled||p.audience!=='owner'||!p.isCurrent()||!getToken())return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),seq=useRef(0),working=useRef(false);
  const [busy,setBusy]=useState(false),[hidden,setHidden]=useState(false),[error,setError]=useState(false);
  const [choices,setChoices]=useState<FailureChoice[]|null>(null),[filter,setFilter]=useState(''),[selected,setSelected]=useState('');
  const [consent,setConsent]=useState(false),[result,setResult]=useState<FailureView|null>(null);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.audience==='owner'&&latest.current.isCurrent()&&identity(latest.current)===initial.current&&document.visibilityState==='visible';
  const reset=()=>{seq.current++;working.current=false;setBusy(false);setChoices(null);setResult(null);setSelected('');setConsent(false);setFilter('');setError(false);};
  useEffect(()=>{
    alive.current=true;
    const invalidate=()=>{revoked.current=true;reset();setHidden(true);};
    const visibility=()=>{if(document.visibilityState!=='visible')reset();};
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    document.addEventListener('visibilitychange',visibility);
    return()=>{alive.current=false;seq.current++;window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const start=()=>{if(!current()||working.current)return null;working.current=true;setBusy(true);setError(false);setResult(null);return ++seq.current;};
  const finish=(n:number)=>{if(current()&&seq.current===n){working.current=false;setBusy(false);}};
  const load=async()=>{
    const n=start();if(n===null)return;
    setChoices(null);setSelected('');setConsent(false);
    try{
      const raw=await get<unknown>('/api/fleet/parts/failure-reports?scopeId='+encodeURIComponent(p.organizationId));
      if(!current()||seq.current!==n)return;
      const decoded=decodeFailureChoices(raw,p.organizationId);if(decoded===null)throw Error('invalid_failure_catalog');
      setChoices(decoded);
    }catch{if(current()&&seq.current===n)setError(true);}finally{finish(n);}
  };
  const publish=async()=>{
    const choice=choices?.find(x=>x.id===selected);if(!choice||!consent)return;
    const n=start();if(n===null)return;setConsent(false);
    try{
      const raw=await post<unknown>('/api/fleet/parts/failure-report',{scopeId:p.organizationId,reportId:choice.id});
      if(!current()||seq.current!==n)return;
      const decoded=decodeFailureResult(raw,p.organizationId,choice);if(!decoded)throw Error('invalid_failure_result');
      setResult(decoded);
    }catch{if(current()&&seq.current===n)setError(true);}finally{finish(n);}
  };
  if(hidden||revoked.current||getToken()!==token.current||!p.isCurrent())return null;
  const filtered=filterFailureChoices(choices??[],filter);
  const choice=filtered.find(x=>x.id===selected);
  const policy=choice?.policy;
  return <section className="card stack" aria-label="Статистика отказов запчастей">
    <b>Статистика отказов запчастей</b>
    <span className="note">Только подтверждённые установки. Доступны утверждённые выборки; произвольные даты и пороги не задаются.</span>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{choices?'Обновить список отчётов':'Показать доступные отчёты'}</button>
    {busy&&<span role="status">Загрузка…</span>}
    {error&&<span role="alert">Отчёт не получен или доступ ограничен. После сбоя резерв публикации может быть уже использован; автоматического повтора нет.</span>}
    {choices&&<><label className="stack">Производитель, артикул или модификация
      <input value={filter} maxLength={160} disabled={busy} onChange={e=>{setFilter(e.target.value);setSelected('');setConsent(false);setResult(null);setError(false);}}/></label>
      {!filtered.length?<span>Нет доступных отчётов по выбранным данным.</span>:<label className="stack">Утверждённая выборка
        <select value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);setConsent(false);setResult(null);setError(false);}}>
          <option value="">Выберите отчёт</option>
          {filtered.map(x=><option key={x.id} value={x.id}>{x.policy.part.manufacturerId} / {x.policy.part.articleId} / {x.policy.part.variantId} — {x.policy.installedFrom} — {x.policy.installedBefore} (до)</option>)}
        </select></label>}
    </>}
    {policy&&<><span>Установки с {policy.installedFrom} включительно до {policy.installedBefore} не включительно.</span>
      <span>Дата среза: {policy.asOf} (UTC). Порог: {policy.threshold.toLocaleString('ru-RU')} {policy.metric==='days'?'дн.':'км'}.</span>
      <label className="row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>Понимаю, что первый запрос фиксирует отчёт, даже если исходные данные неполные.</label>
      <button className="btn ghost small" type="button" disabled={busy||!consent} onClick={()=>void publish()}>Получить сохранённый или сформировать фиксированный отчёт</button></>}
    {result&&result.status!=='available'&&<span role="status">{result.status==='insufficient_sample'?'Недостаточная выборка: показатели скрыты.':result.status==='partial'?'Неполные данные: статистика не опубликована.':'Источники недоступны: это не означает отсутствие отказов.'}</span>}
    {result?.status==='available'&&<Report report={result.report}/>}
  </section>;
}
function Report({report:r}:{report:Extract<FailureView,{status:'available'}>['report']}){
  return <div className="card stack">
    <b>Подтверждённые установки: {r.confirmedInstallations}</b>
    <span>Отказ до порога: {r.earlyFailure}</span><span>Достигли порога: {r.reachedThreshold}</span>
    <span>Наблюдение продолжается: {r.pendingFollowup}</span><span>Исход неизвестен: {r.unknownOutcome}</span>
    <span>Неподтверждённые установки исключены: {r.excludedUnconfirmed}</span>
    <b>Границы доли отказов в этой выборке</b>
    <span>{r.observedBounds.minimumNumerator}–{r.observedBounds.maximumNumerator} из {r.observedBounds.denominator}</span>
    <span className="note">Верхняя граница учитывает незавершённое наблюдение и неизвестные исходы; это не вероятность отказа для всех деталей.</span>
    <b>Причины подтверждённых ранних отказов</b>
    {r.earlyFailureCauses?Object.entries(r.earlyFailureCauses).map(([k,n])=><span key={k}>{causeLabels[k as keyof typeof causeLabels]}: {n}</span>):<span>Разбивка скрыта для защиты малой выборки.</span>}
    <span className="note">Не является рейтингом производителя, заключением о виновности, гарантией или допуском к эксплуатации.</span>
  </div>;
}
