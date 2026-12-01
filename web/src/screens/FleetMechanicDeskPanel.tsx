import {useEffect,useLayoutEffect,useState} from 'react';
import {getToken} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {mechanicDeskApi as api,outcomeLabels,statusLabels,type Vehicle,type Revision} from './fleetMechanicDeskApi.ts';

import {MechanicTaskPanel} from './MechanicTaskPanel.tsx';

import {MechanicServicePanels} from './MechanicServicePanels.tsx';

import {FleetDriverReportPanel} from './FleetDriverReportPanel.tsx';

const authEvents=['traksos-auth-external-change','traksos-auth-expired'];
const date=(v:string)=>new Date(v).toLocaleString('ru-RU');

// Separate staged desk, not a new global role or route. The parent must derive
// enabled and organizationId from the approved authenticated organization context.
export function FleetMechanicDeskPanel({accountId,organizationId,enabled=false,driverReportsEnabled=false}:{
  accountId:string;organizationId:string;enabled?:boolean;driverReportsEnabled?:boolean;
}){
  if(!enabled)return null;
  return <SessionDesk key={accountId+':'+organizationId} organizationId={organizationId} accountId={accountId} driverReportsEnabled={driverReportsEnabled}/>;
}
function SessionDesk({organizationId,accountId,driverReportsEnabled}:{organizationId:string;accountId:string;driverReportsEnabled:boolean}){
  const [token]=useState(getToken),[revoked,setRevoked]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useLayoutEffect(()=>{
    const invalidate=()=>setRevoked(true);
    for(const event of authEvents)window.addEventListener(event,invalidate);
    return()=>{for(const event of authEvents)window.removeEventListener(event,invalidate)};
  },[]);
  useEffect(()=>{
    // Discard cached private views on resume; no persistent private cache.
    const recheck=()=>setRefresh(v=>v+1);
    const visibility=()=>{if(document.visibilityState==='visible')recheck()};
    window.addEventListener('focus',recheck);
    document.addEventListener('visibilitychange',visibility);
    return()=>{window.removeEventListener('focus',recheck);document.removeEventListener('visibilitychange',visibility)};
  },[]);
  if(revoked||!token||getToken()!==token)return null;
  return <main className="card stack">
    <h1>Рабочий стол механика</h1>
    <p className="note">Техника, назначенная в выбранной организации. Доступ только к разрешённым техническим данным.</p>
    <button className="btn ghost" type="button" onClick={()=>setRefresh(v=>v+1)}>Обновить рабочий стол</button>
    <Desk key={refresh} org={organizationId} accountId={accountId} driverReportsEnabled={driverReportsEnabled}/>
  </main>;
}
function Desk({org,accountId,driverReportsEnabled}:{org:string;accountId:string;driverReportsEnabled:boolean}){
  const [after,setAfter]=useState<string|null>(null),[selected,setSelected]=useState<Vehicle|null>(null);
  const read=usePrivateRead(()=>api.vehicles(org,after),org+':'+(after??'first'));
  return <section className="stack">
    <h2>Закреплённая техника</h2>
    {read.loading?<p role="status">Загружаем технику…</p>:read.error?
      <div role="alert" className="stack"><p>{read.error}</p>
        <button className="btn ghost" type="button" onClick={()=>{setSelected(null);void read.reload()}}>Повторить</button></div>:
      read.data&&<>
        {read.data.vehicles.length===0&&<p>На этой странице нет закреплённой техники.</p>}
        {read.data.vehicles.map(v=><button type="button" className="btn ghost" key={v.id}
          aria-pressed={selected?.id===v.id} onClick={()=>setSelected(v)}>
          {[v.brand,v.model,v.year].filter(Boolean).join(' · ')}
        </button>)}
        <div className="row">
          {after&&<button type="button" className="btn ghost" onClick={()=>{setSelected(null);setAfter(null)}}>К первой странице</button>}
          {read.data.nextCursor&&<button type="button" className="btn ghost"
            onClick={()=>{setSelected(null);setAfter(read.data!.nextCursor)}}>Следующая страница</button>}
        </div>
        {selected&&read.data.vehicles.some(v=>v.id===selected.id)&&
          <VehicleDesk key={selected.id} org={org} vehicle={selected} accountId={accountId} driverReportsEnabled={driverReportsEnabled} close={()=>setSelected(null)}/>}
      </>}
  </section>;
}
function VehicleDesk({org,vehicle,close,accountId,driverReportsEnabled}:{org:string;vehicle:Vehicle;close:()=>void;accountId:string;driverReportsEnabled:boolean}){
  const [sheet,setSheet]=useState<string|null>(null),[all,setAll]=useState(false);
  const data=usePrivateRead(()=>api.overview(org,vehicle.id),org+':'+vehicle.id);
  return <section className="card stack">
    <h3>{[vehicle.brand,vehicle.model,vehicle.year].filter(Boolean).join(' · ')}</h3>
    <button type="button" className="btn ghost" onClick={close}>К списку техники</button>
    {data.loading?<p role="status">Проверяем доступ…</p>:data.error?
      <div role="alert"><p>{data.error}</p><button className="btn ghost" type="button"
        onClick={()=>{setAll(false);setSheet(null);void data.reload()}}>Повторить</button></div>:
      data.data&&<>
        <h3>Последние осмотры</h3>
        {data.data.defects.state==='unavailable'?<p>Доступ к ведомостям не предоставлен или принадлежность ТС не подтверждена.</p>:
          <>
            {data.data.defects.items.length===0&&<p>Нет доступных ведомостей.</p>}
            {data.data.defects.items.map(item=><button type="button" className="btn ghost" key={item.sheetId}
              aria-pressed={sheet===item.sheetId} onClick={()=>{setAll(false);setSheet(item.sheetId)}}>
              {date(item.observedAt)} · {outcomeLabels[item.outcome]} · {statusLabels[item.status]} · записей дефектов: {item.defectCount}
            </button>)}
            <p className="note">Это результаты осмотров, а не список активных неисправностей или допуск к эксплуатации.</p>
            <button type="button" className="btn ghost" onClick={()=>{setSheet(null);setAll(!all)}}>
              {all?'Скрыть список ведомостей':'Все доступные ведомости'}
            </button>
            {all&&<SheetList org={org} vehicleId={vehicle.id} open={setSheet}/>}
            {sheet&&<SheetHistory key={sheet} org={org} vehicleId={vehicle.id} sheet={sheet} close={()=>setSheet(null)}/>}
          </>}
        <MechanicServicePanels org={org} vehicleId={vehicle.id}
          maintenanceEnabled={data.data.maintenance.state==='separate_read'} repairsEnabled={data.data.repairs.state==='separate_read'}/>
        <MechanicTaskPanel org={org} vehicleId={vehicle.id} overview={data.data.tasks}/>
        <FleetDriverReportPanel accountId={accountId} organizationId={org} vehicleId={vehicle.id}
          enabled={driverReportsEnabled} expectedRole="mechanic"/>
      </>}
  </section>;
}
function SheetList({org,vehicleId,open}:{org:string;vehicleId:string;open:(id:string)=>void}){
  const [after,setAfter]=useState<string|null>(null);
  const read=usePrivateRead(()=>api.sheets(org,vehicleId,after),org+':'+vehicleId+':'+(after??'first'));
  return <div className="card stack">
    {read.loading?<p role="status">Загружаем ведомости…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>
        {read.data.items.length===0&&<p>Нет ведомостей на странице.</p>}
        {read.data.items.map(s=><button type="button" className="btn ghost" key={s.id}
          onClick={()=>open(s.id)}>{date(s.observed_at)} · {statusLabels[s.status]} · редакция {s.revision}</button>)}
        {after&&<button className="btn ghost" type="button" onClick={()=>setAfter(null)}>К первой странице</button>}
        {read.data.nextAfter&&<button className="btn ghost" type="button"
          onClick={()=>setAfter(read.data!.nextAfter)}>Следующая страница</button>}
      </>}
  </div>;
}
function RevisionCard({item}:{item:Revision}){
  return <details className="card stack">
    <summary>Редакция {item.revision} · {statusLabels[item.status]} · {date(item.changedAt)}</summary>
    <p>{outcomeLabels[item.outcome]} · {date(item.observedAt)}</p>
    <p>Пробег: {item.odometerKm===undefined?'Не указан':item.odometerKm.toLocaleString('ru-RU')+' км'}</p>
    {item.defects.map(d=><article className="card stack" key={d.id}>
      <b>{d.component}</b><p>{d.description}</p>
      {d.recommendedWork&&<p>Рекомендации: {d.recommendedWork}</p>}
      <p className="note">Фото в редакции: {d.photoCount}. Просмотр не предоставлен.</p>
    </article>)}
    {item.confirmedAt&&<p>Подтверждена: {date(item.confirmedAt)}</p>}
  </details>;
}
function SheetHistory({org,vehicleId,sheet,close}:{org:string;vehicleId:string;sheet:string;close:()=>void}){
  const [before,setBefore]=useState<number|null>(null);
  const read=usePrivateRead(()=>api.history(org,vehicleId,sheet,before),org+':'+vehicleId+':'+sheet+':'+(before??'latest'));
  return <section className="card stack">
    <h3>Редакции ведомости</h3><button className="btn ghost" type="button" onClick={close}>Закрыть историю</button>
    {read.loading?<p role="status">Загружаем историю…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>
        {read.data.items.map(item=><RevisionCard key={item.revision} item={item}/>)}
        {before!==null&&<button type="button" className="btn ghost" onClick={()=>setBefore(null)}>К актуальной редакции</button>}
        {read.data.nextBefore!==null&&<button type="button" className="btn ghost"
          onClick={()=>setBefore(read.data!.nextBefore)}>Ранние редакции</button>}
      </>}
  </section>;
}
