import {calendarDisplayDays,isCalendarContinuation} from './clientCalendarDisplayDays.ts';
import { useEffect,useLayoutEffect,useRef,useState,type MouseEvent } from 'react';
import { get,getSessionEpoch } from '../api.ts';
import { SERVICES } from '../dict.ts';
import { go, Loading } from '../ui.tsx';
import { NEEDS } from './base.tsx';
import { usePrivateRead } from './privateRead20261124.ts';
import {PlannedVisitIntentPanel} from './plannedVisitIntentPanel.tsx';
import {PlannedNegotiationPanel} from './plannedVisitNegotiationPanel.tsx';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';

type CalendarItem={
  id:string; number:number; kind:'service'|'roadside'; service:string;
  day:string; brand:string|null; model:string|null;
  requested_time:string|null; confirmed_time:string|null;
  starts_at:string|null; ends_at:string|null; cancelled_at?:string|null; order_id:string|null;
  work_starts_at?:string; work_ends_at?:string;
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
function validDay(day:string,max='9999-12-24'){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'1900-01-01'||day>max)return false;
  const t=Date.parse(day+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===day;
}
function readCalendarResponse(value:unknown,from:string,to:string):CalendarResponse{
  const c=value as CalendarResponse|null;
  const inRange=(day:unknown)=>typeof day==='string'&&validDay(day,'9999-12-30')&&day>=from&&day<=to;
  const isText=(v:unknown)=>typeof v==='string'&&v.length>0;
  if(!c||c.timezone!==TZ||c.from!==from||c.to!==to||typeof c.truncated!=='boolean'||!Array.isArray(c.items)
    ||c.items.some(item=>!item||!isText(item.id)||!inRange(item.day)
      ||(item.kind!=='service'&&(item.kind!=='roadside'||!isText(item.order_id))))
    ||(c.maintenanceDates!==undefined&&(!c.maintenanceDates||typeof c.maintenanceDates.truncated!=='boolean'
      ||!Array.isArray(c.maintenanceDates.items)||c.maintenanceDates.items.some(item=>!item||!isText(item.id)
        ||!isText(item.vehicle_id)||!inRange(item.day)||(item.kind!=='maintenance'&&item.kind!=='inspection'))))){
    throw new Error('Получен неполный ответ календаря');
  }
  return c;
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
const calendarKinds={
  all:'Все типы',service:'Записи в СТО',roadside:'Выезды',maintenance:'Сроки ТО',inspection:'Сроки техосмотра',
} as const;
type CalendarFilters={query:string;kind:keyof typeof calendarKinds;status:'all'|'planned'|CalendarItem['confirmation']};
const noCalendarFilters:CalendarFilters={query:'',kind:'all',status:'all'};
// Keep the last clicked calendar entry in memory only. History carries a
// navigation marker, never the number/model query or selected filters.
const calendarReturnKey='traksosCalendarReturn20261229';
type CalendarReturn={token:string;scope:string;hash:string;filters:CalendarFilters;open:boolean;href:string;day:string;keyboard:boolean};
let calendarReturn:CalendarReturn|null=null;
let calendarReturnSequence=0;
function readCalendarReturn(scope:string,hash:string){
  const saved=calendarReturn;
  return saved&&saved.scope===scope&&saved.hash===hash&&history.state?.[calendarReturnKey]===saved.token?saved:null;
}
const searchKey=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
function matchesCalendarText(item:CalendarItem|MaintenanceDate,query:string){
  const needle=searchKey(query.trim());
  if(!needle)return true;
  const number=needle.match(/^(?:№\s*|no\s*)?(\d+)$/);
  if(number)return 'number' in item&&String(item.number)===number[1].replace(/^0+(?=\d)/,'');
  const vehicle=[item.brand,item.model].filter(v=>typeof v==='string').join(' ');
  return needle.split(/\s+/).every(word=>searchKey(vehicle).includes(word));
}
function cancellationLabel(item:CalendarItem){
  if(item.kind!=='service'||item.confirmation!=='cancelled')return '';
  const time=intervalLabel(item.cancelled_at??null);
  return time?'Отмена: '+time+' (МСК)':'Время отмены не зафиксировано';
}
function plannedWorkLabel(item:CalendarItem){
  const start=intervalLabel(item.work_starts_at??null),end=intervalLabel(item.work_ends_at??null);
  return start&&end?'Согласованное окно работ: '+start+' — '+end+' МСК':'';
}
function timeLabel(item:CalendarItem,performer:boolean){
  if(item.kind==='roadside'){
    const scheduled=plannedWorkLabel(item);
    if(!performer&&scheduled)return scheduled;
    const from=intervalLabel(item.starts_at),to=intervalLabel(item.ends_at);
    return from&&to?(item.confirmation==='confirmed'?'Резерв: ':'Интервал: ')+from+' — '+to:'Время не указано';
  }
  if(item.confirmation==='cancelled'){
    if(item.confirmed_time)return 'Согласованное до отмены время: '+item.confirmed_time;
    return item.requested_time?'Желаемое время: '+item.requested_time+' · не было подтверждено':'Время не было согласовано';
  }
  if(['confirmed','in_progress','ready','invoiced','disputed','completed'].includes(item.confirmation))
    return item.confirmed_time?'Согласованное время записи: '+item.confirmed_time:'Дата записи, согласованное время не указано';
  return item.requested_time?'Желаемое время: '+item.requested_time:'Время не указано';
}

export function ClientCalendar({userId,date,as='client',period='week',plannedVisitPilotEnabled=false,plannedVisitOwner=false,plannedVisitNegotiationEnabled=false}:{userId:string;date:string;as?:'client'|'performer';period?:'day'|'week';plannedVisitPilotEnabled?:boolean;plannedVisitOwner?:boolean;plannedVisitNegotiationEnabled?:boolean}){
  const performer=as==='performer';
  const [calendarTabStop,setCalendarTabStop]=useState<'list'|'calendar'>('calendar');
  const [negotiationRevision,setNegotiationRevision]=useState(0);
  const filterQuery=useRef<HTMLInputElement>(null);
  const filterDetails=useRef<HTMLDetailsElement>(null);
  const calendarRegion=useRef<HTMLElement>(null);
  const scopeKey=as+':'+userId+':'+getSessionEpoch();
  const returnOnMount=useRef(performer?null:readCalendarReturn(scopeKey,location.hash));
  const [filterState,setFilterState]=useState<{scopeKey:string;value:CalendarFilters}>(()=>({scopeKey,value:returnOnMount.current?.filters??noCalendarFilters}));
  const [filtersOpen,setFiltersOpen]=useState(()=>returnOnMount.current?.open??false);
  const filters=filterState.scopeKey===scopeKey?filterState.value:noCalendarFilters;
  const setFilter=(patch:Partial<CalendarFilters>)=>setFilterState(prev=>({scopeKey,value:{...(prev.scopeKey===scopeKey?prev.value:noCalendarFilters),...patch}}));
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
  const scope='calendar:'+as+':'+userId+':'+from+':'+to;
  const calendar=usePrivateRead<CalendarResponse>(
    async()=>readCalendarResponse(await get('/api/'+as+'/calendar?from='+from+'&to='+to),from,to),
    scope,e=>['order','booking','fleet','reservation'].includes(e.type)
      ||(e.type==='connection_restored'&&e.reconnected===true));
  const pendingRef=useRef<{scope:string;retry:boolean}|null>(null);
  const [manual,setManual]=useState<typeof pendingRef.current>(null);
  const busy=calendar.loading||manual?.scope===scope;
  const retry=Boolean(calendar.error||(manual?.scope===scope&&manual.retry));
  const readCalendar=()=>{
    if(calendar.loading||pendingRef.current?.scope===scope)return;
    const run={scope,retry:Boolean(calendar.error)};
    pendingRef.current=run;
    setManual(run);
    void calendar.reload().finally(()=>{
      if(pendingRef.current===run)pendingRef.current=null;
      setManual(active=>active===run?null:active);
    });
  };
  const select=(day:string)=>{if(validDay(day))go(pathFor(day));};
  const allItems=calendar.data?.items??[];
  const allMaintenance=performer?[]:(calendar.data?.maintenanceDates?.items??[]);
  const isFiltering=!performer&&(Boolean(filters.query.trim())||filters.kind!=='all'||filters.status!=='all');
  const matches=(item:CalendarItem|MaintenanceDate)=>(
    (filters.kind==='all'||item.kind===filters.kind)
    &&(filters.status==='all'||('confirmation' in item?item.confirmation: 'planned')===filters.status)
    &&matchesCalendarText(item,filters.query)
  );
  const items=isFiltering?allItems.filter(matches):allItems;
  const maintenance=isFiltering?allMaintenance.filter(matches):allMaintenance;
  const incomplete=Boolean(calendar.data?.truncated||calendar.data?.maintenanceDates?.truncated);
  const count=items.length+maintenance.length;
  const displayItems=new Map<string,CalendarItem[]>();
  for(const item of items)for(const day of calendarDisplayDays(item,from,to)){
    const row=displayItems.get(day);
    if(row)row.push(item);else displayItems.set(day,[item]);
  }
  const groups=Array.from(new Set([...displayItems.keys(),...maintenance.map(item=>item.day)])).sort();
  const rememberCalendarEntry=(event:MouseEvent<HTMLAnchorElement>,day:string)=>{
    if(performer||event.defaultPrevented||event.button!==0||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    const href=event.currentTarget.getAttribute('href');
    if(!href)return;
    const token=`${Date.now()}-${++calendarReturnSequence}`;
    try{history.replaceState({...history.state,[calendarReturnKey]:token},'');}
    catch{return;}
    calendarReturn={token,scope:scopeKey,hash:location.hash,filters:{...filters},
      open:filterDetails.current?.open??false,href,day,keyboard:event.detail===0};
  };
  useLayoutEffect(()=>{
    const saved=returnOnMount.current;
    if(!saved)return;
    if(readCalendarReturn(scopeKey,location.hash)!==saved){returnOnMount.current=null;return;}
    if(calendar.loading||!calendar.data||calendar.error)return;
    returnOnMount.current=null;
    if(!saved.keyboard||(document.activeElement&&document.activeElement!==document.body))return;
    const link=Array.from(calendarRegion.current?.querySelectorAll<HTMLAnchorElement>('a[data-calendar-day]')??[])
      .find(a=>a.getAttribute('href')===saved.href&&a.dataset.calendarDay===saved.day);
    const target=link??filterDetails.current?.querySelector<HTMLElement>('summary');
    if(target){
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'nearest',behavior:'instant'});
      keepQueueControlVisible(target);
    }
  },[scopeKey,from,to,calendar.loading,calendar.data,calendar.error]);
  return <main className={(performer?'performer-orders-page':'client-orders-page')+' stack'}>
    <h1>Заявки</h1>
    <div className="scroll-x" role="tablist" aria-label="Разделы заявок"
      onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setCalendarTabStop('calendar');}}
      onKeyDown={e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
      const tabs=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      const i=tabs.indexOf(document.activeElement as HTMLButtonElement);
      const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      e.preventDefault();tabs[next]?.focus();
    }}>
      <button type="button" className="chip" role="tab" aria-selected={false} aria-pressed={false}
        tabIndex={calendarTabStop==='list'?0:-1} onFocus={()=>setCalendarTabStop('list')} onClick={()=>go(root)}>{performer?'История':'Сейчас'}</button>
      <button type="button" className="chip" role="tab" aria-selected={true} aria-pressed={true}
        tabIndex={calendarTabStop==='calendar'?0:-1} onFocus={()=>setCalendarTabStop('calendar')}>Календарь</button>
    </div>
    <section ref={calendarRegion} className="card stack" aria-label="Календарь заявок">
      <h2>Календарь</h2>
      <span className="note">{performer?'Ваши связанные с заявками интервалы выездов.':'Записи на СТО, согласуемые выезды и подтверждённые владельцем сроки ТО и техосмотра.'} Все даты и время — московские. Отсутствие записей не означает доступность мастера.</span>
      <div className="row" role="group" aria-label="Период просмотра" style={{gap:8}}>
        <button type="button" className="chip" aria-pressed={single} onClick={()=>go(pathFor(from,'day'))}>День</button>
        <button type="button" className="chip" aria-pressed={!single} onClick={()=>go(pathFor(from,'week'))}>Неделя</button>
      </div>
      <label className="stack" style={{gap:4}}>
        <span className="label">{single?'Дата просмотра':'Начало недели просмотра'}</span>
        <input type="date" aria-label="Начало периода" value={from} min="1900-01-01" max="9999-12-24" onChange={e=>select(e.target.value)}/>
      </label>
      <div className="row" style={{flexWrap:'wrap',gap:8}}>
        <button className="btn ghost small" type="button" disabled={!validDay(shift(from,-days))} onClick={()=>select(shift(from,-days))}>{single?'← День':'← 7 дней'}</button>
        <button className="btn ghost small" type="button" onClick={()=>select(today())}>Сегодня</button>
        <button className="btn ghost small" type="button" disabled={!validDay(shift(from,days))} onClick={()=>select(shift(from,days))}>{single?'День →':'7 дней →'}</button>
      </div>
      {!performer&&<details ref={filterDetails} className="card flat" open={filtersOpen} onToggle={e=>setFiltersOpen(e.currentTarget.open)}>
        <summary>Фильтры календаря{isFiltering?' · применены':''}</summary>
        <div className="stack" style={{marginTop:10}}>
          <label className="stack" style={{gap:4}}>
            <span className="label">Номер или автомобиль</span>
            <input ref={filterQuery} className="field" type="search" maxLength={100} value={filters.query} placeholder="№ заявки, марка или модель"
              onFocus={e=>keepQueueControlVisible(e.currentTarget)} onChange={e=>setFilter({query:e.target.value})} />
          </label>
          <div className="row" style={{flexWrap:'wrap',gap:8}}>
            <label className="stack" style={{gap:4,flex:'1 1 11rem',minWidth:0}}>
              <span className="label" id="calendar-filter-kind">Тип записи</span>
              <select id="calendar-filter-kind-control" aria-labelledby="calendar-filter-kind" className="field" value={filters.kind} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onChange={e=>setFilter({kind:e.target.value as CalendarFilters['kind']})}>
                {Object.entries(calendarKinds).map(([v,label])=><option key={v} value={v}>{label}</option>)}
              </select>
            </label>
            <label className="stack" style={{gap:4,flex:'1 1 11rem',minWidth:0}}>
              <span className="label" id="calendar-filter-status">Состояние записи</span>
              <select id="calendar-filter-status-control" aria-labelledby="calendar-filter-status" className="field" value={filters.status} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onChange={e=>setFilter({status:e.target.value as CalendarFilters['status']})}>
                <option value="all">Все состояния</option><option value="planned">Плановый срок</option>
                {Object.entries(stateNames).map(([v,label])=><option key={v} value={v}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="row" style={{flexWrap:'wrap',gap:8}}>
            <p className="note">Фильтры работают по загруженным записям выбранного периода.</p>
            {isFiltering&&<button className="btn ghost small" type="button" onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={()=>{setFilter(noCalendarFilters);filterQuery.current?.focus();}}>Сбросить фильтры</button>}
          </div>
        </div>
      </details>}
      <p className="note">{dateLabel(from)}{!single?' — '+dateLabel(to):''}</p>
      {calendar.error&&<p role="alert"><b>Не удалось загрузить календарь</b></p>}
      <button className="btn ghost small" type="button" aria-disabled={busy} onClick={readCalendar}>
        {retry?'Повторить загрузку календаря':'Обновить календарь'}
      </button>
      {calendar.loading?<Loading/>
      :calendar.data&&<>
        {calendar.data.truncated&&<p role="status" className="note">Показаны первые 500 записей. {single?'Часть записей не вошла в список; проверьте конкретную заявку в истории.':'Выберите режим «День», чтобы сузить период.'}</p>}
        {!performer&&calendar.data.maintenanceDates?.truncated&&<p role="status" className="note">Показаны первые 500 сроков обслуживания. Сузьте период или откройте гараж.</p>}
        {isFiltering&&<p role="status" className="note">Найдено в загруженных записях: {count} из {allItems.length+allMaintenance.length}.</p>}
        {!groups.length?<div className="empty">{isFiltering
          ?incomplete?'В загруженной части совпадений нет. Сузьте период, чтобы проверить остальные записи.':'В выбранном периоде совпадений нет. Измените фильтры или период.'
          :incomplete?'В загруженной части записей нет. Проверьте историю или сузьте период.':'На этот период записей нет'}</div>:groups.map(day=><section className="stack" key={day} aria-label={dateLabel(day)}>
          <h3>{dateLabel(day)}</h3>
          <div className="rows">{(displayItems.get(day)??[]).map(item=><a key={item.kind+':'+item.id}
            href={item.kind==='service'?'#/booking/'+item.id:'#/order/'+item.order_id}
            data-calendar-day={day} onClick={e=>rememberCalendarEntry(e,day)}
            className="list-item" style={{alignItems:'flex-start',flexWrap:'wrap',scrollMarginBlock:'80px'}}>
            <div className="stack" style={{gap:4,minWidth:0,overflowWrap:'anywhere'}}>
              <b>№{item.number} · {item.kind==='service'?'СТО: '+(NEEDS[item.service]??'Ремонт'):(SERVICES[item.service]?.name??'Выезд')}</b>
              <span className="note">{[item.brand,item.model].filter(Boolean).join(' ')||'Автомобиль не указан'}</span>
              <span>{timeLabel(item,performer)}</span>
              {performer&&plannedWorkLabel(item)&&<span className="note">{plannedWorkLabel(item)}</span>}
              {isCalendarContinuation(item,day)&&<span className="note">Продолжение с предыдущего дня</span>}
              {cancellationLabel(item)&&<span className="note">{cancellationLabel(item)}</span>}
            </div>
            <span className={'pill '+(item.confirmation==='confirmed'?'good':'')}>{stateNames[item.confirmation]??'Статус уточняется'}</span>
          </a>)}{maintenance.filter(item=>item.day===day).map(item=><a key={'due:'+item.id}
            href={'#/garage/'+item.vehicle_id} data-calendar-day={day} onClick={e=>rememberCalendarEntry(e,day)} className="list-item" style={{alignItems:'flex-start',flexWrap:'wrap',scrollMarginBlock:'80px'}}>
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
    {!performer&&plannedVisitPilotEnabled&&<PlannedVisitIntentPanel key={userId} userId={userId} owner={plannedVisitOwner} onNegotiated={plannedVisitNegotiationEnabled&&plannedVisitOwner?()=>setNegotiationRevision(x=>x+1):undefined}/>}
    {plannedVisitNegotiationEnabled&&(performer||plannedVisitOwner)&&<PlannedNegotiationPanel key={userId+':'+as} userId={userId} side={performer?'performer':'owner'} revision={negotiationRevision}/>}
    <a className="btn ghost" href={'#/'+root}>К списку заявок и истории</a>
  </main>;
}
