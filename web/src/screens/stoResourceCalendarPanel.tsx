import {useState} from 'react';
import {calendarDays,dayLoad} from './stoResourceCalendar.ts';
import type {ResourceView} from './stoResourceWorkspaceView.ts';
export function StoResourceCalendarPanel({data}:{data:ResourceView}){
  const days=calendarDays(data.asOf);
  const [selected,setSelected]=useState(days[0]);
  const day=days.includes(selected)?selected:days[0];
  return <details className="card flat">
    <summary><b>Календарь загрузки по часам</b></summary>
    <div className="stack">
      <label>День (МСК)<select className="field" value={day} onChange={e=>setSelected(e.target.value)}>
        {days.map(d=><option key={d} value={d}>{d.split('-').reverse().join('.')}</option>)}
      </select></label>
      <span className="note">Число разных постов и работников с планами, пересекающими час. Не фактическая занятость, не одновременная пиковая нагрузка и не свободные места. Другие филиалы и рабочие смены не учтены.</span>
      {dayLoad(data,day).map(h=><div key={h.hour} className="row" style={{justifyContent:'space-between'}}>
        <span>{String(h.hour).padStart(2,'0')}:00–{String(h.hour+1).padStart(2,'0')}:00</span>
        {h.coverage==='past_not_loaded'?<span className="note">Прошедшее время не загружено</span>:
          <span>Посты: {h.bayCount} · Работники: {h.workerCount}{h.unknownWorkerAssignments>0?' · без подтверждённых прав: '+h.unknownWorkerAssignments:''}{h.coverage==='remaining_hour'?' (остаток часа)':''}</span>}
      </div>)}
    </div>
  </details>;
}
