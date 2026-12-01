import {useState} from 'react';
import {usePrivateRead} from './privateRead20261124.ts';
import {mechanicDeskApi as api,type MaintenanceItem,type RepairItem} from './fleetMechanicDeskApi.ts';

const dueLabels={unknown:'Срок неизвестен',upcoming:'Приближается срок',due_today:'Срок сегодня',overdue:'Просрочено',scheduled:'Запланировано'};
const phaseLabels={active:'Активная заявка',pending:'Ожидает начала',closed:'Закрытая заявка',not_completed:'Не завершена',unknown:'Неизвестный статус'};
const statuses:Record<string,string>={searching:'Поиск исполнителя',awaiting_owner:'Ожидает решения владельца',
  accepted:'Принята',en_route:'В пути',arrived:'На месте',working:'В работе',awaiting_confirmation:'Ожидает подтверждения',
  completed:'Закрыта',cancelled:'Отменена',no_performer:'Исполнитель не найден',new:'Новая запись',clarify:'Уточнение',
  declined:'Отклонена',expected:'Ожидается прибытие',diagnostics:'Диагностика',in_work:'В работе',
  waiting_part:'Ожидаются детали',agreeing:'Согласование',ready:'Готовность по заявке',invoiced:'Ожидает закрытия',
  closed:'Закрыта',disputed:'Спор'};
function MaintenanceCard({item}:{item:MaintenanceItem}){
  return <article className="card stack">
    <strong>{item.kind==='maintenance'?'Плановое ТО':'Техосмотр'}</strong>
    {item.state==='unavailable'?<p>Актуальная дата не предоставлена.</p>:<>
      <p>{dueLabels[item.status]} · {item.dueOn??'Дата не указана'}</p>
      {item.daysRemaining!==null&&<p className="note">{item.daysRemaining<0?
        'Дней после плановой даты: '+Math.abs(item.daysRemaining):'Дней до плановой даты: '+item.daysRemaining}</p>}
    </>}
  </article>;
}
function Maintenance({org,vehicleId}:{org:string;vehicleId:string}){
  const read=usePrivateRead(()=>api.maintenance(org,vehicleId),JSON.stringify([org,vehicleId,'maintenance']));
  return <div className="stack">
    {read.loading?<p role="status">Проверяем сроки…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>
        <p className="note">Календарь: {read.data.today} · {read.data.timeZone}</p>
        {read.data.items.map(item=><MaintenanceCard key={item.kind} item={item}/>)}
      </>}
    <button className="btn ghost" type="button" onClick={()=>void read.reload()}>Обновить сроки</button>
    <p className="note">Сроки из разрешённых записей владельца. Не подтверждают выполнение ТО или допуск ТС.</p>
  </div>;
}
function RepairCard({item}:{item:RepairItem}){
  return <article className="card stack">
    <strong>{item.source==='roadside'?'Выездной ремонт':'Ремонт на СТО'}</strong>
    <p>{phaseLabels[item.phase]} · {statuses[item.status]??'Неизвестное состояние'}</p>
    <p className="note">Создана: {new Date(item.createdAt).toLocaleString('ru-RU')}</p>
    {item.plannedOn&&<p>Плановая дата: {item.plannedOn}</p>}
    {item.closedAt&&<p>Дата закрытия: {new Date(item.closedAt).toLocaleString('ru-RU')}</p>}
  </article>;
}
function Repairs({org,vehicleId}:{org:string;vehicleId:string}){
  const [filter,setFilter]=useState<'all'|'active'>('active');
  const read=usePrivateRead(()=>api.repairs(org,vehicleId,filter),JSON.stringify([org,vehicleId,filter]));
  return <div className="stack">
    <label className="stack"><span>Заявки и записи на СТО</span><select className="field" value={filter}
      onChange={e=>setFilter(e.target.value as 'active'|'all')}>
      <option value="active">Активные и ожидающие начала</option><option value="all">Доступная история</option>
    </select></label>
    {read.loading?<p role="status">Загружаем разрешённые записи…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>
        {!read.data.items.length&&<p>Нет доступных записей по выбранному фильтру.</p>}
        {read.data.items.map(item=><RepairCard key={item.key} item={item}/>)}
        {read.data.truncated&&<p className="note">Показана ограниченная выборка. Это не полный архив.</p>}
      </>}
    <button type="button" className="btn ghost" onClick={()=>void read.reload()}>Обновить список</button>
    <p className="note">Только явно разрешённые записи. Закрытая заявка не означает, что неисправность устранена.</p>
  </div>;
}
export function MechanicServicePanels({org,vehicleId,maintenanceEnabled,repairsEnabled}:{
  org:string;vehicleId:string;maintenanceEnabled:boolean;repairsEnabled:boolean;
}){
  const [showMaintenance,setShowMaintenance]=useState(false),[showRepairs,setShowRepairs]=useState(false);
  return <>
    <section className="card stack"><h3>Активные ремонты и история</h3>
      {repairsEnabled?<><button className="btn ghost" type="button" onClick={()=>setShowRepairs(v=>!v)}>
        {showRepairs?'Скрыть':'Показать разрешённые ремонты'}</button>
        {showRepairs&&<Repairs org={org} vehicleId={vehicleId}/>}</>:<p>Источник пока не подключён.</p>}
    </section>
    <section className="card stack"><h3>Ближайшие ТО и техосмотр</h3>
      {maintenanceEnabled?<><button className="btn ghost" type="button" onClick={()=>setShowMaintenance(v=>!v)}>
        {showMaintenance?'Скрыть':'Проверить плановые сроки'}</button>
        {showMaintenance&&<Maintenance org={org} vehicleId={vehicleId}/>}</>:<p>Источник пока не подключён.</p>}
    </section>
  </>;
}
