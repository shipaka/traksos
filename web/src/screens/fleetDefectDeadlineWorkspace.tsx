import {useLayoutEffect,useRef,useState} from 'react';
import {getToken,onEvent} from '../api.ts';
import {FleetDefectDeadlineConnected} from './fleetDefectDeadlineConnected.tsx';
import {applyDeadlinePeriod,deadlinePreset,type DeadlinePeriod,type DeadlinePreset} from './fleetDefectDeadlinePeriod.ts';
import type {DefectDeadlineRequest} from './fleetDefectDeadlineView.ts';
type Props={
  enabled?:boolean;sessionKey:string;organizationId:string;audience:DefectDeadlineRequest['audience'];
  isCurrent:()=>boolean;
  initialPeriod?:DeadlinePeriod|null;initialDraft?:DeadlinePeriod|null;
  onPeriodApplied?:(period:DeadlinePeriod)=>boolean;onDraftChanged?:(period:DeadlinePeriod)=>boolean;beginRead?:()=>()=>void;
  openDefect?:(scope:{organizationId:string;vehicleId:string;defectId:string})=>void;
};
const keyOf=(p:Props)=>JSON.stringify([p.sessionKey,p.organizationId,p.audience]);
const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
export function FleetDefectDeadlineWorkspace(p:Props){
  if(p.enabled!==true||!p.sessionKey||!p.isCurrent()||!getToken()||document.visibilityState==='hidden')return null;
  return <Workspace key={keyOf(p)} {...p}/>;
}
function Workspace(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(keyOf(p)),retired=useRef(false);
  const [hidden,setHidden]=useState(false);
  const initialRequest=()=>p.initialPeriod?applyDeadlinePeriod({organizationId:p.organizationId,audience:p.audience},p.initialPeriod):null;
  const [draft,setDraft]=useState<DeadlinePeriod>(()=>{if(p.initialDraft)return {...p.initialDraft};const r=initialRequest();return r?{from:r.from,to:r.to}:deadlinePreset(Date.now(),14);});
  const [selected,setSelected]=useState<DefectDeadlineRequest|null>(initialRequest);
  const current=()=>!retired.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled===true&&keyOf(latest.current)===initial.current&&latest.current.isCurrent()&&
    document.visibilityState!=='hidden';
  useLayoutEffect(()=>{
    // Retire this generation immediately. Only host re-confirmation with a
    // new sessionKey may remount; do not silently restore private results.
    const invalidate=()=>{retired.current=true;setHidden(true);setSelected(null);};
    const off=onEvent(e=>{if(e.type==='fleet_staff')invalidate();});
    const visibility=()=>{if(document.visibilityState==='hidden')invalidate();};
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);
    return()=>{off();for(const e of authEvents)window.removeEventListener(e,invalidate);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const scope={organizationId:p.organizationId,audience:p.audience};
  const candidate=applyDeadlinePeriod(scope,draft);
  if(hidden||!current())return null;
  const changeDraft=(period:DeadlinePeriod)=>{if(current()&&(!p.onDraftChanged||p.onDraftChanged(period)))setDraft(period);};
  const choose=(days:DeadlinePreset)=>changeDraft(deadlinePreset(Date.now(),days));
  return <section className="card stack" aria-label="Контроль сроков неисправностей">
    <h3>Контроль сроков неисправностей</h3>
    <p className="note">Просроченные работы и неисправности без срока показаны отдельно. Это не запись в сервис и не допуск машины к эксплуатации.</p>
    <div className="row">{([7,14,30] as const).map(days=><button type="button" className="btn ghost small" key={days}
      onClick={()=>choose(days)}>{days} дней</button>)}</div>
    <form className="stack" onSubmit={e=>{e.preventDefault();if(current()&&candidate&&(!p.onPeriodApplied||p.onPeriodApplied({from:candidate.from,to:candidate.to})))setSelected(candidate);}}>
      <label>Начало периода (МСК)<input type="date" className="field" value={draft.from}
        onChange={e=>changeDraft({...draft,from:e.currentTarget.value})} required/></label>
      <label>Конец периода (МСК)<input type="date" className="field" value={draft.to}
        onChange={e=>changeDraft({...draft,to:e.currentTarget.value})} required/></label>
      {!candidate&&<span role="alert">Укажите корректные даты: не более 62 дней включительно.</span>}
      <button type="submit" className="btn" disabled={!candidate}>Применить период</button>
    </form>
    {selected&&<FleetDefectDeadlineConnected enabled={true} sessionKey={p.sessionKey} request={selected}
      isCurrent={current} openDefect={p.openDefect} autoLoad={true} beginRead={p.beginRead}/>}
  </section>;
}
