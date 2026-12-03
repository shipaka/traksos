import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {api,getToken,onEvent} from '../api.ts';
import {FleetDefectDeadlineWorkspace} from './fleetDefectDeadlineWorkspace.tsx';
import {decodeDeadlineCapability,deadlineCapabilityPath,validDeadlineCabinetScope,type DeadlineCabinetScope} from './fleetDefectDeadlineCapabilityView.ts';

import type {DeadlineCabinetMemory} from './fleetDefectDeadlineCabinetMemory.ts';

type Props={enabled?:boolean;scope:DeadlineCabinetScope;isCurrent:()=>boolean;memory:DeadlineCabinetMemory;generation:number;beginRead:()=>()=>void};
const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
const keyOf=(s:DeadlineCabinetScope)=>JSON.stringify([s.organizationId,s.membershipId,s.audience]);
export function FleetDefectDeadlineCabinetSlot(p:Props){
  if(p.enabled!==true||!validDeadlineCabinetScope(p.scope)||!getToken()||!p.isCurrent()||document.visibilityState==='hidden')return null;
  return <Slot key={keyOf(p.scope)+':'+p.generation} {...p}/>;
}
function Slot(p:Props){
  const latest=useRef(p);latest.current=p;
  const key=useRef(keyOf(p.scope)),token=useRef(getToken()),live=useRef(false),retired=useRef(false),seq=useRef(0);
  const [cap,setCap]=useState(false),[busy,setBusy]=useState(false),[denied,setDenied]=useState(false);
  const current=()=>live.current&&!retired.current&&!!token.current&&getToken()===token.current&&
    latest.current.enabled===true&&keyOf(latest.current.scope)===key.current&&latest.current.isCurrent()&&
    latest.current.memory.isCurrent(latest.current.generation)&&
    document.visibilityState!=='hidden';
  useLayoutEffect(()=>{
    live.current=true;
    const invalidate=()=>{retired.current=true;seq.current++;setCap(false);setBusy(false);};
    const off=onEvent(e=>{if(e.type==='fleet_staff')invalidate();});
    const visibility=()=>{if(document.visibilityState==='hidden')invalidate();};
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);
    return()=>{live.current=false;seq.current++;off();
      for(const e of authEvents)window.removeEventListener(e,invalidate);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const refresh=async()=>{
    if(!current())return;const n=++seq.current,s={...latest.current.scope};
    setCap(false);setDenied(false);setBusy(true);
    const finish=p.beginRead();
    try{
      const data=await api<unknown>('GET',deadlineCapabilityPath(s));
      if(!current()||n!==seq.current)return;
      if(!decodeDeadlineCapability(data,s)||!p.memory.open(p.generation,s)){p.memory.forget(p.generation,s);setDenied(true);return;}
      setCap(true);
    }catch{if(current()&&n===seq.current){p.memory.forget(p.generation,s);setDenied(true);}}
    finally{finish();if(current()&&n===seq.current)setBusy(false);}
  };
  // Only a prior explicit open may request fresh capability on remount.
  useEffect(()=>{if(p.memory.read(p.generation,p.scope)?.opened)void refresh();},[]);
  if(retired.current||token.current!==getToken()||!p.isCurrent()||!p.memory.isCurrent(p.generation)||document.visibilityState==='hidden')return null;
  return <section className="stack" aria-label="Доступ к контролю неисправностей">
    {!cap&&<button type="button" className="btn ghost" disabled={busy} onClick={()=>void refresh()}>
      {busy?'Проверяем доступ…':'Открыть контроль неисправностей'}
    </button>}
    {denied&&<p role="status" className="note">Раздел недоступен. Проверьте назначение и разрешения.</p>}
    {cap&&<FleetDefectDeadlineWorkspace enabled sessionKey={key.current+':'+seq.current}
      organizationId={p.scope.organizationId} audience={p.scope.audience} isCurrent={current}
      initialPeriod={p.memory.read(p.generation,p.scope)?.period??null}
      initialDraft={p.memory.readDraft(p.generation,p.scope)} beginRead={p.beginRead}
      onDraftChanged={period=>current()&&p.memory.saveDraft(p.generation,p.scope,period)}
      onPeriodApplied={period=>current()&&p.memory.apply(p.generation,p.scope,period)}/>}
  </section>;
}
