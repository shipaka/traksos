import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeReadinessTimeline,readinessSpanLabels,type TimelineRequest,type Span} from './fleetReadinessTimelineView.ts';
type Props={enabled:boolean;sessionKey:string;request:TimelineRequest;vehicleLabel:string;isCurrent:()=>boolean;load:(r:TimelineRequest)=>Promise<unknown>};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.request]);
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const hours=(v:number)=>(v/3600000).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ч';
export function FleetReadinessTimelinePanel(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),seq=useRef(0);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [result,setResult]=useState<ReturnType<typeof decodeReadinessTimeline>>(null),[filter,setFilter]=useState<Span['state']|'all'>('all');
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;seq.current++;setHidden(true);setResult(null);};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;seq.current++;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const load=async()=>{
    if(!current())return;const n=++seq.current;
    setBusy(true);setFailed(false);setResult(null);
    try{
      const raw=await latest.current.load({...p.request});if(!current()||seq.current!==n)return;
      const decoded=decodeReadinessTimeline(raw,p.request);if(!decoded)throw Error('invalid_timeline');setResult(decoded);
    }catch{if(current()&&seq.current===n)setFailed(true);}
    finally{if(current()&&seq.current===n)setBusy(false);}
  };
  if(hidden||revoked.current||token.current!==getToken()||!p.isCurrent())return null;
  const t=result?.timeline,rows=t?.spans.filter(s=>filter==='all'||s.state===filter)??[];
  return <section className="card stack" aria-label="История технического состояния">
    <b>Техническое состояние · {p.vehicleLabel}</b>
    <span className="note">{date(p.request.fromMs)} — {date(p.request.toMs)} (МСК). Фактические интервалы, не план ремонтов и не допуск к эксплуатации.</span>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{result?'Обновить историю':'Показать историю'}</button>
    {busy&&<span role="status">Загрузка…</span>}{failed&&<span role="alert">История не подтверждена. Проверьте доступ и обновите данные.</span>}
    {result?.status==='unavailable'&&<span className="note">История недоступна для выбранного периода.</span>}
    {t&&<>
      <b>Подтверждённый простой: {hours(t.summary.downMs)}</b>
      <span>Готовность: {t.summary.readinessPct===null?'Нет данных':t.summary.readinessPct+'%'}</span>
      <span>Покрытие: {t.summary.coveragePct===null?'Нет данных':t.summary.coveragePct+'%'}</span>
      <span>Неизвестное время: {hours(t.summary.unknownMs)} (в том числе конфликт: {hours(t.summary.conflictMs)})</span>
      <label className="stack">Показать интервалы<select value={filter} onChange={e=>setFilter(e.target.value as Span['state']|'all')}>
        <option value="all">Все</option>{Object.entries(readinessSpanLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      {!rows.length&&<p>Нет интервалов выбранного типа.</p>}
      {rows.map(s=><article className="stack" key={s.fromMs}><b>{readinessSpanLabels[s.state]}</b>
        <span>{date(s.fromMs)} — {date(s.toMs)}</span><span className="note">{hours(s.toMs-s.fromMs)}</span></article>)}
    </>}
  </section>;
}
