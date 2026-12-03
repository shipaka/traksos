import {useCallback,useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {API_URL,getToken,onEvent} from '../api.ts';
import {FleetLeaseCalendarRows} from './fleetLeaseCalendarRows.tsx';
import {useFleetLeaseCalendar} from './useFleetLeaseCalendar.ts';
import {validLeaseCalendarContext,type LeaseCalendarContext} from './fleetLeaseCalendarView.ts';
import {createFleetLeasePreferenceCabinetRoot,FleetLeasePreferenceCabinet} from './fleetLeasePreferenceCabinet.tsx';
import type {FleetLeasePreferenceRoot} from './fleetLeasePreferenceRoot.ts';
import {discoverLeaseWorkspace,readLeaseWorkspaceCalendar,type LeaseWorkspaceTransport} from './fleetLeaseWorkspaceTransport.ts';
import {FleetLeaseWorkspaceSession,leaseWorkspaceDefaultRange} from './fleetLeaseWorkspaceSession.ts';
import {leaseWorkspaceRangePreset,type LeaseWorkspacePreset} from './fleetLeaseWorkspaceFilters.ts';

const now=()=>Math.floor(performance.now());
const available=()=>document.visibilityState==='visible'&&document.hasFocus()&&navigator.onLine!==false;
const transport=(token:string,current:()=>boolean):LeaseWorkspaceTransport=>({
  token,current,now,origin:location.origin,apiBase:API_URL,fetch:(url,options)=>window.fetch(url,options)
});
// No labels from a different legacy or stale fleet snapshot.
// The bound response supplies exact current brand/model, or a safe fallback.
const labels=new Map<string,string>();
export function FleetLeaseWorkspace({actorId}:{actorId:string}){
  const [session]=useState(()=>new FleetLeaseWorkspaceSession({actorId,token:getToken,available,now,
    discover:(token,actor,generation,current)=>discoverLeaseWorkspace(transport(token,current),actor,generation),
    read:(token,c,current)=>readLeaseWorkspaceCalendar(transport(token,current),c)}));
  const snapshot=useSyncExternalStore(session.subscribe,session.snapshot,session.snapshot);
  const [root,setRoot]=useState<FleetLeasePreferenceRoot|null>(null);
  const [range,setRange]=useState({from:'',to:''});
  useLayoutEffect(()=>{
    const preference=createFleetLeasePreferenceCabinetRoot(()=>session.identity());
    setRoot(preference);
    const invalidate=()=>{session.invalidate();preference.invalidate();};
    const visibility=()=>{if(!available())invalidate();};
    const connection=(e:Event)=>{if((e as CustomEvent<{online?:boolean}>).detail?.online===false)invalidate();};
    const events=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired','blur','offline','pagehide'];
    events.forEach(e=>window.addEventListener(e,invalidate));
    window.addEventListener('traksos-connection',connection);
    document.addEventListener('visibilitychange',visibility);
    const unbind=onEvent(e=>{if(['fleet','fleet_staff','profile','vehicle','lease'].includes(e?.type))invalidate();});
    const timer=window.setInterval(()=>{
      const previous=session.snapshot().proof;session.expire();
      if(previous&&!session.snapshot().proof)preference.invalidate();
    },500);
    return ()=>{
      events.forEach(e=>window.removeEventListener(e,invalidate));
      window.removeEventListener('traksos-connection',connection);
      document.removeEventListener('visibilitychange',visibility);
      unbind();window.clearInterval(timer);session.invalidate();preference.dispose();
    };
  },[session]);
  const proof=session.proof();
  const raw:LeaseCalendarContext|null=proof?{
    capability:'fleet_lease_calendar_owner',actorId:proof.actorId,sessionEpoch:proof.sessionEpoch,
    scopeEpoch:proof.scopeEpoch,generation:proof.generation,...range}:null;
  const grant=validLeaseCalendarContext(raw)?raw:null;
  const read=useCallback((c:LeaseCalendarContext)=>session.read(c),[session]);
  const calendar=useFleetLeaseCalendar(grant,read);
  async function confirm(){
    if(session.snapshot().pending)return;
    root?.invalidate();
    const p=await session.confirm();
    if(p){setRange(leaseWorkspaceDefaultRange(p.today));root?.refresh();}
  }
  function preset(value:LeaseWorkspacePreset){
    const p=session.proof();if(p)setRange(leaseWorkspaceRangePreset(p.today,value));
  }
  return <section className="fleet-mobile-block stack" aria-label="Аренда и лизинг">
    <h2>Аренда и лизинг</h2>
    <p className="note">Календарь подтверждённых сроков и настройки напоминаний владельца. Даты не прекращают договор автоматически.</p>
    {!proof?<div className="stack">
      <p role="status" className="note">{snapshot.pending?'Проверяем доступ…':snapshot.failed?
        'Доступ к подтверждённым срокам сейчас недоступен. Повторите проверку.':'Для просмотра подтвердите текущий доступ.'}</p>
      <button type="button" className="btn ghost" disabled={snapshot.pending} onClick={()=>void confirm()}>Проверить доступ</button>
    </div>:<>
      <p className="note">Дата расчёта — {proof.today} (Москва).</p>
      <div className="fleet-mobile-actions" aria-label="Быстрый выбор периода">
        {([['today','Сегодня'],['past','Прошедшие 30 дней'],['next','Ближайшие 30 дней'],['around','61 день']] as const).map(([v,label])=><button type="button" className="btn ghost small" key={v}
          disabled={calendar.loading} onClick={()=>preset(v)}>{label}</button>)}
      </div>
      <div className="fleet-mobile-fields">
        <label className="stack">С<input className="field" type="date" value={range.from}
          onChange={e=>setRange(v=>({...v,from:e.target.value}))}/></label>
        <label className="stack">По<input className="field" type="date" value={range.to}
          onChange={e=>setRange(v=>({...v,to:e.target.value}))}/></label>
      </div>
      {!grant?<p role="status" className="note">Выберите корректный период до 62 дней.</p>:null}
      <button type="button" className="btn ghost" disabled={!grant||calendar.loading||calendar.requiresGrant}
        onClick={()=>void calendar.refresh()}>{calendar.loading?'Загружаем сроки…':'Показать сроки'}</button>
      {calendar.requiresGrant&&<button type="button" className="btn ghost" disabled={snapshot.pending}
        onClick={()=>void confirm()}>Обновить доступ</button>}
      {calendar.loading?<p role="status" className="note">Загружаем подтверждённые даты…</p>:
        <FleetLeaseCalendarRows key={proof.generation} current={calendar.current} envelope={calendar.envelope}
          foreground={calendar.foreground} nowMs={calendar.nowMs} vehicleLabels={labels} withFilters/>}
      <FleetLeasePreferenceCabinet enabled root={root}/>
      <p className="note">При смене доступа или истечении проверки данные скрываются. Для настроек требуется отдельное подтверждение.</p>
    </>}
  </section>;
}
