import {useState} from 'react';
import {usePrivateRead} from './privateRead20261124.ts';
import {mechanicDeskApi as api,type TaskOverview,type TaskItem,type TaskFilter,type TaskDeadline,type TaskStatus} from './fleetMechanicDeskApi.ts';

const status:Record<TaskStatus,string>={proposed:'На согласовании',approved:'Согласовано',in_progress:'В работе',
  reported:'Отчёт передан',closed:'Закрыто',rejected:'Отклонено'};
const deadlines:Record<TaskDeadline,string>={awaiting_decision:'Ожидает решения владельца',reported:'Ожидает закрытия',
  closed:'Завершённое поручение',overdue:'Плановый срок прошёл',due_today:'Срок сегодня',
  scheduled:'Запланировано',no_date:'Срок не указан'};
const filters:Record<TaskFilter,string>={all:'Все поручения',active:'Согласованные и в работе',
  overdue:'Просроченные',due_today:'На сегодня',scheduled:'Будущие',no_date:'Без срока',
  awaiting_decision:'На согласовании',reported:'С отчётом',closed:'Закрытые и отклонённые'};
function TaskCard({item}:{item:TaskItem}){
  return <article className="card stack">
    <strong>{item.work}</strong>
    <p>{status[item.status]} · редакция {item.revision}</p>
    <p role={item.deadline==='overdue'?'status':undefined}>{deadlines[item.deadline]}</p>
    <p className="note">Плановый срок: {item.dueOn??'Не указан'}</p>
  </article>;
}
export function MechanicTaskPanel({org,vehicleId,overview}:{
  org:string;vehicleId:string;overview:TaskOverview;
}){
  const [expanded,setExpanded]=useState(false);
  return <section className="card stack">
    <h3>Внутренние технические задачи</h3>
    {overview.state==='not_enabled'?<p>Раздел ожидает подключения полномочий.</p>:
      overview.state==='unavailable'?<p>Доступ к задачам не предоставлен.</p>:
      overview.state==='calendar_unavailable'?<p>Календарь организации не настроен.</p>:
      overview.state==='available'&&<>
        <p className="note">Дата организации: {overview.today} · {overview.timeZone}</p>
        <p>Согласованные и в работе — первая страница</p>
        {!overview.items.length&&<p>Нет доступных активных поручений.</p>}
        {overview.items.map(item=><TaskCard key={item.taskId} item={item}/>)}
        {overview.nextAfter&&<p className="note">Есть другие поручения. Откройте полный список.</p>}
        <button className="btn ghost" type="button" onClick={()=>setExpanded(!expanded)}>
          {expanded?'Скрыть список':'Все задачи и календарь поручений'}
        </button>
        {expanded&&<TaskList org={org} vehicleId={vehicleId}/>}
      </>}
    <p className="note">Плановые сроки поручений, не календарь обязательного ТО и не подтверждение ремонта.</p>
  </section>;
}
function TaskList({org,vehicleId}:{org:string;vehicleId:string}){
  const [filter,setFilter]=useState<TaskFilter>('all'),[day,setDay]=useState(''),[after,setAfter]=useState<string|null>(null);
  const read=usePrivateRead(()=>api.tasks(org,vehicleId,filter,after,day),
    JSON.stringify([org,vehicleId,filter,after,day]));
  return <section className="stack">
    <label className="stack"><span>Состояние и срок</span>
      <select className="field" value={filter} onChange={e=>{setAfter(null);setFilter(e.target.value as TaskFilter)}}>
        {Object.entries(filters).map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select>
    </label>
    <label className="stack"><span>Календарная дата согласованного поручения (необязательно)</span>
      <input className="field" type="date" value={day} onChange={e=>{setAfter(null);setDay(e.target.value)}}/>
    </label>
    {day&&<button className="btn ghost" type="button" onClick={()=>{setAfter(null);setDay('')}}>Сбросить дату</button>}
    {read.loading?<p role="status">Проверяем задачи…</p>:read.error?
      <div role="alert" className="stack"><p>{read.error}</p>
        <button className="btn ghost" type="button" onClick={()=>void read.reload()}>Повторить</button></div>:
      read.data&&<>
        <p className="note">{read.data.today} · {read.data.timeZone}</p>
        {!read.data.items.length&&<p>Нет доступных поручений по выбранным условиям.</p>}
        {read.data.items.map(item=><TaskCard key={item.taskId} item={item}/>)}
        {after&&<button className="btn ghost" type="button" onClick={()=>setAfter(null)}>К первой странице</button>}
        {read.data.nextAfter&&<button className="btn ghost" type="button"
          onClick={()=>setAfter(read.data!.nextAfter)}>Следующая страница</button>}
      </>}
  </section>;
}
