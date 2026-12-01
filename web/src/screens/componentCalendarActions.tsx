import {useEffect,useRef,useState} from 'react';
import {get,put,post,getToken} from '../api.ts';
import {calendarTaskScope,calendarTaskOpenPath,decodePreferences,taskOpenResult,type CalendarCapability,type PreferenceSnapshot} from './componentCalendarActionsView.ts';
function useFence(cap:CalendarCapability){
  const latest=useRef(cap);latest.current=cap;
  const token=useRef(getToken()),generation=useRef(0),alive=useRef(false);
  const [epoch,setEpoch]=useState(0);
  useEffect(()=>{
    alive.current=true;
    const invalidate=()=>{generation.current++;setEpoch(generation.current);};
    window.addEventListener('traksos-auth-external-change',invalidate);window.addEventListener('traksos-auth-expired',invalidate);
    document.addEventListener('visibilitychange',invalidate);
    return()=>{alive.current=false;generation.current++;window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);document.removeEventListener('visibilitychange',invalidate);};
  },[]);
  const current=(n=generation.current)=>alive.current&&n===generation.current&&!!token.current&&token.current===getToken()&&
    document.visibilityState==='visible'&&latest.current.enabled&&latest.current.isCurrent()&&
    latest.current.organizationId===cap.organizationId&&latest.current.membershipId===cap.membershipId&&latest.current.sessionKey===cap.sessionKey;
  return {current,generation,epoch};
}
export function CalendarComponentOpenTask({cap,rowKey}:{cap:CalendarCapability;rowKey:string}){
  const f=useFence(cap),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState(false);
  const lock=useRef(false),pending=useRef<string|null>(null);
  useEffect(()=>{lock.current=false;pending.current=null;setBusy(false);setDone(false);setError(false);},[f.epoch]);
  const s=calendarTaskScope(rowKey,cap.organizationId);
  if(!s||!cap.enabled||!cap.canOpenTask||!cap.isCurrent())return null;
  const open=async()=>{
    if(!f.current()||lock.current||!cap.canOpenTask)return;
    const n=f.generation.current;lock.current=true;setBusy(true);setError(false);
    try{
      pending.current??=crypto.randomUUID();
      const raw=await post<unknown>(calendarTaskOpenPath(s),{eventId:pending.current,expectedVersion:0,action:{kind:'opened',plannedAtMs:null}});
      if(!f.current(n))return;
      if(!taskOpenResult(raw,rowKey))throw Error('task_not_confirmed');
      setDone(true);pending.current=null;
    }catch{if(f.current(n))setError(true);}
    finally{if(f.current(n)){lock.current=false;setBusy(false);}}
  };
  return <div className="stack">
    <button className="btn ghost small" type="button" disabled={busy||done} onClick={()=>void open()}>
      {done?'Задача создана / найдена':busy?'Проверяем…':pending.current?'Повторить запрос':'Создать задачу без даты'}
    </button>
    {error&&<span role="alert">Создание не подтверждено. Возможно, задача уже существует; проверьте рабочий стол.</span>}
  </div>;
}
export function CalendarReminderSettings({cap}:{cap:CalendarCapability}){
  const f=useFence(cap),[snapshot,setSnapshot]=useState<PreferenceSnapshot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [days,setDays]=useState(''),lock=useRef(false);
  useEffect(()=>{lock.current=false;setSnapshot(null);setBusy(false);setError(false);setDays('');},[f.epoch]);
  if(!cap.enabled||!cap.isCurrent())return null;
  const path='/api/fleet/organizations/'+cap.organizationId+'/component-reminder-preferences';
  const request=async(save:boolean)=>{
    if(!f.current()||lock.current)return;
    const n=f.generation.current;lock.current=true;setBusy(true);setError(false);
    try{
      let raw:unknown;
      if(save&&snapshot){
        const d=days.trim()?days.split(',').map(x=>{const t=x.trim();return /^\d{1,3}$/.test(t)?Number(t):NaN;}):[];
        if(d.length>12||d.some(x=>!Number.isInteger(x)||x<0||x>366)||new Set(d).size!==d.length)throw Error('invalid_days');
        raw=await put<unknown>(path,{expectedRevision:snapshot.revision,preferences:{...snapshot.preferences,dateLeadDays:d}});
      }else raw=await get<unknown>(path);
      if(!f.current(n))return;
      const decoded=decodePreferences(raw,cap);if(!decoded||(save&&snapshot&&decoded.revision!==snapshot.revision+1))throw Error('invalid_preferences');
      setSnapshot(decoded);setDays(decoded.preferences.dateLeadDays.join(', '));
    }catch{if(f.current(n)){setSnapshot(null);setError(true);}}
    finally{if(f.current(n)){lock.current=false;setBusy(false);}}
  };
  const change=(key:'inboxEnabled'|'mileageUpcoming'|'mileageReached',value:boolean)=>
    setSnapshot(s=>s?{...s,preferences:{...s.preferences,[key]:value}}:null);
  return <section className="card stack" aria-label="Напоминания об обслуживании компонентов">
    <b>Напоминания об обслуживании компонентов</b>
    <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void request(false)}>Загрузить настройки</button>
    {error&&<span role="alert">Настройки не подтверждены. Загрузите снова.</span>}
    {snapshot&&<>
      <label><input type="checkbox" checked={snapshot.preferences.inboxEnabled} disabled={busy} onChange={e=>change('inboxEnabled',e.target.checked)}/> Получать напоминания</label>
      <label>За сколько дней (через запятую, 0 — в день срока)<input value={days} disabled={busy} maxLength={60} placeholder="30, 14, 7, 1" onChange={e=>setDays(e.target.value)}/></label>
      <label><input type="checkbox" checked={snapshot.preferences.mileageUpcoming} disabled={busy} onChange={e=>change('mileageUpcoming',e.target.checked)}/> При приближении интервала по пробегу</label>
      <label><input type="checkbox" checked={snapshot.preferences.mileageReached} disabled={busy} onChange={e=>change('mileageReached',e.target.checked)}/> При наступлении интервала по пробегу</label>
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void request(true)}>Сохранить настройки</button>
      <span className="note">Настройки действуют только для текущего членства в организации. Запись на СТО автоматически не создаётся.</span>
    </>}
  </section>;
}
