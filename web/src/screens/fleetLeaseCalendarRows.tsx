import {leaseCalendarView,leaseCalendarGroups,type LeaseCalendarContext,type LeaseCalendarEnvelope} from './fleetLeaseCalendarView.ts';

type Props={
  current:LeaseCalendarContext|null;envelope:LeaseCalendarEnvelope|null;
  nowMs:number;foreground:boolean;
  // Labels must come from the same authorized parent fleet snapshot.
  vehicleLabels:ReadonlyMap<string,string>;
};
const statusLabel={upcoming:'Предстоящий срок',due_today:'Срок сегодня',overdue:'Дата истекла'};
const format=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});

/** Passive candidate for the existing calendar, not a new navigation screen.
 * Parent must clear context on auth/role/scope/network change and rerender at
 * expiry, including background/foreground transitions. No private local cache.
 */
export function FleetLeaseCalendarRows({current,envelope,nowMs,foreground,vehicleLabels}:Props){
  const view=leaseCalendarView(current,envelope,nowMs,foreground);
  if(view.status==='hidden')return null;
  return <section className="stack" aria-label="Сроки аренды и лизинга">
    <h3>Сроки аренды и лизинга</h3>
    <p className="note">Подтверждённые даты договоров. Истечение даты само по себе не прекращает договор и не меняет права.</p>
    {view.status==='unavailable'?<p role="status" className="note">Сроки сейчас недоступны. Обновите календарь.</p>:<>
      {view.truncated&&<p role="status" className="note">Показаны первые 500 сроков. Сузьте период.</p>}
      {view.unknown>0&&<p className="note">В автопарке есть договоры без подтверждённой даты: {view.unknown}.</p>}
      {view.items.length===0&&<p className="note">В выбранном периоде подтверждённых дат нет.</p>}
      {leaseCalendarGroups(view).map(group=><section className="stack" key={group.day}>
        <h4>{format.format(new Date(group.day+'T00:00:00Z'))}</h4>
        <div className="rows">{group.items.map(item=><div className="list-item" key={item.id}>
          <div className="stack" style={{gap:4,minWidth:0,overflowWrap:'anywhere'}}>
            <b>{item.kind==='rental'?'Окончание аренды':'Окончание лизинга'}</b>
            <span className="note">{vehicleLabels.get(item.vehicle_id)||'Техника не уточнена'}</span>
            <span className="note">Подтверждённая дата договора · не запись на обслуживание</span>
          </div>
          <span className="pill">{statusLabel[item.status]}</span>
        </div>)}</div>
      </section>)}
    </>}
  </section>;
}
