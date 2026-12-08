import { useEffect,useState } from 'react';
import { get } from '../api.ts';
import { SERVICES } from '../dict.ts';
import { go, Loading } from '../ui.tsx';
import { NEEDS } from './base.tsx';
import { usePrivateRead } from './privateRead20261124.ts';
import {PlannedVisitIntentPanel} from './plannedVisitIntentPanel.tsx';
import {PlannedNegotiationPanel} from './plannedVisitNegotiationPanel.tsx';
import {calendarDisplayDays,moscowCivilDay} from './clientArchiveView.ts';

type CalendarItem={
  id:string; number:number; kind:'service'|'roadside'; service:string;
  day:string; brand:string|null; model:string|null;
  requested_time:string|null; confirmed_time:string|null;
  starts_at:string|null; ends_at:string|null; order_id:string|null; order_status?:string|null;
  confirmation:'pending'|'confirmed'|'in_progress'|'ready'|'invoiced'|'disputed'|'cancelled'|'declined'|'completed';
};
type MaintenanceDate={id:string;vehicle_id:string;kind:'maintenance'|'inspection';day:string;brand:string|null;model:string|null;source:'owner_confirmed'};
type CalendarResponse={timezone:string;from:string;to:string;items:CalendarItem[];truncated:boolean;maintenanceDates?:{items:MaintenanceDate[];truncated:boolean}};
const TZ='Europe/Moscow';
const DAY=86400_000;
const dayFormatter=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long',weekday:'short'});
const moscowParts=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'});
const intervalFormatter=new Intl.DateTimeFormat('ru-RU',{timeZone:TZ,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function today(){
  const parts=moscowParts.formatToParts(new Date());
  const part=(name:string)=>parts.find(p=>p.type===name)?.value??'';
  return part('year')+'-'+part('month')+'-'+part('day');
}
function validDay(day:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'1900-01-01'||day>'9999-12-24')return false;
  const t=Date.parse(day+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===day;
}
function shift(day:string,amount:number){return new Date(Date.parse(day+'T00:00:00Z')+amount*DAY).toISOString().slice(0,10);}
function dateLabel(day:string){return dayFormatter.format(new Date(day+'T00:00:00Z'));}
function intervalLabel(instant:string|null){
  if(!instant)return '';
  const d=new Date(instant);
  return Number.isFinite(d.getTime())?intervalFormatter.format(d):'';
}
const stateNames:Record<CalendarItem['confirmation'],string>={
  pending:'Ожидает подтверждения',confirmed:'Подтверждено',in_progress:'Машина в СТО',ready:'Работы завершены',invoiced:'Счёт выставлен',disputed:'Спор по счёту',cancelled:'Отменено',declined:'Отклонено',completed:'Завершено',
};
function timeLabel(item:CalendarItem){
  if(item.kind==='roadside'){
    const from=intervalLabel(item.starts_at),to=intervalLabel(item.ends_at);
    return from&&to?(item.confirmation==='confirmed'?'Резерв: ':'Интервал: ')+from+' — '+to:'Время не указано';
  }
  if(['confirmed','in_progress','ready','invoiced','disputed','completed'].includes(item.confirmation))
    return item.confirmed_time?'Согласованное время записи: '+item.confirmed_time:'Дата записи, согласованное время не указано';
  return item.requested_time?'Желаемое время: '+item.requested_time:'Время не указано';
}

export function ClientCalendar({userId,date,as='client',period='week',plannedVisitPilotEnabled=false,plannedVisitOwner=false,plannedVisitNegotiationEnabled=false}:{userId:string;date:string;as?:'client'|'performer';period?:'day'|'week';plannedVisitPilotEnabled?:boolean;plannedVisitOwner?:boolean;plannedVisitNegotiationEnabled?:boolean}){
  const performer=as==='performer';
  const [negotiationRevision,setNegotiationRevision]=useState(0);
  const [filter,setFilter]=useState('all');
  const [search,setSearch]=useState('');
  const root=performer?'work/jobs':'orders';
  const route=root+'/calendar';
  const from=validDay(date)?date:today();
  const single=period==='day';
  const days=single?1:7;
  const to=shift(from,days-1);
  const pathFor=(day:string,p:'day'|'week'=period)=>route+'/'+day+(p==='day'?'/day':'');
  // Put the date in the real route, not shared storage. Browser/Android Back
  // from an order returns to the same seven-day window.
  useEffect(()=>{
    if(date!==from)window.location.replace('#/'+route+'/'+from+(single?'/day':''));
  },[date,from,route,single]);
  const calendar=usePrivateRead<CalendarResponse>(
    ()=>get('/api/'+as+'/calendar?from='+from+'&to='+to),
    'calendar:'+as+':'+userId+':'+from+':'+to,
    e=>['order','booking','fleet','reservation'].includes(e.type));
  const select=(day:string)=>{if(validDay(day))go(pathFor(day));};
  const term=search.trim().replace(/^№\s*/,'').toLocaleLowerCase('ru-RU');
  const items=(calendar.data?.items??[]).filter(x=>performer||((filter==='all'||filter===x.kind)&&(!term||[x.number,x.brand,x.model,stateNames[x.confirmation]].join(' ').toLocaleLowerCase('ru-RU').includes(term))));
  const maintenance=performer?[]:(calendar.data?.maintenanceDates?.items??[]).filter(x=>(filter==='all'||filter==='maintenance')&&(!term||[x.brand,x.model,x.kind==='maintenance'?'ТО':'Техосмотр'].join(' ').toLocaleLowerCase('ru-RU').includes(term)));
  const displayDays=(item:CalendarItem)=>performer?[item.day]:calendarDisplayDays(item,from,to);
  const groups=Array.from(new Set([...items.flatMap(displayDays),...maintenance.map(item=>item.day)])).sort();
  return <main className={(performer?'performer-orders-page':'client-orders-page')+' stack'}>
    <h1>Заявки</h1>
    <div className="scroll-x" role="tablist" aria-label="Разделы заявок">
      <button className="chip" role="tab" aria-pressed={false} onClick={()=>go(root)}>{performer?'История':'Сейчас'}</button>
      <button className="chip" role="tab" aria-pressed={true}>Календарь</button>
    </div>
    {!performer&&plannedVisitPilotEnabled&&<PlannedVisitIntentPanel key={userId} userId={userId} owner={plannedVisitOwner} onNegotiated={plannedVisitNegotiationEnabled&&plannedVisitOwner?()=>setNegotiationRevision(x=>x+1):undefined}/>}
    {plannedVisitNegotiationEnabled&&(performer||plannedVisitOwner)&&<PlannedNegotiationPanel key={userId+':'+as} userId={userId} side={performer?'performer':'owner'} revision={negotiationRevision}/>}
    <section className="card stack" aria-label="Календарь заявок">
      <h2>Календарь</h2>
      <span className="note">{performer?'Ваши связанные с заявками интервалы выездов.':'Записи на СТО, согласуемые выезды и подтверждённые владельцем сроки ТО и техосмотра.'} Все даты и время — московские. Отсутствие записей не означает доступность мастера.</span>
      <div className="row" role="group" aria-label="Период просмотра" style={{gap:8}}>
        <button type="button" className="chip" aria-pressed={single} onClick={()=>go(pathFor(from,'day'))}>День</button>
        <button type="button" className="chip" aria-pressed={!single} onClick={()=>go(pathFor(from,'week'))}>{performer?'Неделя':'7 дней'}</button>
      </div>
      <label className="stack" style={{gap:4}}>
        <span className="label">{single?'Дата просмотра':performer?'Начало недели просмотра':'7 дней с выбранной даты'}</span>
        <input type="date" aria-label="Начало периода" value={from} min="1900-01-01" max="9999-12-24" onChange={e=>select(e.target.value)}/>
      </label>
      <div className="row" style={{flexWrap:'wrap',gap:8}}>
        <button className="btn ghost small" type="button" disabled={!validDay(shift(from,-days))} onClick={()=>select(shift(from,-days))}>{single?'← День':'← 7 дней'}</button>
        <button className="btn ghost small" type="button" onClick={()=>select(today())}>Сегодня</button>
        <button className="btn ghost small" type="button" disabled={!validDay(shift(from,days))} onClick={()=>select(shift(from,days))}>{single?'День →':'7 дней →'}</button>
      </div>
      {!performer&&<div className="stack"><label className="stack">Тип записи<select className="field" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Все</option><option value="service">СТО</option><option value="roadside">Выезды</option><option value="maintenance">Плановые сроки</option></select></label><label className="stack">Номер, машина или статус<input className="field" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>}
      <p className="note">{dateLabel(from)}{!single?' — '+dateLabel(to):''}</p>
      <button className="btn ghost small" type="button" onClick={()=>{void calendar.reload();}}>Обновить календарь</button>
      {calendar.error?<div role="alert" className="stack"><b>Не удалось загрузить календарь</b>
        <button className="btn ghost small" type="button" onClick={()=>{void calendar.reload();}}>Повторить загрузку календаря</button></div>
      :calendar.loading?<Loading/>
      :calendar.data&&<>
        {calendar.data.truncated&&<p role="status" className="note">Показаны первые 500 записей. {single?'Часть записей не вошла в список; проверьте конкретную заявку в истории.':'Выберите режим «День», чтобы сузить период.'}</p>}
        {!performer&&calendar.data.maintenanceDates?.truncated&&<p role="status" className="note">Показаны первые 500 сроков обслуживания. Сузьте период или откройте гараж.</p>}
        {!groups.length?<div className="empty">{!performer&&(filter!=='all'||term)?'По фильтру в этом периоде записей нет':'На этот период записей нет'}</div>:groups.map(day=><section className="stack" key={day} aria-label={dateLabel(day)}>
          <h3>{dateLabel(day)}</h3>
          <div className="rows">{items.filter(item=>displayDays(item).includes(day)).map(item=><a key={item.kind+':'+item.id}
            href={item.kind==='service'?'#/booking/'+item.id:'#/order/'+item.order_id}
            className="list-item" style={{alignItems:'flex-start',flexWrap:'wrap'}}>
            <div className="stack" style={{gap:4,minWidth:0,overflowWrap:'anywhere'}}>
              <b>№{item.number} · {item.kind==='service'?'СТО: '+(NEEDS[item.service]??'Ремонт'):(SERVICES[item.service]?.name??'Выезд')}</b>
              <span className="note">{[item.brand,item.model].filter(Boolean).join(' ')||'Автомобиль не указан'}</span>
              <span>{timeLabel(item)}</span>
              {!performer&&item.kind==='roadside'&&item.starts_at&&moscowCivilDay(item.starts_at)<day&&<span className="note">Продолжение с {dateLabel(moscowCivilDay(item.starts_at))}</span>}
              {!performer&&item.kind==='roadside'&&item.confirmation==='pending'&&['accepted','en_route','arrived','working'].includes(item.order_status??'')&&<span className="note">Мастер принял заявку · время ещё не согласовано</span>}
            </div>
            <span className={'pill '+(item.confirmation==='confirmed'?'good':'')}>{stateNames[item.confirmation]??'Статус уточняется'}</span>
          </a>)}{maintenance.filter(item=>item.day===day).map(item=><a key={'due:'+item.id}
            href={'#/garage/'+item.vehicle_id} className="list-item" style={{alignItems:'flex-start',flexWrap:'wrap'}}>
            <div className="stack" style={{gap:4,minWidth:0,overflowWrap:'anywhere'}}>
              <b>{item.kind==='maintenance'?'Срок ТО':'Срок техосмотра'}</b>
              <span className="note">{[item.brand,item.model].filter(Boolean).join(' ')||'Автомобиль'}</span>
              <span>Дата указана владельцем · не запись на обслуживание</span>
            </div>
            <span className="pill">Плановый срок</span>
          </a>)}</div>
        </section>)}
      </>}
    </section>
    <a className="btn ghost" href={'#/'+root}>К списку заявок и истории</a>
  </main>;
}
