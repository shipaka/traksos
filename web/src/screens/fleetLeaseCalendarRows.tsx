import {leaseCalendarView,leaseCalendarGroups,type LeaseCalendarContext,type LeaseCalendarEnvelope} from './fleetLeaseCalendarView.ts';
import {useState} from 'react';
import {filterLeaseWorkspaceRows,leaseWorkspaceCounts,type LeaseWorkspaceFilter} from './fleetLeaseWorkspaceFilters.ts';

type Props={
  current:LeaseCalendarContext|null;envelope:LeaseCalendarEnvelope|null;
  nowMs:number;foreground:boolean;
  // Labels must come from the same authorized parent fleet snapshot.
  vehicleLabels:ReadonlyMap<string,string>;
  withFilters?:boolean;
};
const statusLabel={upcoming:'Предстоящий срок',due_today:'Срок сегодня',overdue:'Дата истекла'};
const format=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});

/** Passive candidate for the existing calendar, not a new navigation screen.
 * Parent must clear context on auth/role/scope/network change and rerender at
 * expiry, including background/foreground transitions. No private local cache.
 */
export function FleetLeaseCalendarRows({current,envelope,nowMs,foreground,vehicleLabels,withFilters=false}:Props){
  const [kind,setKind]=useState<LeaseWorkspaceFilter['kind']>('all');
  const [status,setStatus]=useState<LeaseWorkspaceFilter['status']>('all');
  const view=leaseCalendarView(current,envelope,nowMs,foreground);
  if(view.status==='hidden')return null;
  const counts=leaseWorkspaceCounts(view.items);
  const visible=view.status==='complete'?{...view,items:withFilters?filterLeaseWorkspaceRows(view.items,{kind,status}):view.items}:view;
  return <section className="stack" aria-label="Сроки аренды и лизинга">
    <h3>Сроки аренды и лизинга</h3>
    <p className="note">Подтверждённые даты договоров. Истечение даты само по себе не прекращает договор и не меняет права.</p>
    {view.status==='unavailable'?<p role="status" className="note">Сроки сейчас недоступны. Обновите календарь.</p>:<>
      {view.truncated&&<p role="status" className="note">Показаны первые 500 сроков. Сузьте период.</p>}
      {view.unknown>0&&<p className="note">В автопарке есть договоры без подтверждённой даты: {view.unknown}.</p>}
      {withFilters&&view.items.length>0&&<div className="stack">
        <div className="fleet-mobile-stats" aria-label="Сроки в загруженной выборке">
          <div><strong>{counts.overdue}</strong><small>Дата истекла</small></div>
          <div><strong>{counts.due_today}</strong><small>Сегодня</small></div>
          <div><strong>{counts.upcoming}</strong><small>Предстоят</small></div>
        </div>
        <div className="fleet-mobile-fields">
          <label className="stack">Договор<select className="field" value={kind} onChange={e=>setKind(e.target.value as LeaseWorkspaceFilter['kind'])}>
            <option value="all">Все договоры</option><option value="rental">Аренда</option><option value="leasing">Лизинг</option>
          </select></label>
          <label className="stack">Состояние срока<select className="field" value={status} onChange={e=>setStatus(e.target.value as LeaseWorkspaceFilter['status'])}>
            <option value="all">Все сроки</option><option value="overdue">Дата истекла</option><option value="due_today">Сегодня</option><option value="upcoming">Предстоят</option>
          </select></label>
        </div>
        <p className="note" role="status">Показано {visible.items.length} из {view.items.length} загруженных сроков.</p>
        {(kind!=='all'||status!=='all')&&<button type="button" className="btn ghost small" onClick={()=>{setKind('all');setStatus('all');}}>Сбросить фильтры</button>}
      </div>}
      {view.items.length===0&&<p className="note">В выбранном периоде подтверждённых дат нет.</p>}
      {view.items.length>0&&visible.items.length===0&&<p className="note">Нет сроков по выбранным фильтрам.</p>}
      {leaseCalendarGroups(visible).map(group=><section className="stack" key={group.day}>
        <h4>{format.format(new Date(group.day+'T00:00:00Z'))}</h4>
        <div className="rows">{group.items.map(item=><div className="list-item" key={item.id}>
          <div className="stack" style={{gap:4,minWidth:0,overflowWrap:'anywhere'}}>
            <b>{item.kind==='rental'?'Окончание аренды':'Окончание лизинга'}</b>
            <span className="note">{item.vehicle_label??(item.vehicle_label===undefined?vehicleLabels.get(item.vehicle_id):null)??'Техника не уточнена'}</span>
            <span className="note">Подтверждённая дата договора · не запись на обслуживание</span>
          </div>
          <span className="pill">{statusLabel[item.status]}</span>
        </div>)}</div>
      </section>)}
    </>}
  </section>;
}
