import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeDefectDeadlineCalendar,validDeadlineRequest,deadlinePriorities,deadlineStatuses,
  type DefectDeadlineRequest,type DeadlineRow} from './fleetDefectDeadlineView.ts';
type Props={enabled:boolean;sessionKey:string;request:DefectDeadlineRequest;isCurrent:()=>boolean;
  load:(req:DefectDeadlineRequest)=>Promise<unknown>;autoLoad?:boolean;
  openDefect?:(scope:{organizationId:string;vehicleId:string;defectId:string})=>void};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.request.organizationId,p.request.audience,p.request.from,p.request.to]);
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
type Result=ReturnType<typeof decodeDefectDeadlineCalendar>;
export function FleetDefectDeadlinePanel(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken()||!validDeadlineRequest(p.request))return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),seq=useRef(0);
  const [report,setReport]=useState<Result>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[hidden,setHidden]=useState(false);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;seq.current++;setHidden(true);setReport(null);};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;seq.current++;
      window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const refresh=async()=>{
    if(!current())return;const n=++seq.current;
    const request={...latest.current.request};
    setReport(null);setBusy(true);setFailed(false);
    try{
      const raw=await latest.current.load(request);
      if(!current()||n!==seq.current)return;
      const decoded=decodeDefectDeadlineCalendar(raw,request);
      if(!decoded)throw Error('invalid_deadline_calendar');
      setReport(decoded);
    }catch{if(current()&&n===seq.current)setFailed(true);}
    finally{if(current()&&n===seq.current)setBusy(false);}
  };
  // The composed loader is initialized in its parent layout effect; the
  // session's passive setup above precedes this optional initial read.
  useEffect(()=>{if(p.autoLoad===true)void refresh();},[]);
  if(hidden||revoked.current||token.current!==getToken()||!p.isCurrent())return null;
  const open=(row:DeadlineRow)=>{
    if(!current()||!report?.summary)return;
    const s=report.summary;
    if(![...s.inRange.items,...s.overdueBeforeRange.items,...s.undated.items].some(x=>
      x.vehicleId===row.vehicleId&&x.defectId===row.defectId))return;
    latest.current.openDefect?.({organizationId:report.organizationId,vehicleId:row.vehicleId,defectId:row.defectId});
  };
  const sections=report?.summary?[
    {label:'Просроченные до начала периода',bucket:report.summary.overdueBeforeRange},
    {label:'Сроки в выбранном периоде',bucket:report.summary.inRange},
    {label:'Без назначенного срока',bucket:report.summary.undated},
  ]:[];
  return <section className="card stack" aria-label="Сроки устранения неисправностей">
    <b>Сроки устранения неисправностей</b>
    <span className="note">{p.request.from} — {p.request.to} (МСК). Сроки не являются записью на ремонт.</span>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void refresh()}>{report?'Обновить сроки':'Показать сроки'}</button>
    {busy&&<span role="status">Загрузка…</span>}
    {failed&&<span role="alert">Сроки недоступны. Проверьте доступ и обновите данные.</span>}
    {report&&<>
      <span className="note">Снимок на {date(report.asOfMs)} (МСК). Не является допуском ТС к эксплуатации.</span>
      {report.coverage==='unavailable'?<span>Реестр неисправностей недоступен.</span>:<>
        {report.coverage==='partial'&&<span className="note">Неполные данные: показаны только доступные записи.</span>}
        {report.summary&&<>
          <span>Открытые в доступном реестре: {report.summary.observedOpen} · Просроченные: {report.summary.observedOverdue}</span>
          {report.summary.outsideRange>0&&<span className="note">Другие сроки вне периода: {report.summary.outsideRange}</span>}
          {sections.map(({label,bucket})=><section className="stack" key={label}>
            <b>{label} ({bucket.observedCount})</b>
            {!bucket.items.length&&<span className="note">{report.coverage==='complete'?'Нет записей в этой категории.':'В доступной выборке записей нет.'}</span>}
            {bucket.items.map(row=><article className="card stack" key={row.vehicleId+':'+row.defectId}>
              <b>{row.vehicleLabel}</b><span>{row.description}</span>
              <span>{deadlinePriorities[row.priority]} · {deadlineStatuses[row.status]}{row.overdue?' · Просрочена':''}</span>
              <span className="note">{row.dueMs===null?'Срок не задан':'Срок: '+date(row.dueMs)+' (МСК)'} · {row.assigned?'Ответственный назначен':'Без ответственного'}</span>
              {p.openDefect&&<button type="button" className="btn ghost small" onClick={()=>open(row)}>Неисправность и история</button>}
            </article>)}
            {bucket.more&&<span className="note">Показаны первые 100 записей. Остальные доступны в реестре.</span>}
          </section>)}
        </>}
      </>}
    </>}
  </section>;
}
