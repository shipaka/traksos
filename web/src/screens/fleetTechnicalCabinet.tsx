import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {decodeCabinetCapability,technicalWorkspacePath,type CabinetCapability} from './fleetTechnicalCabinetView.ts';
import {FleetTechnicalWorkspacePanel} from './fleetTechnicalWorkspacePanel.tsx';
import {VehicleTechnicalHistoryPanel} from './vehicleTechnicalHistoryPanel.tsx';
import {CalendarReminderSettings} from './componentCalendarActions.tsx';
import type {CalendarCapability} from './componentCalendarActionsView.ts';
export function useFleetTechnicalCapability(actorId:string,enabled=true){
  const token=getToken(),identity=useRef({actorId,token,enabled});
  identity.current={actorId,token,enabled};
  const serial=useRef(0),live=useRef(false),[snapshot,setSnapshot]=useState<{cap:CabinetCapability;token:string;generation:number}|null>(null);
  useEffect(()=>{
    live.current=true;
    const invalidate=()=>{serial.current++;setSnapshot(null);};
    const refresh=async()=>{
      invalidate();if(!enabled||!token||document.visibilityState!=='visible'||!navigator.onLine)return;
      const n=serial.current;
      try{
        const raw=await get<unknown>('/api/fleet/technical-capability');
        if(!live.current||n!==serial.current||getToken()!==token||identity.current.actorId!==actorId)return;
        const cap=decodeCabinetCapability(raw,actorId);
        if(cap)setSnapshot({cap,token,generation:n});
      }catch{/* disabled or inaccessible: existing cabinet is unchanged */}
    };
    const visibility=()=>{if(document.visibilityState==='visible')void refresh();else invalidate();};
    window.addEventListener('traksos-auth-external-change',invalidate);window.addEventListener('traksos-auth-expired',invalidate);
    window.addEventListener('online',refresh);window.addEventListener('offline',invalidate);
    document.addEventListener('visibilitychange',visibility);void refresh();
    return()=>{live.current=false;serial.current++;window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);window.removeEventListener('online',refresh);
      window.removeEventListener('offline',invalidate);document.removeEventListener('visibilitychange',visibility);};
  },[actorId,token,enabled]);
  const current=()=>!!snapshot&&live.current&&enabled&&identity.current.enabled&&identity.current.actorId===snapshot.cap.actorId&&
    identity.current.token===snapshot.token&&getToken()===snapshot.token&&serial.current===snapshot.generation&&
    document.visibilityState==='visible'&&navigator.onLine;
  if(!snapshot||!current())return null;
  const {cap,generation}=snapshot;
  return {cap,isCurrent:current,sessionKey:JSON.stringify([cap.actorId,cap.organizationId,cap.membershipId,generation])};
}
type Binding=NonNullable<ReturnType<typeof useFleetTechnicalCapability>>;
export function calendarCapability(binding:Binding|null):CalendarCapability|undefined{
  if(!binding||!binding.cap.features.calendar||binding.cap.audience!=='owner')return undefined;
  const {cap,isCurrent,sessionKey}=binding;
  return {organizationId:cap.organizationId,membershipId:cap.membershipId,sessionKey,enabled:true,
    canOpenTask:cap.features.tasks,reminderSettingsEnabled:cap.features.reminders,isCurrent};
}
export function FleetTechnicalCabinet({binding}:{binding:Binding}){
  const {cap,isCurrent,sessionKey}=binding,[days,setDays]=useState(30),[end,setEnd]=useState(()=>Date.now());
  if(!isCurrent()||!cap.features.workspace)return null;
  const request={organizationId:cap.organizationId,audience:cap.audience,period:cap.audience==='owner'?
    {fromMs:end-days*86400000,toMs:end}:null};
  const load=(req:typeof request)=>{if(!isCurrent())return Promise.reject(Error('session_changed'));return get<unknown>(technicalWorkspacePath(req));};
  return <section className="stack">
    {cap.audience==='owner'&&<label>Период технической сводки <select value={days} onChange={e=>{setDays(Number(e.target.value));setEnd(Date.now());}}>
      {[30,90,365].map(n=><option key={n} value={n}>{n} дней</option>)}</select></label>}
    <FleetTechnicalWorkspacePanel enabled={true} sessionKey={sessionKey} request={request} isCurrent={isCurrent}
      load={load} taskActionsEnabled={cap.features.tasks}
      openVehicle={cap.audience==='owner'?s=>{if(isCurrent())window.location.hash='#/garage/'+s.vehicleId;}:undefined}/>
    {cap.features.reminders&&<CalendarReminderSettings key={sessionKey} cap={{...cap,sessionKey,enabled:true,canOpenTask:false,isCurrent}}/>}
  </section>;
}
export function FleetTechnicalVehicleHistory({binding,vehicleId}:{binding:Binding;vehicleId:string}){
  const {cap,isCurrent,sessionKey}=binding;
  if(cap.audience!=='owner'||!cap.features.history||!isCurrent())return null;
  return <VehicleTechnicalHistoryPanel enabled={true} organizationId={cap.organizationId} vehicleId={vehicleId}
    sessionKey={sessionKey} isCurrent={isCurrent}/>;
}
