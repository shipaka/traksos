import { consultationStage } from './consultationStage.ts';
import { PerformerQueueFilters } from './performerQueueFilters.tsx';
/**
 * Desktop workspaces based on owner-approved PC cabinets, 20 Nov 2026.
 * No fabricated orders, locations, prices or online statuses. Each action
 * opens an existing authorized server-backed workflow.
 * Desktop only; Android/mobile continues to use the already-approved routes.
 */
import {useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref} from 'react';
import {partnerPcSelected,partnerPcPolicyExpiry} from './partnerPcQueuePresentation20261211.ts';
import {ApiError, get, getSessionEpoch, onEvent, post} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {insurancePresentation, inspectionStatusLabel, partnerCaseDisplayNumber, type InsuranceQueueGroup} from '../insurancePresentation.ts';
import {RoadsideMap} from './roadsideMap.tsx';
import {queuePath,readQueueForPath,pageCount,type ServiceQueuePage} from '../serviceQueuePage.ts';
import {useLoad, useMe, useToast} from '../ui.tsx';
import {STATUS, SERVICES} from '../dict.ts';
import {APPROVED_VISUALS} from '../approvedVisuals.ts';
import {FeatureArtwork, type FeatureArtworkKey} from '../featureArtwork20261122.tsx';
import {TrakServiceIcon, type TrakServiceIconKind} from '../trakServiceIcon.tsx';
import {TrakBotMascot} from '../trakbotMascot.tsx';
import {ApprovedEmptyScene} from '../approvedEmptyScene.tsx';
import {VehicleModelPhoto} from '../vehicleVisual.tsx';
import {rememberWorkContext,takeWorkContext} from './performerWorkReturn.ts';
import {OfferForm} from './search.tsx';
import {usePerformerOfferFocus} from './performerOfferFocus.ts';
import {isSubmittedPerformerReview,performerReviewLabel,performerOfferPlace} from './performerReviewSearch20261211.ts';
import {OrderPhotoGallery, OrderPhotoCapture} from './orderPhotos.tsx';
import {BaseHome, RequestCard, StationAvailability, StationQueueFreshness, useStationQueue} from './base.tsx';
import {useStoRecentHistory} from './stoRecentHistory.tsx';
import {stoSelectedRow,stoMovedSelection,stoDeskDeliveryRows,type StoDeskDeliveryFilter,type StoDeskMode} from './stoDeskSelection20261211.ts';
import {native} from '../native.ts';
import {OwnerPendingOrders} from './androidWorkspaces.tsx';
import {PcPerformerAvailability} from './pcPerformerAvailability.tsx';
import {ownRatingLabel} from '../ownRating.ts';
import {ApprovedPcCourier} from './approvedPcCourier20261120.tsx';
import {pendingQueueSnapshot} from './partnerQueueRefresh20261211.ts';
import {STO_DELIVERY_STATES,STO_DELIVERY_LABELS,STO_DELIVERY_NEXT,stoDeliveryState} from '../stoDeliveryStatus.ts';

export type ApprovedPCRole = 'driver'|'owner'|'master'|'tow'|'service'|'insurer'|'inspection'|'courier'|'moderator'|'admin';
const activeStates = new Set(['searching','accepted','en_route','arrived','working','awaiting_confirmation','pending_client','disputed']);
const text = (value:any, fallback='—') => value == null || value === '' ? fallback : String(value);
const number = (value:any) => typeof value === 'number' ? value.toLocaleString('ru-RU') : '—';
const vehicleLabel = (v:any) => [v?.brand, v?.model, v?.year].filter(Boolean).join(' ') || 'Транспортное средство';
const fmtDate = (value:any) => value ? new Date(value).toLocaleString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}) : '';
const statusName = (o:any) => STATUS[o?.status]?.name || o?.statusName || text(o?.status, 'Статус уточняется');
const transport = (o:any) => o?.vehicle || o || {};
const orderDate = (o:any):string => (o?.whenDay || o?.when_day || o?.scheduled_date || o?.scheduledAt || o?.scheduled_at || '').slice(0,10);
const dateIso = (value:Date) => [value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-');
const todayISO = () => dateIso(new Date());

function useDesktopSize(){
  const [wide,setWide]=useState(()=>!native.isApp && typeof window!=='undefined' && window.matchMedia('(min-width: 900px)').matches);
  useEffect(()=>{
    const mq=window.matchMedia('(min-width: 900px)');
    const sync=()=>setWide(!native.isApp && mq.matches);
    // Old Android WebViews have addListener/removeListener but not MQL.addEventListener.
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change',sync);
    else mq.addListener(sync);
    sync();
    return ()=>{
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change',sync);
      else mq.removeListener(sync);
    };
  },[]);
  return wide;
}

/** One breakpoint: phone/tablet <900, approved PC >=900. Never mount both. */
export function ApprovedPcDesk({role,fallback}:{role:ApprovedPCRole;fallback:ReactNode}) {
  const wide=useDesktopSize();
  if (!wide) return <>{fallback}</>; // Mobile Chrome and Android share the approved 618 workspace, including admin.
  if(role==='owner'||role==='driver') return <CustomerDesk owner={role==='owner'}/>;
  if(role==='master'||role==='tow') return <PerformDesk tow={role==='tow'}/>;
  if(role==='service') return <ServiceDesk/>;
  if(role==='insurer'||role==='inspection') return <InsuranceDesk key={role} inspection={role==='inspection'}/>;
  if(role==='courier') return <ApprovedPcCourier/>;
  if(role==='moderator') return <ModeratorDesk/>;
  return <AdminDesk/>;
}

function Heading({title,description,children,artKey,roleIcon,roleArt,ratingLabel}:{title:string;description:string;children?:ReactNode;artKey?:FeatureArtworkKey;roleIcon?:TrakServiceIconKind;roleArt?:ApprovedPCRole;ratingLabel?:string}){
  return <header className="approved-pc-heading" data-feature-art={artKey} data-role-art={roleArt}>
    <div>
      <span className="approved-pc-eyebrow">TRAKSOS · РАБОЧИЙ КАБИНЕТ</span>
      <div className="approved-pc-heading-title-row">
        {roleIcon&&<span className="approved-pc-heading-role-icon" data-role-icon={roleIcon} aria-hidden="true"><TrakServiceIcon kind={roleIcon}/></span>}
        <h1>{title}</h1>
      </div>
      <p>{description}{ratingLabel&&<> · <a className="approved-pc-small-link" href="#/work/me/level" aria-label={'Мой рейтинг: '+ratingLabel}>{ratingLabel}</a></>}</p>
    </div>
    {artKey?<FeatureArtwork kind={artKey}/>:<img src={APPROVED_VISUALS.workspaceTruck} alt="Иллюстрация TrakSOS, не транспорт клиента"/>}
    {children}
  </header>;
}
function Pane({title,children,className=''}:{title:string;children:ReactNode;className?:string}){
  return <section className={'approved-pc-pane '+className}><h2>{title}</h2>{children}</section>;
}
function Empty({children}:{children:ReactNode}){return <p className="approved-pc-empty">{children}</p>}
function LoadingBlock({error,retry}:{error?:any;retry?:()=>void}){
  return <Empty>{error?'Ошибка загрузки данных: '+String(error?.message||error):'Загружаем актуальные данные…'} {retry&&<button className="approved-pc-retry" onClick={retry}>Обновить</button>}</Empty>;
}
function Tabs({items,active,onChange,label}:{items:[string,string,number|string|null][];active:string;onChange:(id:string)=>void;label?:string}){
  return <div className="approved-pc-tabs" role="tablist" aria-label={label}>
    {items.map(([id,name,count],index)=><button type="button" key={id} role="tab" aria-selected={id===active}
      tabIndex={label?(id===active?0:-1):undefined} className={id===active?'selected':''} onClick={()=>onChange(id)}
      onKeyDown={!label?undefined:event=>{
        const length=items.length;
        const next=event.key==='ArrowRight'?(index+1)%length:event.key==='ArrowLeft'?(index+length-1)%length:
          event.key==='Home'?0:event.key==='End'?length-1:null;
        if(next===null)return;
        event.preventDefault();
        if(next===index)return;
        onChange(items[next][0]);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="tab"]')[next]?.focus();
      }}>{name}{count!=null&&<strong>{count}</strong>}</button>)}
  </div>;
}
function Bot({message='Помогу разобраться с заявкой и документами.'}:{message?:string}){
  return <a href="#/trakbot" className="approved-pc-bot" aria-label="Открыть личный чат TrakBot">
    <div><b>TrakBot</b><small>{message}</small><span>Открыть помощника ›</span></div>
    <TrakBotMascot reaction="hello" size="large" ambient />
  </a>;
}
function Photo({v,href,compactFallback=false}:{v:any;href?:string;compactFallback?:boolean}){
  const image=<VehicleModelPhoto brand={v?.brand} model={v?.model} year={v?.year} compactFallback={compactFallback}/>;
  return href?<a href={href} className="approved-pc-photo" aria-label={'Открыть карточку '+vehicleLabel(v)}>{image}</a>
    :<div className="approved-pc-photo">{image}</div>;
}
function RowItem({label,info,active,href,onClick,badge,v,controls,stationQueue=false}:{label:string;info?:string;active?:boolean;href?:string;onClick?:()=>void;badge?:string;v?:any;controls?:string;stationQueue?:boolean}) {
  const rowClass='approved-pc-row'+(stationQueue?' approved-pc-sto-queue-row':'')+(active?' current':'');
  const body=<>{v&&<Photo v={v} compactFallback/>}<span className="approved-pc-row-copy"><strong>{label}</strong><small>{info||'Открыть подробности'}</small></span>{badge&&<em>{badge}</em>}</>;
  return href?<a className={rowClass} href={href}>{body}</a>
    :<button type="button" className={rowClass} aria-pressed={controls?!!active:undefined} aria-controls={controls} onClick={onClick}>{body}</button>;
}
function Calendar({items=[],kind='orders'}:{
  items?:any[];kind?:'orders'|'service'|'insurance'|'inspection'
}) {
  const [shift,setShift]=useState(0);
  const [chosen,setChosen]=useState('');
  const ref=new Date();const month=new Date(ref.getFullYear(),ref.getMonth()+shift,1);
  const monthDays=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const pad=(month.getDay()+6)%7;
  const counts:Record<string,number>={};
  items.forEach(item=>{const d=orderDate(item);if(d)counts[d]=(counts[d]||0)+1});
  const days=Array.from({length:pad},()=>null as number|null).concat(Array.from({length:monthDays},(_,i)=>i+1));
  const monthName=month.toLocaleString('ru-RU',{month:'long',year:'numeric'});
  const appointments=chosen?items.filter(item=>orderDate(item)===chosen):[];
  const href=(item:any)=>kind==='service'?'#/base/car/'+item.id
    :kind==='insurance'?'#/insurance/request/'+item.id
    :kind==='inspection'?'#/inspections/'+encodeURIComponent(String(item.id))
    :'#/order/'+item.id;
  return <Pane title="Календарь">
    <div className="approved-pc-cal-head"><button onClick={()=>setShift(v=>v-1)} aria-label="Предыдущий месяц">‹</button><b>{monthName}</b><button onClick={()=>setShift(v=>v+1)} aria-label="Следующий месяц">›</button></div>
    <div className="approved-pc-calendar">
      {['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=><small key={d}>{d}</small>)}
      {days.map((day,i)=>day===null?<span key={'blank'+i}/>:(()=>{
        const date=dateIso(new Date(month.getFullYear(),month.getMonth(),day));
        return <button type="button" key={date} onClick={()=>setChosen(date)} className={(chosen===date?'chosen ':'')+(date===todayISO()?'today':'')}
          aria-label={date+', записей: '+(counts[date]||0)}>{day}{counts[date]>0&&<i aria-hidden="true"/>}</button>;
      })())}
    </div>
    {chosen&&<div className="approved-pc-cal-results" role="region" aria-label={'Записи на '+chosen}>
      <p className="approved-pc-cal-selection">{chosen.split('-').reverse().join('.')}: {appointments.length} записей</p>
      {appointments.length?appointments.map((item:any)=><a key={item.id} href={href(item)} className="approved-pc-cal-entry">
        <strong title={kind==='insurance'||kind==='inspection'?String(item.id):undefined}>№{kind==='insurance'||kind==='inspection'?partnerCaseDisplayNumber(item):text(item.number||item.id)}</strong>
        <small>{vehicleLabel(transport(item))} · {text(item.needName||item.description||item.statusName,'Открыть запись')}</small>
      </a>):<p className="approved-pc-caveat">На выбранную дату подтверждённых записей нет.</p>}
    </div>}
  </Pane>;
}
function WorkLayout({left,center,right}:{left:ReactNode;center:ReactNode;right?:ReactNode}){
  return <div className="approved-pc-three"><aside className="approved-pc-left">{left}</aside><div className="approved-pc-center">{center}</div><aside className="approved-pc-right">{right}</aside></div>;
}
function RealCase({o,owner=false,headingRef}:{o:any;owner?:boolean;headingRef?:Ref<HTMLHeadingElement>}){
  const detail=useLoad(()=>get<any>('/api/orders/'+o.id),[o.id],e=>e.orderId===o.id&&e.type==='order');
  const [gps,setGps]=useState<{lat:number;lng:number;at:number}|null>(null);
  useEffect(()=>{
    setGps(null); // Previous application's location cannot leak into a different case.
    return onEvent((event:any)=>{
      if(event.type==='performer_location'&&String(event.orderId)===String(o.id)
         &&Number.isFinite(event.lat)&&Number.isFinite(event.lng)
         &&Math.abs(event.lat)<=90&&Math.abs(event.lng)<=180)
        setGps({lat:event.lat,lng:event.lng,at:Date.now()});
    });
  },[o.id]);
  const d=detail.data||o;
  const consult=d.service==='consult';
  const v=transport(d);
  const p=d.performer;
  const prev=Number.isFinite(p?.lat)&&Number.isFinite(p?.lng)?{lat:p.lat,lng:p.lng}:null;
  const lastAt=gps?.at||(p?.location_at?Date.parse(p.location_at):null);
  const fresh=lastAt!=null&&Date.now()-lastAt<=120000&&Date.now()-lastAt>=-30000;
  const point=gps||prev;
  // Keep the existing six cells. While awaiting the amount, the last
  // cell is confirmation, not completion; a consultation need not travel.
  const awaitingAmount=d.status==='awaiting_confirmation';
  const roadsideAmount=['electric','diag','air','hydraulics','autonomy','tyre','tow'].includes(d.service);
  const milestones=[['searching','Поиск'],['accepted','Назначен'],['en_route','Выехал'],['arrived','На месте'],['working','Работа'],
    awaitingAmount?['awaiting_confirmation','Сумма']:['completed','Завершено']];
  const current=milestones.findIndex(([id])=>id===d.status);
  return <section className="approved-pc-case" id={owner?"owner-desk-selected-order-panel":undefined} aria-labelledby={owner?"owner-desk-selected-order":undefined}>
    <header><div><small>ВЫБРАННАЯ ЗАЯВКА</small><h2 ref={headingRef} id={owner?"owner-desk-selected-order":undefined} tabIndex={owner?-1:undefined}>№{text(d.number||d.id)} · {SERVICES[d.service]?.name||text(d.service,'Помощь на дороге')}</h2></div><span className="approved-pc-stage">{consultationStage(d,true)||statusName(d)}</span></header>
    <div className="approved-pc-case-main">
      <Photo v={v} href={d.vehicleId?'#/garage/'+d.vehicleId:undefined}/>
      <div className="approved-pc-facts">
        <h3>{vehicleLabel(v)}</h3>
        <p><b>Неисправность:</b> {text(d.description||d.problem,'Описание в заявке')}</p>
        {consult?<p>Консультация без выезда</p>:<p><b>Место помощи:</b> {text(d.address||d.estimate?.zoneName,'Адрес в подробностях')}</p>}
        <p><b>Исполнитель:</b> {text(p?.name||d.performer_name,'Пока не назначен')}</p>
        {!consult&&p?.car&&<p><b>Едет на:</b> {vehicleLabel(p.car)}</p>}
        {p?.rating!=null&&<p><b>Рейтинг:</b> ★ {Number(p.rating).toFixed(1)}{p.rating_count!=null?' · '+p.rating_count+' отзывов':''}</p>}
        {!consult&&fresh&&<p className="approved-pc-gps-ok">GPS передавался недавно</p>}
        {!consult&&!fresh&&<p>Текущее местоположение исполнителя не подтверждено.</p>}
      </div>
    </div>
    {!consult&&<div className="approved-pc-stage-steps" aria-label="Этапы заявки">
      {milestones.map(([id,label],index)=><span key={id} className={id===d.status?'current':current>=0&&index<current&&(!awaitingAmount||roadsideAmount)?'done':''}>{label}</span>)}
    </div>}
    {p&&!consult&&<div className="approved-pc-live-map">
      <RoadsideMap point={fresh?point:null} kind="performer" updatedAt={lastAt}
        synthetic={String(p.id||'').startsWith('demo-')}/>
      {!fresh&&<p className="approved-pc-caveat">Маршрут и время прибытия не выдумываются: ожидаем актуальную геолокацию.</p>}
    </div>}
    <div className="approved-pc-case-actions">
      <a className="approved-pc-primary" href={'#/order/'+o.id}>Открыть заявку и следующий шаг</a>
      <a href={'#/order/'+o.id+'?chat=1'}>Чат и связь по заявке</a>
      {d.vehicleId&&<a href={'#/garage/'+d.vehicleId}>История автомобиля</a>}
      {owner&&<a href="#/fleet">Управление автопарком</a>}
    </div>
    {detail.error&&<p className="approved-pc-caveat">Дополнительные сведения недоступны: {String(detail.error?.message||detail.error)}. Откройте карточку заявки.</p>}
    <p className="approved-pc-caveat">Информация о заказе, изменениях и исполнителе поступает с сервера. Личные телефоны не раскрываются; общение только через предоставленные платформой способы связи.</p>
  </section>;
}
function CustomerDesk({owner}:{owner:boolean}){
  const {me}=useMe();
  const orders=useLoad(async()=>{
    const result=await get<any[]>('/api/orders');
    if(!Array.isArray(result))throw new Error('Не удалось прочитать список заявок');
    return result;
  },[me?.id],e=>e.type==='order'||e.type==='connection_restored');
  const confirmed=orders.error?null:orders.data;
  const needsRetry=!!orders.error;
  const retryFocus=useRef(false);
  const retryLock=useRef(false);
  const [retrying,setRetrying]=useState(false);
  const helpRef=useRef<HTMLAnchorElement>(null);
  useLayoutEffect(()=>{
    if(!needsRetry&&retryFocus.current){
      if(document.activeElement===document.body)helpRef.current?.focus({preventScroll:true});
      retryFocus.current=false;
    }
  },[needsRetry]);
  const retryOrders=async()=>{
    if(retryLock.current)return;
    retryLock.current=true;
    setRetrying(true);
    try{await orders.reload();}
    finally{retryLock.current=false;setRetrying(false);}
  };
  const fleet=useLoad(()=>owner?get<any>('/api/fleet'):Promise.resolve(null),[owner],e=>e.type==='fleet'||e.type==='order');
  const active=(confirmed||[]).filter((o:any)=>activeStates.has(o.status));
  const pendingOwner=(confirmed||[]).filter((o:any)=>o.status==='awaiting_owner');
  const [chosen,setChosen]=useState<string>('');
  const selected=active.find((o:any)=>String(o.id)===chosen)||active.find((o:any)=>o.status!=='searching')||active[0];
  const selectedId=String(selected?.id||'');
  const selectedHeading=useRef<HTMLHeadingElement>(null);
  const [detailJump,setDetailJump]=useState<{id:string}|null>(null);
  useLayoutEffect(()=>{
    // Only the explicit table action moves focus, never a background update.
    if(!detailJump)return;
    const target=selectedHeading.current;
    if(target&&detailJump.id===selectedId){
      target.focus({preventScroll:true});
      const rect=target.getBoundingClientRect();
      if(rect.top<82||rect.bottom>window.innerHeight)target.scrollIntoView({block:'start',behavior:'instant'});
    }
    setDetailJump(null);
  },[detailJump,selectedId]);
  const confirmedFleet=fleet.error?null:fleet.data;
  const cars=owner&&!fleet.error?(fleet.data?.cars||[]):[];
  const sidebar=<><Pane title={owner?'Сводка автопарка':'Быстрые переходы'}>
        {owner?<><p>Машин в автопарке: <strong>{confirmedFleet?cars.length:'—'}</strong></p>
          <p>Ждут решения владельца: <strong>{confirmedFleet?confirmedFleet.pending?.length||0:'—'}</strong></p></>
          :<><a className="approved-pc-small-link" href="#/orders">Заявки и история →</a><a className="approved-pc-small-link" href="#/garage">Моя техника →</a></>}
      </Pane><Bot message={owner?'Помогу с историей техники и заявками.':'Помогу с неисправностью или заявкой.'}/></>;
  return <main className="approved-pc approved-pc-client">
    <Heading title={owner?'Владелец автопарка':'Водитель'} roleArt={owner?'owner':'driver'} description={owner?'Заявки, ремонт и состояние техники вашего автопарка':'Вся информация о помощи по выбранной заявке, без лишних сервисов'}/>
    <div className="approved-pc-active-order-nav">
      <div className="approved-pc-order-heading"><span>Активные заявки</span>
        <strong>{confirmed?active.length:'—'}</strong></div>
      {active.length>0&&<Tabs active={String(selected?.id||'')} onChange={setChosen}
        items={active.map((o:any)=>[String(o.id),'№'+text(o.number||o.id)+' · '+(SERVICES[o.service]?.name||text(o.service)),null])}/>}
    </div>
    <div className="approved-pc-case-actions">
      <a ref={helpRef} className={selected?'approved-pc-small-link':'approved-pc-primary'} href="#/sos">Вызвать специалиста</a>
      {selected&&<a className="approved-pc-primary desk-priority-action" href={'#/order/'+selected.id}>Открыть заявку №{text(selected.number||selected.id)} →</a>}
    </div>
    <div role="status" aria-live="polite">
      {needsRetry ? <div className="approved-pc-empty">
        <strong>Не удалось обновить заявки.</strong>{' '}
        {orders.data?'Последний статус не подтверждён.':'Пока неизвестно, есть ли активные заявки.'}{' '}
        <button type="button" className="approved-pc-retry" aria-disabled={retrying}
          onFocus={()=>{retryFocus.current=true;}} onBlur={()=>{retryFocus.current=false;}}
          onClick={()=>{void retryOrders();}}>{retrying?'Проверяем заявки…':'Повторить загрузку заявок'}</button>
      </div> : !confirmed ? <Empty>Загружаем заявки…</Empty> : null}
    </div>
    <OwnerPendingOrders orders={pendingOwner} owner={owner}/>
    {confirmed ? <WorkLayout left={<>
      <Pane title="Мои заявки">
        {active.length?
          active.map((o:any)=><RowItem key={o.id} label={'№'+text(o.number||o.id)} info={o.service==='consult'?'Консультация':text(o.address||o.description, statusName(o))}
            active={selected?.id===o.id} onClick={()=>setChosen(String(o.id))} badge={consultationStage(o,true)||statusName(o)} v={transport(o)}/>)
          :pendingOwner.length ? null : <Empty>Нет активных заявок. Начать новую можно кнопкой «Вызвать специалиста».</Empty>}
      </Pane>
    </>} center={selected?<RealCase key={selectedId} o={selected} owner={owner} headingRef={owner?selectedHeading:undefined}/>:<Pane title="Рабочий стол">
        <h3>Помощь грузовому транспорту</h3><p>{pendingOwner.length ? 'Ожидающие подтверждения заявки показаны отдельно.' : 'Активных заявок сейчас нет. Выберите необходимую услугу или откройте историю.'}</p>
        <div className="approved-pc-case-actions">
          <a href="#/new/tow">Эвакуатор</a><a href="#/services">СТО</a><a href="#/orders/history">История заявок</a></div>
      </Pane>}
      right={sidebar}/> : <section className="approved-pc-fleet-footer-grid" aria-label="Другие разделы кабинета">{sidebar}</section>}
    {owner&&<div className="approved-pc-fleet-footer">
      {active.length>0&&<Pane title={'Все активные заявки автопарка · '+active.length}>
        <div className="approved-pc-table-wrap"><table className="approved-pc-order-table">
          <thead><tr><th>Заявка</th><th>Транспорт</th><th>Водитель / клиент</th><th>Неисправность</th><th>Статус</th><th>Действие</th></tr></thead>
          <tbody>{active.map((o:any)=><tr key={o.id} className={selected?.id===o.id?'selected':''}>
            <td>№{text(o.number||o.id)}</td><td>{vehicleLabel(transport(o))}</td>
            <td>{text(o.driver_name||o.driver?.name||o.client?.name,'—')}</td>
            <td>{text(o.description||o.problem,'В заявке')}</td><td>{consultationStage(o,true)||statusName(o)}</td>
            <td><button type="button" aria-label={'Открыть заявку №'+text(o.number||o.id)} aria-controls="owner-desk-selected-order-panel"
              onClick={()=>{const id=String(o.id);setChosen(id);setDetailJump({id});}}>Открыть ›</button></td>
          </tr>)}</tbody>
        </table></div>
      </Pane>}
      <Pane title="Техника автопарка" className="approved-pc-fleet-list">
        {!confirmedFleet?<LoadingBlock error={fleet.error} retry={fleet.reload}/>:cars.length?
          <div className="approved-pc-fleet-vehicle-row">{cars.slice(0,5).map((c:any)=>
            <a key={c.id} href={'#/garage/'+c.id} className="approved-pc-fleet-vehicle">
              <Photo v={c}/><strong>{vehicleLabel(c)}</strong>
              <small>{c.driver?.name?'Водитель: '+c.driver.name:'Водитель не назначен'}</small>
              <span>История и документы ›</span>
            </a>)}
          </div>:<Empty>Машины ещё не добавлены в автопарк.</Empty>}
        {cars.length>5&&<p className="approved-pc-caveat">Показано 5 из {cars.length} машин</p>}
        <a className="approved-pc-small-link" href="#/fleet">Весь автопарк и доступ водителей →</a>
      </Pane>
      <div className="approved-pc-fleet-footer-grid">
        <Pane title="Плановое ТО и документы">
          <p>История обслуживания и документы хранятся в карточке соответствующего транспортного средства.</p>
          <a className="approved-pc-small-link" href="#/garage">Открыть технику и документы →</a>
          <p className="approved-pc-caveat">Даты будущего ТО показываются только после появления подтверждённых данных.</p>
        </Pane>
        <Pane title="Расходы на ремонт">
          <p>Завершённые заявки, счета и подтверждённые суммы доступны в истории заказов.</p>
          <a className="approved-pc-small-link" href="#/orders/history">История затрат и заказов →</a>
          <p className="approved-pc-caveat">Без неподтверждённых начислений и сумм из демонстрационного макета.</p>
        </Pane>
      </div>
    </div>}
  </main>;
}

/** One selected real order; status buttons never get ahead of the server state. */
function SelectedPerformerCase({order,tow}:{order:any;tow:boolean}){
  const id=String(order.id), epoch=getSessionEpoch();
  const {me}=useMe();
  const readKey=JSON.stringify([me?.id,epoch,id]);
  const detail=usePrivateRead(async()=>{
    const row=await get<any>('/api/orders/'+encodeURIComponent(id));
    if(String(row?.id)!==id||typeof row.status!=='string')throw Error('Ответ не относится к выбранной заявке');
    return row;
  },readKey,e=>e.type==='connection_restored'||e.type==='order'&&String(e.orderId)===id);
  const toast=useToast();
  const [busy,setBusy]=useState(false);
  const [previousStep,setPreviousStep]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  const alive=useRef(false),inFlight=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[readKey]);
  useLayoutEffect(()=>{
    if(!previousStep||!detail.data||detail.loading||detail.error)return;
    if(detail.data.status===previousStep&&detail.data.you==='performer')return;
    setPreviousStep(null);
    setNotice(detail.data.you==='performer'?'Этап подтверждён сервером.':'Заявка больше не назначена вам.');
  },[detail.data,detail.loading,detail.error,previousStep]);
  const [view,setView]=useState<'work'|'vehicle'|'bill'|'chat'|'history'>('work');
  const d=detail.data||order;
  const v=transport(d);
  const consult=d.service==='consult';
  const assignedVisit=d.you==='performer' && !consult;
  const step=!assignedVisit ? null
    : d.status==='accepted' ? {action:'depart',label:'Выехал'}
    : d.status==='en_route' ? {action:'arrive',label:'Подтвердить прибытие'}
    : d.status==='arrived' ? {action:'start_work',label:'Начать работу'}
    : null;
  const steps:[string,string][]=[['accepted','Принято'],['en_route','Выехал'],['arrived','На месте'],['working','Работа'],['completed','Завершено']];
  const index=steps.findIndex(([id])=>id===d.status);
  const takeStep=async()=>{
    if(!step||inFlight.current||previousStep||detail.loading||detail.error||!detail.data||getSessionEpoch()!==epoch)return;
    // Arrival remains an explicit manual declaration, not GPS evidence.
    if(step.action==='arrive'&&!window.confirm('Подтвердить фактическое прибытие к клиенту? После отметки может начаться расчёт времени.'))return;
    inFlight.current=true;
    setBusy(true);setNotice('');
    const stillCurrent=()=>alive.current&&getSessionEpoch()===epoch;
    try{
      await post('/api/orders/'+encodeURIComponent(id)+'/step',{action:step.action});
      if(!stillCurrent())return;
      setPreviousStep(detail.data.status);
      await detail.reload();
    }catch(error){
      if(!stillCurrent())return;
      const uncertain=!(error instanceof ApiError)||error.status===0||error.status===408||error.status===429||error.status===409||error.status>=500;
      if(!uncertain){toast(error.message);return;}
      setPreviousStep(detail.data.status);
      await detail.reload();
    }finally{
      inFlight.current=false;
      if(stillCurrent())setBusy(false);
    }
  };
  return <section className="approved-pc-case approved-pc-performer-case">
    <header><div><small>{consult?'КОНСУЛЬТАЦИЯ':tow?'ЭВАКУАЦИЯ':'ВЫЕЗДНОЙ РЕМОНТ'} · ВЫБРАННАЯ ЗАЯВКА</small>
      <h2>№{text(d.number||d.id)} · {SERVICES[d.service]?.name||text(d.service)}</h2></div>
      <span className="approved-pc-stage">{consultationStage(d)||statusName(d)}</span></header>
    <Tabs label="Разделы выбранной заявки" active={view} onChange={id=>setView(id as typeof view)} items={[
      ['work','Работа',null],['vehicle','Клиент и ТС',null],['bill','Расчёт',null],
      ['chat','Чат',null],['history','История',null]]}/>
    {detail.error&&<div role="status" className="approved-pc-caveat">
      Показан краткий снимок заявки; подробности не подтверждены.
      <button type="button" className="approved-pc-retry" disabled={busy||detail.loading} onClick={()=>void detail.reload()}>Повторить чтение</button>
    </div>}
    {previousStep?<div role="status" className="approved-pc-caveat">
      {detail.loading?'Сверяем этап заявки…':'Изменение этапа пока не подтверждено. Повторная отправка недоступна.'}
      {!detail.error&&!detail.loading&&<button type="button" className="approved-pc-retry" disabled={busy} onClick={()=>void detail.reload()}>Сверить этап</button>}
    </div>:notice&&<p role="status">{notice}</p>}

    {view==='work'&&<div className="approved-pc-performer-content">
      <div>
        <div className="approved-pc-photo-with-tech">
          <Photo v={v} href={'#/order/'+d.id+'/vehicle'}/>
          {!tow&&<a href="#/techbase/master" aria-label="Открыть ТехБазу по диагностике" className="approved-pc-techbook">▣ ТехБаза</a>}
        </div>
        <h3>{vehicleLabel(v)}</h3>
        {v?.plate&&<p><b>Номер:</b> {v.plate}</p>}
        {v?.trailerPlate&&<p><b>Прицеп / полуприцеп:</b> {v.trailerPlate}</p>}
        <p><b>Проблема:</b> {text(d.description||d.problem,'Подробности в заявке')}</p>
        {consult?<p>Консультация без выезда</p>:<p><b>Место:</b> {text(d.address||d.estimate?.zoneName,'Адрес в заявке')}</p>}
        {tow&&<p><b>Доставка:</b> {text(d.destination,'Уточняется в заявке')}</p>}
        <p><b>Клиент:</b> {text(d.client?.company_name||d.client?.name||d.client_name,'Уточняется')}</p>
        {d.comment&&<p><b>Комментарий клиента:</b> {d.comment}</p>}
        {!consult&&d.lat!=null&&d.lng!=null&&<RoadsideMap point={{lat:d.lat,lng:d.lng}} kind="request" />}
      </div>
      <div className="approved-pc-performer-next">
        <Pane title="Ход выполнения">
          {!consult&&<div className="approved-pc-stage-steps">
            {steps.map(([id,label],i)=><span key={id} className={d.status===id?'current':index>i?'done':''}>{label}</span>)}
          </div>}
          {consult&&detail.data?.you==='performer'&&['accepted','awaiting_confirmation'].includes(d.status)&&
            <a className="approved-pc-primary approved-pc-next-step" href={'#/order/'+d.id}>Открыть консультацию</a>}
          {step&&<button className="approved-pc-primary approved-pc-next-step" type="button"
            disabled={busy||!!previousStep||detail.loading||!!detail.error||!detail.data} onClick={takeStep}>{busy?'Отправляем…':step.label}</button>}
          {!detail.data&&!detail.error&&<p className="approved-pc-caveat">Проверяем возможность следующего действия…</p>}
          {!consult&&d.status==='en_route'&&<p className="approved-pc-caveat">Отметку «На месте» ставьте только после фактического прибытия; это не GPS-подтверждение.</p>}
          {!consult&&d.status==='working'&&<a className="approved-pc-primary approved-pc-next-step"
            href={'#/order/'+d.id}>Оформить выполненную работу и расчёт</a>}
          {d.status==='awaiting_confirmation'&&<p>{consult?'Консультация':'Работа'} ожидает подтверждения клиента. Оплата не считается состоявшейся.</p>}
          {(d.status==='completed'||d.status==='cancelled')&&<p>Заявка закрыта. История доступна для просмотра.</p>}
          <div className="approved-pc-case-actions">
            <a href={'#/order/'+d.id+'/chat'}>Чат по заявке</a>
            <a href={'#/order/'+d.id}>Все действия и история</a>
            {!tow&&<a href="#/techbase/master">ТехБаза</a>}
          </div>
        </Pane>
        <Pane title={tow?'Погрузка и передача':'Отчёт по работе'}>
          <OrderPhotoCapture orderId={String(d.id)} reviewOnly={d.you!=='performer'||['completed','cancelled'].includes(d.status)}/>
          <OrderPhotoGallery orderId={String(d.id)}/>
          <p className="approved-pc-caveat">Загруженные материалы прикрепляются к выбранному заказу. Закрытие и оплата подтверждаются отдельно.</p>
        </Pane>
      </div>
    </div>}
    {view==='vehicle'&&<div className="approved-pc-performer-content">
      <div><Photo v={v} href={'#/order/'+d.id+'/vehicle'}/><h3>{vehicleLabel(v)}</h3>
        <p><b>VIN:</b> {text(v?.vin)}</p><p><b>Номер:</b> {text(v?.plate)}</p>
        {v?.trailerPlate&&<p><b>Прицеп:</b> {v.trailerPlate}</p>}</div>
      <Pane title="Клиент и условия"><p><b>Клиент:</b> {text(d.client?.company_name||d.client?.name||d.client_name)}</p>
        {consult?<p>Консультация без выезда</p>:<p><b>Место:</b> {text(d.address||d.estimate?.zoneName)}</p>}
        {d.comment&&<p>{d.comment}</p>}
        <a className="approved-pc-small-link" href={'#/order/'+d.id+'/vehicle'}>Сведения и история транспорта →</a></Pane>
    </div>}
    {view==='bill'&&<Pane title="Расчёт и согласование">
      <p>{consult?'У консультации фиксированная стоимость.':'Сумма, расходники, время работы и подтверждение клиента доступны в действующей финансовой форме заказа.'}</p>
      <a className="approved-pc-primary" href={'#/order/'+d.id+'/finance'}>Открыть расчёт по заявке</a>
      <p className="approved-pc-caveat">Нельзя отмечать услугу оплаченной до подтверждения сервером.</p>
    </Pane>}
    {view==='chat'&&<Pane title="Связь по заявке">
      <p>Вся переписка привязана к текущему заказу. Личные номера участников не раскрываются.</p>
      <a className="approved-pc-primary" href={'#/order/'+d.id+'/chat'}>Открыть чат клиента</a>
    </Pane>}
    {view==='history'&&<Pane title="История заказа">
      <p><b>Текущий статус:</b> {consultationStage(d)||statusName(d)}</p>
      {Array.isArray(d.events)&&d.events.slice(-8).map((e:any,i:number)=><p className="approved-pc-evidence" key={String(e.id||i)}>
        {text(e.type)} · {text(e.created_at||e.at)}
      </p>)}
      <a className="approved-pc-primary" href={'#/order/'+d.id+'/history'}>Все этапы, документы и подтверждения</a>
    </Pane>}
  </section>;
}

function PerformDesk({tow}:{tow:boolean}){
  const {me}=useMe();
  const jobs=useLoad(()=>get<any[]>('/api/orders?as=performer'),[],e=>e.type==='order'||e.type==='connection_restored');
  const auctions=useLoad(()=>get<any[]>('/api/performer/auctions'),[],e=>e.type==='auction'||e.type==='order'||e.type==='connection_restored');
  const [mode,setMode]=useState<'work'|'offers'>('work');
  const offerRoot=useRef<HTMLElement>(null);
  usePerformerOfferFocus(offerRoot,!!auctions.error);
  const [returned,setReturned]=useState(()=>takeWorkContext('desktop'));
  const [chosen,setChosen]=useState(returned?.orderId??'');
  const [preserveReturn,setPreserveReturn]=useState(!!returned);
  const returnDone=useRef(false);
  const returnTarget=useRef<HTMLAnchorElement>(null),returnStatus=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    const reset=()=>{setReturned(null);setChosen('');setPreserveReturn(false);setMode('work');returnDone.current=true;};
    window.addEventListener('traksos-auth-session-change',reset);
    return()=>window.removeEventListener('traksos-auth-session-change',reset);
  },[]);
  const choose=(id:string)=>{setPreserveReturn(false);setChosen(id);};
  const verifiedJobs=!jobs.error&&jobs.data;
  const all=verifiedJobs||[];
  const review=all.filter(isSubmittedPerformerReview);
  const dispatch=all.filter(o=>!isSubmittedPerformerReview(o));
  const current=dispatch.filter((o:any)=>activeStates.has(o.status) && (!orderDate(o)||orderDate(o)<=todayISO()));
  const planned=dispatch.filter((o:any)=>activeStates.has(o.status)&&orderDate(o)>todayISO());
  const selected=[...current,...planned].find((o:any)=>String(o.id)===chosen)||(!preserveReturn?(current[0]||planned[0]):undefined);
  const returnMissing=preserveReturn&&!!verifiedJobs&&!selected;
  useLayoutEffect(()=>{
    if(returnDone.current||!returned||!preserveReturn||!verifiedJobs)return;
    const target=returnTarget.current??returnStatus.current;
    if(!target)return;
    returnDone.current=true;
    if(document.activeElement===document.body)target.focus({preventScroll:true});
  },[returned,preserveReturn,verifiedJobs,selected]);
  const offers=auctions.error?[]:auctions.data||[];
  return <main ref={offerRoot} className="approved-pc approved-pc-performer">
    <Heading title={tow?'Эвакуаторщик':'Выездной мастер'} roleArt={tow?'tow':'master'} roleIcon={tow?'tow':'master'} description={tow?'Эвакуации, погрузка, доставка и передача автомобиля':'Выезды, техника клиента, этапы работ и расписание'} ratingLabel={ownRatingLabel(me)}/>
    <Tabs label="Очереди исполнителя" items={[[ 'work','Текущая работа · '+(verifiedJobs?current.length:'—')+'  |  Запланировано · '+(verifiedJobs?planned.length:'—'),null ],
      ['offers','Новые предложения',auctions.data&&!auctions.error?offers.length:null]]} active={mode} onChange={(id)=>setMode(id as 'work'|'offers')}/>
    {jobs.error&&<section className="banner warn col" aria-label="Состояние моих заявок">
      <p role="status">Не удалось подтвердить список моих заявок. Следующие действия скрыты до успешной проверки.</p>
      <button type="button" className="btn ghost small" onClick={jobs.reload}>Повторить загрузку моих заявок</button>
    </section>}
    {mode==='work'&&current.length>0&&selected&&current.includes(selected)&&
      <a className="approved-pc-primary desk-priority-action" ref={returnTarget} href={'#/order/'+selected.id}
        onClick={event=>rememberWorkContext(event,String(selected.id),{kind:'desktop'})}>Открыть текущую заявку №{text(selected.number||selected.id)} →</a>}
    {returnMissing&&<p ref={returnStatus} role="status" tabIndex={-1}>Прежней заявки больше нет в текущем списке. Выберите другую явно.</p>}
    {mode==='offers'?<WorkLayout left={<Pane title="Параметры и доступность">
      <PcPerformerAvailability key={me?.id} onChanged={auctions.reload}/>
      <p>Предложения отобраны сервером по доступным специализациям и зоне работы.</p>
      <a className="approved-pc-small-link" href="#/work/me">Мои параметры →</a></Pane>}
      center={<Pane title={'Новые предложения · '+(auctions.data&&!auctions.error?offers.length:'—')}>
        {auctions.error&&<p className="approved-pc-empty"><span role="status">Не удалось загрузить новые предложения.</span> <button type="button" className="approved-pc-retry" data-performer-offer-focus="retry" onClick={auctions.reload}>Обновить</button></p>}
        <PerformerQueueFilters items={offers} error={!!auctions.error} loading={!auctions.data&&!auctions.error} focusEmptyResult>{items=>
          items.map((a:any)=><article key={a.order_id} className="approved-pc-offer" data-performer-offer-focus="offer">
            <Photo v={a}/><div><h3 tabIndex={-1} data-performer-offer-result>Заявка №{text(a.number||a.order_id)}</h3>
              <p>{vehicleLabel(a)} · {text(a.description||a.needName,'Описание в заявке')}</p>
              <p>{performerOfferPlace(a)}</p>
              {Number.isFinite(a.distance_km) && a.distance_km>=0 && <p className="note">{a.distance_km.toFixed(1)} км по прямой</p>}
              {a.my_price!=null&&<b>Отклик отправлен. Ожидаем выбора клиента.</b>}
              {a.limits?<OfferForm orderId={a.order_id} service={a.service} limits={a.limits} myPrice={a.my_price} compact onDone={auctions.reload}/>
                :<a className="approved-pc-small-link" href={'#/order/'+a.order_id}>Подробнее →</a>}
            </div>
          </article>)}</PerformerQueueFilters>
      </Pane>}
      right={<>{!jobs.error&&<Calendar items={planned}/>}<Bot message={tow?'Помогу с заказом и документами эвакуации.':'Помогу с заявкой и ТехБазой.'}/></>}/>
      :<WorkLayout left={<><Pane title={'В работе сегодня · '+(verifiedJobs?current.length:'—')}>
        {jobs.error?null:!jobs.data?<LoadingBlock/>:current.length?current.map((o:any)=>
        <RowItem key={o.id} label={'№'+text(o.number||o.id)} info={o.service==='consult'?'Консультация':text(o.address||o.description,statusName(o))} v={transport(o)}
          badge={consultationStage(o)||statusName(o)} active={selected?.id===o.id} onClick={()=>choose(String(o.id))}/>)
        :<Empty>На сегодня принятых работ нет.</Empty>}
      </Pane><Pane title={'Запланировано · '+(verifiedJobs?planned.length:'—')}>
        {planned.map((o:any)=><RowItem key={o.id} label={'№'+text(o.number||o.id)} info={orderDate(o)} v={transport(o)}
          onClick={()=>choose(String(o.id))} badge={statusName(o)}/>)}
        {verifiedJobs&&!planned.length&&<Empty>Записей на следующие дни нет.</Empty>}
      </Pane>{review.length>0&&<Pane title={'Сданные работы на проверке · '+review.length}>
        {review.map((o:any)=><RowItem key={o.id} label={'Заявка №'+text(o.number||o.id)}
          info={performerReviewLabel(o)} href={'#/order/'+o.id}/>)}
      </Pane>}</>}
      center={selected?<SelectedPerformerCase key={selected.id} order={selected} tow={tow}/>:<Pane title={tow?'Рабочая эвакуация':'Рабочая смена'} className="approved-pc-shift-empty">
        {jobs.error||returnMissing?null:!jobs.data?<LoadingBlock/>:
          <div className="approved-pc-shift-empty-body" data-orders="0">
            <div className="approved-pc-shift-empty-copy">
              <strong>{tow?'Готовы к следующей эвакуации':'Готовы к следующему выезду'}</strong>
              <p>{tow?'Принятых эвакуаций сейчас нет. Проверьте новые предложения по доступной зоне и технике.':
                'Принятых выездных заявок сейчас нет. Новые предложения появляются с учётом специализаций и зоны работы.'}</p>
              <button className="approved-pc-primary" type="button" onClick={()=>setMode('offers')}>Проверить предложения</button>
              <a className="approved-pc-small-link" href="#/work/me/schedule">Мой график и доступность →</a>
            </div>
            <ApprovedEmptyScene kind="shift"/>
          </div>}
      </Pane>}
      right={<>{!jobs.error&&<Calendar items={dispatch}/>}<Pane title="Моя смена"><PcPerformerAvailability key={me?.id} onChanged={auctions.reload}/></Pane>
        <Bot message={tow?'Помогу с погрузкой и документами.':'Подскажу по диагностике и заявке.'}/></>}/>}
  </main>;
}

function SelectedServiceCase({booking,headingRef}:{booking:any;headingRef:Ref<HTMLHeadingElement>}){
  const {me}=useMe(), id=String(booking.id);
  const details=usePrivateRead(async()=>{
    const row=await get<any>('/api/bookings/'+encodeURIComponent(id));
    if(String(row?.id)!==id)throw Error('Ответ не относится к выбранному ремонту');
    return row;
  },JSON.stringify([me?.id,getSessionEpoch(),id]),e=>e.type==='connection_restored'||e.type==='booking'&&(!e.bookingId||String(e.bookingId)===id));
  const [tab,setTab]=useState<'work'|'client'|'bill'|'chat'|'history'>('work');
  const d=details.data||booking;
  const v=d.vehicle||booking.vehicle;
  const statuses:[string,string][]=[
    ['expected','Ожидаем'],['arrived','Принято'],['diagnostics','Диагностика'],
    ['agreeing','Согласование'],['in_work','В работе'],['ready','К выдаче']
  ];
  const stage=d.status==='waiting_part'?'in_work':d.status;
  const position=statuses.findIndex(([id])=>id===stage);
  const deliveryState=stoDeliveryState(d.status);
  return <section className="approved-pc-case approved-pc-service-case">
    <header>
      <div><small>КАРТОЧКА РЕМОНТА · СТО</small><h2 ref={headingRef} className="approved-pc-sto-focus-target" tabIndex={-1}>Ремонт №{text(d.number||d.id)} · {text(d.statusName,'Текущий этап')}</h2></div>
      <span className="approved-pc-stage">{text(d.statusName,'В сервисе')}</span>
    </header>
    <Tabs label="Разделы выбранного ремонта" active={tab} onChange={id=>setTab(id as typeof tab)} items={[
      ['work','Работа',null],['client','Клиент и ТС',null],['bill','Смета',null],
      ['chat','Чат',null],['history','История',null]
    ]}/>
    {tab==='work'&&<>
      <div className="approved-pc-case-main approved-pc-sto-main">
        <Photo v={v} href={'#/base/car/'+d.id}/>
        <div className="approved-pc-facts">
          <h3>{vehicleLabel(v)}</h3>
          <p><b>Работы:</b> {text(d.needName||d.need,'Уточняются')}</p>
          <p><b>Проблема:</b> {text(d.comment||d.description,'Описание в карточке')}</p>
          <p><b>Поступление:</b> {text(d.whenDay,'Дата в заказе')} {text(d.acceptTime,'')}</p>
          <p><b>Клиент:</b> {text(d.client?.name)}</p>
          {v?.trailerPlate&&<p><b>Прицеп / полуприцеп:</b> {v.trailerPlate}</p>}
          {Array.isArray(d.works)&&d.works.length>0&&<p><b>Согласованные работы:</b> {d.works.join(', ')}</p>}
        </div>
      </div>
      <Pane title="Ход ремонта">
        <div className="approved-pc-stage-steps">
          {statuses.map(([id,label],i)=><span key={id}
            aria-current={id===stage?'step':undefined}
            className={stage===id?'current':position>=0&&position>i?'done':''}>{d.status==='waiting_part'&&id===stage?'Ждём запчасть':label}</span>)}
        </div>
        <p className="approved-pc-caveat">Следующий этап подтверждается в серверной карточке, после проверки прав и состояния ремонта.</p>
      </Pane>
      {deliveryState&&<Pane title={STO_DELIVERY_LABELS[deliveryState]}><p>{STO_DELIVERY_NEXT[deliveryState]}</p>
        {deliveryState==='disputed'&&<a className="approved-pc-small-link" href="#/support">Открыть поддержку →</a>}</Pane>}
      <div className="approved-pc-case-actions"><a className="approved-pc-primary" href={'#/base/car/'+d.id}>Открыть карточку ремонта</a></div>
    </>}
    {tab==='client'&&<div className="approved-pc-case-main approved-pc-sto-main">
      <Photo v={v} href={'#/base/car/'+d.id}/><div className="approved-pc-facts">
        <h3>{vehicleLabel(v)}</h3>
        <p><b>Клиент:</b> {text(d.client?.name)}</p>
        <p><b>VIN:</b> {text(v?.vin)}</p>
        <p><b>Госномер:</b> {text(v?.plate)}</p>
        {v?.trailerPlate&&<p><b>Прицеп:</b> {v.trailerPlate}</p>}
        <p><b>Как доставят:</b> {d.arrival==='tow'?'Эвакуатором':'Своим ходом / уточняется в деле'}</p>
        <a className="approved-pc-small-link" href={'#/base/car/'+d.id}>Карточка, история и документы →</a>
      </div>
    </div>}
    {tab==='bill'&&<Pane title="Смета / согласование">
      {d.amount!=null&&<p><b>Зафиксированная сумма:</b> {(Number(d.amount)/100).toLocaleString('ru-RU')} ₽</p>}
      <p>Работы, цены и согласование проверяются в карточке ремонта; цифры из макета не применяются автоматически.</p>
      <a className="approved-pc-primary" href={'#/base/car/'+d.id}>Открыть смету и согласование</a>
    </Pane>}
    {tab==='chat'&&<Pane title="Переписка с клиентом"><p>Сообщения и согласования связаны с реальным заказом.</p>
      <a className="approved-pc-primary" href={'#/base/car/'+d.id}>Открыть общение по ремонту</a></Pane>}
    {tab==='history'&&<Pane title="История обслуживания"><p>История, фото и изменения этапов доступны в карточке.</p>
      <a className="approved-pc-primary" href={'#/base/car/'+d.id}>Открыть журнал ремонта</a></Pane>}
    {details.error&&<div role="status" className="approved-pc-caveat">
      Показан краткий снимок ремонта; подробности не подтверждены.
      <button type="button" className="approved-pc-retry" disabled={details.loading} onClick={()=>void details.reload()}>Повторить чтение</button>
    </div>}
  </section>;
}

function stationArrivalLabel(day:unknown,acceptedClock:unknown){
  const iso=typeof day==='string'?day.slice(0,10):'';
  const date=/^\d{4}-\d{2}-\d{2}$/.test(iso)?new Date(iso+'T00:00:00Z'):null;
  const label=date&&!Number.isNaN(date.valueOf())&&date.toISOString().slice(0,10)===iso
    ?date.toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'}):'Дата уточняется';
  const clock=typeof acceptedClock==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(acceptedClock)
    ?acceptedClock:'Время уточняется';
  return label+' · '+clock;
}

function ServiceDesk(){
  const {me}=useMe();
  return <ServiceDeskAccount key={me?.id??'guest'}/>;
}
function ServiceDeskAccount(){
  const data=useStationQueue();
  const queueBlocked=data.loading||!!data.error;
  const [mode,setMode]=useState<StoDeskMode>('repair');
  const [chosen,setChosen]=useState('');
  const [delivery,setDelivery]=useState<StoDeskDeliveryFilter>('all');
  const caseHeading=useRef<HTMLHeadingElement>(null);
  const focusMove=useRef<{id:string;mode:StoDeskMode;trigger:HTMLButtonElement}|null>(null);
  const g=data.data?.groups;
  const expected=g?.expected||[];
  const buckets={req:g?.requests||[],repair:g?.repair||[],ready:g?.ready||[],done:g?.done||[],expected};
  const history=useStoRecentHistory<any>(buckets.done,()=>setChosen(''));
  const list=mode==='ready'?stoDeskDeliveryRows<any>(buckets.ready,delivery):mode==='done'?history.rows:buckets[mode];
  const selected=stoSelectedRow<any>(list,chosen);
  const moved=chosen&&!selected&&!queueBlocked?stoMovedSelection<any>(buckets,chosen):null;
  const modeLabels={req:'Входящие',repair:'В ремонте',ready:'Выдача и расчёт',done:'История',expected:'Ожидаем приезд'};
  useLayoutEffect(()=>{
    const pending=focusMove.current;
    if(!pending)return;
    focusMove.current=null;
    if(queueBlocked||pending.mode!==mode||String(selected?.id)!==pending.id)return;
    // An explicit jump removes its own button. A background read never moves focus.
    if(document.activeElement!==document.body&&document.activeElement!==pending.trigger)return;
    caseHeading.current?.focus();
  },[mode,queueBlocked,selected?.id]);
  const openMovedSection=(next:StoDeskMode,trigger:HTMLButtonElement)=>{
    focusMove.current={id:chosen,mode:next,trigger};
    setMode(next);
    if(next==='ready')setDelivery('all');
  };
  // A brand-new repair station must complete the real onboarding before its workdesk appears.
  if(data.data && !data.data.center) return <BaseHome />;
  const card=(b:any)=><RowItem stationQueue key={b.id} label={vehicleLabel(b.vehicle)} info={text(b.needName,b.statusName)}
      badge={b.statusName} active={selected?.id===b.id} onClick={()=>setChosen(String(b.id))} v={b.vehicle}/>;
  return <main className="approved-pc approved-pc-service">
    <Heading title="СТО / рембаза" roleArt="service" roleIcon="service" description={data.data?.center?.name||'Входящие обращения, ремонт, ожидание и выдача транспорта'}/>
    {g&&<StationQueueFreshness loading={data.loading} error={data.error} checkedAt={data.checkedAt} reload={data.reload}/>}
    {g&&buckets.req.length>0&&mode!=='req'&&<button type="button" className="approved-pc-primary desk-priority-action"
      onClick={()=>{setMode('req');setChosen('')}}>Требуют ответа · {buckets.req.length} →</button>}
    <Tabs label="Очереди СТО" active={mode} onChange={(id)=>{setMode(id as typeof mode);setChosen('')}} items={[
      ['req','Входящие',g?buckets.req.length:null],['repair','В ремонте',g?buckets.repair.length:null],
      ['ready','Выдача и расчёт',g?buckets.ready.length:null],['done','История',g?buckets.done.length:null]]}/>
    {!g?<LoadingBlock error={data.error} retry={data.reload}/>:<WorkLayout
      left={<><Pane title={mode==='repair'?'В ремонте':mode==='req'?'Новые обращения':mode==='ready'?'Выдача и расчёт':'История'}>
        {mode==='ready'&&<div className="row" role="group" aria-label="Состояние выдачи и расчёта">
          {(['all',...STO_DELIVERY_STATES] as const).map(state=><button key={state} type="button" className="chip" aria-pressed={delivery===state}
            onClick={()=>{setDelivery(state);setChosen('')}}>{state==='all'?'Все':STO_DELIVERY_LABELS[state]} · {stoDeskDeliveryRows<any>(buckets.ready,state).length}</button>)}
        </div>}
        {mode==='done'&&history.controls}
        {list.length?list.map(card):<Empty>{mode==='done'&&history.query?'По этому запросу в недавней истории ничего не найдено.':mode==='ready'&&delivery!=='all'?'В выбранном состоянии выдачи заявок нет.':'Заявок в этом разделе нет.'}</Empty>}
        {mode==='ready'&&delivery!=='all'&&!list.length&&buckets.ready.length>0&&<button className="btn ghost small" type="button" onClick={()=>{setDelivery('all');setChosen('')}}>Показать все заявки выдачи и расчёта</button>}</Pane>
        <Pane title={'Ожидаем приезд · '+expected.length}>{expected.map((b:any)=>
          <RowItem stationQueue key={b.id} label={vehicleLabel(b.vehicle)}
            info={[b.needName,stationArrivalLabel(b.whenDay,b.acceptTime)].filter(Boolean).join(' · ')} v={b.vehicle}
            href={'#/base/car/'+b.id} badge={text(b.statusName,'Ожидаем')}/>)}
          {!expected.length&&<Empty>Подтверждённых приездов сейчас нет.</Empty>}
        </Pane></>}
      center={chosen&&!selected?<Pane title="Выбранная запись">
        {queueBlocked?<p role="status">Проверяем актуальное состояние выбранной записи.</p>:moved?<><p role="status">Выбранная запись{moved.row.number!=null?' №'+moved.row.number:''} теперь в разделе «{modeLabels[moved.mode]}».</p>
          {moved.mode==='expected'&&<p>{stationArrivalLabel(moved.row.whenDay,moved.row.acceptTime)}</p>}
          {moved.mode!=='req'&&<a className="approved-pc-primary approved-pc-sto-moved-link" href={'#/base/car/'+moved.row.id}>Открыть выбранную запись →</a>}
          {moved.mode!=='done'&&moved.mode!=='expected'&&<button type="button" className="btn ghost small" onClick={e=>{
            if(moved.mode!=='done'&&moved.mode!=='expected')openMovedSection(moved.mode,e.currentTarget);
          }}>Перейти в раздел «{modeLabels[moved.mode]}»</button>}</>:<p role="status">Выбранная запись больше не доступна в этой выдаче. Выберите другую явно.</p>}
        <button type="button" className="btn ghost small" onClick={()=>setChosen('')}>Снять выбор</button>
      </Pane>:selected?(mode==='req'
       ?<section className="approved-pc-case approved-pc-service-case"><header><div><small>ВХОДЯЩЕЕ ОБРАЩЕНИЕ</small><h2 ref={caseHeading} className="approved-pc-sto-focus-target" tabIndex={-1}>Новая заявка · {vehicleLabel(selected.vehicle)}</h2></div>
          <span className="approved-pc-stage">{text(selected.statusName,'Ожидает ответа')}</span></header>
          <RequestCard key={selected.id} b={selected} onDone={data.reload} blocked={queueBlocked} canRespond={data.canUseQueue}/></section>
       :<SelectedServiceCase key={selected.id} booking={selected} headingRef={caseHeading}/>):<Pane title="Рабочий стол рембазы"><Empty>Выберите машину слева или откройте новые обращения.</Empty>
        {mode==='ready'&&buckets.ready.length>0?<button type="button" className="btn ghost small" onClick={()=>{setDelivery('all');setChosen('')}}>Показать все заявки выдачи и расчёта</button>:<a href="#/base/inbox" className="approved-pc-primary">Входящие заявки</a>}</Pane>}
      right={<><Calendar kind="service" items={[...expected,...buckets.repair]}/><Pane title="Управление"><StationAvailability/>
        <a className="approved-pc-small-link" href="#/base/money">Финансы СТО →</a></Pane><Bot message="Помогу с ремонтом, запчастями и заявками."/></>}/>}
  </main>;
}

/** Authorized live quote summary inside the approved insurance workdesk. */
function InsuranceProposals({requestId}:{requestId:string}){
  const caseData=useLoad(()=>get<any>('/api/insurance/requests/'+requestId),[requestId],
    e=>e.type==='vehicle_service'&&String(e.requestId)===String(requestId));
  const entries=caseData.data?.proposals||[];
  const stage=caseData.data?.request?.insurance_stage;
  const chosenId=caseData.data?.request?.insurance_choice_id;
  return <Pane title={'Предложения страховых компаний · '+(caseData.data?entries.length:'—')+' из 20'}>
    {!caseData.data?<LoadingBlock error={caseData.error} retry={caseData.reload}/>:
      entries.length?entries.slice(0,20).map((quote:any)=>
        <a key={quote.id} href={'#/insurance/request/'+requestId} className="approved-pc-quote">
          <strong>{text(quote.company,'Страховая компания')} · {text(quote.product,'Полис')}</strong>
          <span>{Number.isFinite(Number(quote.premium_kopecks))?
            new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(Number(quote.premium_kopecks)/100):'Стоимость уточняется'}</span>
          {chosenId===quote.id&&<em>Выбран клиентом</em>}
        </a>)
      :<Empty>Предложения ещё подготавливаются. Данные появятся после сохранения в страховом деле.</Empty>}
    {stage==='offers_sent'&&<p className="approved-pc-caveat">Варианты отправлены. Ожидаем решения клиента.</p>}
    <a className="approved-pc-small-link" href={'#/insurance/request/'+requestId}>Открыть все варианты, документы и переписку →</a>
  </Pane>;
}

/** Only a response for the current authorized partner queue page may be rendered. */
function usePcPartnerPage(path:string,scope:string,enabled:boolean){
  const [revision,setRevision]=useState(0);
  const readScope=JSON.stringify([scope,path]);
  const key=JSON.stringify([readScope,revision]);
  const [result,setResult]=useState<{key:string;scope:string;data:ServiceQueuePage<any>|null;error:string}>({key:'',scope:'',data:null,error:''});
  const reload=()=>setRevision(n=>n+1);
  useEffect(()=>{
    let live=true;
    if(enabled)void get<unknown>(path).then(value=>{
      const data=readQueueForPath<any>(value,path);
      if(!data)throw Error('Некорректный ответ от сервера');
      if(live)setResult({key,scope:readScope,data,error:''});
    }).catch(e=>{if(live)setResult({key,scope:readScope,data:null,error:e instanceof Error?e.message:'Не удалось получить сведения'});});
    return ()=>{live=false;};
  },[key,enabled]);
  useEffect(()=>{
    if(!enabled)return;
    return onEvent(e=>{if(e.type==='vehicle_service'||e.type==='connection_restored')reload();});
  },[enabled,scope]);
  return {data:enabled&&result.key===key?result.data:null,
    pendingData:enabled?pendingQueueSnapshot(result,readScope,key):null,
    error:enabled&&result.key===key?result.error:'',reload};
}

function InsuranceDesk({inspection}:{inspection:boolean}){
  const {me,mode}=useMe();
  return <InsuranceDeskContent key={(me?.id??'signed-out')+':'+mode+':'+inspection} inspection={inspection}/>;
}
function InsuranceDeskContent({inspection}:{inspection:boolean}){
  const {me,mode:accountMode}=useMe();
  const [mode,setMode]=useState<InsuranceQueueGroup | 'all'>(inspection ? 'active' : 'action');
  const [chosen,setChosen]=useState('');
  const [page,setPage]=useState(1);
  const resultsHeading=useRef<HTMLHeadingElement>(null);
  const selectedHeading=useRef<HTMLHeadingElement>(null);
  const pendingRetryFocus=useRef(false);
  const pendingCaseFocus=useRef<{mode:'active'|'all';id:string;trigger:HTMLButtonElement}|null>(null);
  const allowed=!!me?.roles.some(role=>role==='insurer'||(inspection&&role==='inspection_operator'));
  const path=queuePath(inspection?'/api/insurer/inspections':'/api/insurer/requests',
    mode==='all'?'all':mode==='closed'?'history':'active',page,'',
    inspection?{}:mode==='action'?{group:'action'}:mode==='active'?{group:'working'}:{});
  const queue=usePcPartnerPage(path,(me?.id??'signed-out')+':'+accountMode,allowed);
  const checking=queue.pendingData!==null;
  const totals=queue.data??queue.pendingData;
  const source={data:totals?.items??null,error:queue.error,reload:queue.reload};
  const items=source.data??[];
  const totalFor=(id:InsuranceQueueGroup|'all')=>!totals?null:
    id==='closed'?totals.history:id==='all'?totals.active+totals.history:
    id==='action'?totals.action:inspection?totals.active:totals.working;
  const count=totalFor(mode)??0;
  const pages=totals?pageCount(count,totals.pageSize):1;
  const changePage=(next:number)=>{
    pendingRetryFocus.current=false;pendingCaseFocus.current=null;setPage(next);setChosen('');
  };
  const findSelected=(next:'active'|'all',trigger:HTMLButtonElement)=>{
    pendingRetryFocus.current=false;
    pendingCaseFocus.current={mode:next,id:chosen,trigger};
    setMode(next);setPage(1);
  };
  const retry=()=>{pendingRetryFocus.current=true;queue.reload();};
  useEffect(()=>{
    if(!queue.data||!pendingRetryFocus.current)return;
    pendingRetryFocus.current=false;
    const active=document.activeElement;
    if(active===document.body||active===null||active===resultsHeading.current)resultsHeading.current?.focus();
  },[queue.data]);
  const stageLabel = (o:any) => insurancePresentation(o.insurance_stage,o.status,'partner').label;
  const filters:[InsuranceQueueGroup | 'all',string][] = inspection
    ? [['active','Осмотры в работе'],['closed','История']]
    : [['action','Требуют действий'],['active','В работе'],['all','Все'],['closed','История']];
  const selected=partnerPcSelected(items,chosen);
  const selectedId=selected?String(selected.id):'';
  useLayoutEffect(()=>{
    const pending=pendingCaseFocus.current;
    if(!pending)return;
    if(!allowed||pending.id!==chosen||pending.mode!==mode){pendingCaseFocus.current=null;return;}
    if(!queue.data&&!queue.error)return;
    pendingCaseFocus.current=null;
    const active=document.activeElement;
    if(active!==document.body&&active!==pending.trigger)return;
    const target=queue.data&&selectedId===pending.id?selectedHeading.current:resultsHeading.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
  },[allowed,chosen,mode,queue.data,queue.error,selectedId]);
  const missingSelection=!!source.data&&!!chosen&&!selected;
  const both=me?.roles.includes('insurer')&&me?.roles.includes('inspection_operator');
  return <main className="approved-pc approved-pc-insurance">
    <Heading title={inspection?'Оператор техосмотра':'Страховой партнёр'}
      roleArt={inspection?'inspection':'insurer'}
      roleIcon={inspection?undefined:'insurer'}
      artKey={inspection?'inspection':'insurance'}
      description={inspection?'Назначенные проверки, результаты осмотра и документы':'Назначенные страховые дела, варианты полисов и документы'}/>
    {both&&<div className="approved-pc-partner-switch"><a className={!inspection?'selected':''} href="#/as/insurer">Страхование</a>
      <a className={inspection?'selected':''} href="#/as/inspection">Техосмотр</a></div>}
    <Tabs items={filters.map(([id,label])=>[id,label,totalFor(id)])} active={mode} onChange={id=>{setMode(id as typeof mode);changePage(1)}}/>
    <WorkLayout left={<Pane title={inspection?'Назначенные осмотры':'Страховые заявки'}>
      <h3 ref={resultsHeading} className="approved-pc-partner-focus-target" tabIndex={-1}>Результаты · страница {page}</h3>
      {checking&&<p role="status">Проверяем назначения. Действия по делу доступны после подтверждения.</p>}
      {(totals||page>1)&&<div className="row" role="group" aria-label={inspection?"Страницы техосмотров":"Страницы страховых заявок"}>
        <button type="button" className="btn ghost small" disabled={page<=1} onClick={()=>changePage(page-1)}>Назад</button>
        <span>{totals?'Страница '+page+' из '+pages+' · Всего: '+count:'Страница '+page+' · число страниц уточняется'}</span>
        <button type="button" className="btn ghost small" disabled={!totals||page>=pages} onClick={()=>changePage(page+1)}>Далее</button>
        {!totals&&page>2&&<button type="button" className="btn ghost small" onClick={()=>changePage(1)}>К первой странице</button>}
        {totals&&page>pages&&<button type="button" className="btn ghost small" onClick={()=>changePage(pages)}>К последней странице</button>}
      </div>}
      {!source.data?<LoadingBlock error={source.error} retry={retry}/>:items.length?items.map((o:any)=>
        <RowItem key={o.id} label={(inspection?'ТО ':'Полис ')+vehicleLabel(o)} info={text(o.comment)}
          active={selected?.id===o.id} controls="partner-pc-selected-case" onClick={()=>{pendingCaseFocus.current=null;setChosen(String(o.id));}} badge={inspection ? inspectionStatusLabel(o.status) : stageLabel(o)} v={o}/>)
        :<Empty>{!inspection && mode==='active' ? 'Нет заявок в работе.' : 'Назначенных заявок в выбранном разделе нет.'}</Empty>}
    </Pane>}
    center={<div id="partner-pc-selected-case">{selected?<section className="approved-pc-case">
      <header><div><small>{inspection?'ДЕЛО ТЕХОСМОТРА':'СТРАХОВОЕ ДЕЛО'}</small><h2 ref={selectedHeading} className="approved-pc-partner-focus-target" tabIndex={-1} title={String(selected.id)}>№{partnerCaseDisplayNumber(selected)}</h2></div>
        <span className="approved-pc-stage">{inspection ? inspectionStatusLabel(selected.status) : stageLabel(selected)}</span></header>
      <div className="approved-pc-case-main"><Photo v={selected}/><div className="approved-pc-facts">
        <h3>{vehicleLabel(selected)}</h3>
        {inspection?<><p><b>Клиент:</b> {text(selected.client_name||selected.client?.name)}</p><p><b>VIN:</b> {text(selected.vin)}</p></>:<>
          <p><b>Госномер:</b> {text(selected.plate,'Не указан')}</p>
          <p><b>Срок полиса:</b> {partnerPcPolicyExpiry(selected.policy_expires_on)??'Не указан'}</p>
          <p className="approved-pc-caveat">Данные клиента и VIN проверяются в доступной карточке дела.</p>
        </>}
        <p><b>Заявка:</b> {text(selected.comment,'Детали внутри дела')}</p>
      </div></div>
      {checking?<p>Проверяем актуальность выбранного дела…</p>:inspection?<><Pane title="Этапы осмотра"><p>Заявка → Назначение → Проверка → Фиксация результата</p>
        <p>Отметка о выполнении не является выдачей диагностической карты и не направляет её в ЕАИСТО.</p></Pane>
        <a className="approved-pc-primary approved-pc-inspection-open" href={"#/inspections/"+encodeURIComponent(String(selected.id))}>Открыть рабочую обработку осмотра</a></>
      :<><InsuranceProposals requestId={String(selected.id)}/>
        <a className="approved-pc-primary approved-pc-insurance-open" href={'#/insurance/request/'+selected.id}>Открыть дело, варианты и переписку</a></>}
    </section>:<Pane title={inspection?'Техосмотры':'Страхование'}
      className={source.data ? 'approved-pc-insurance-empty-visual' : ''}>
      {!source.data?<LoadingBlock error={source.error} retry={retry}/>:missingSelection?<div className="stack" role="status">
        <p>Выбранное дело больше не находится на этой странице. Оно могло перейти в другой раздел или стать недоступным. Другое дело не выбрано автоматически.</p>
        {!inspection&&mode!=='active'&&<button type="button" className="btn ghost small" onClick={event=>findSelected('active',event.currentTarget)}>Найти выбранное дело в работе</button>}
        {!inspection&&mode!=='all'&&<button type="button" className="btn ghost small" onClick={event=>findSelected('all',event.currentTarget)}>Проверить все назначенные дела</button>}
        <p>Можно явно выбрать другую строку списка.</p>
      </div>:<Empty>Пока нет открытого дела. Новые назначенные заявки появятся здесь.</Empty>}
    </Pane>}</div>}
    right={<>{inspection?<Pane title="Календарь"><p className="approved-pc-caveat">Расписание визитов пока не подключено. Назначение осмотра оператору не означает запись на определённую дату.</p></Pane>:<Pane title="Календарь"><p className="approved-pc-caveat">Расписание страховых дел пока не подключено. Дата подачи заявки и срок полиса не являются датой визита.</p></Pane>}<Pane title="Документы и следующее действие"><p>Проверяйте полноту документов в карточке выбранного дела.</p>
      {selected&&!inspection&&!checking&&<a className="approved-pc-small-link" href={'#/insurance/request/'+selected.id}>Документы и предложения →</a>}
      {inspection&&<p className="approved-pc-caveat">Официальные карты/ЕАИСТО пока не подключены.</p>}
      </Pane><Bot message={inspection?'Помогу с порядком осмотра и документами.':'Помогу со страховым делом и документами.'}/></>}/>
  </main>;
}

function ModeratorSelectedCase({id}:{id:string}){
  const detail=useLoad(()=>get<any>('/api/mod/cases/'+id),[id],e=>e.type==='mod_case');
  const c=detail.data;
  return <section className="approved-pc-case">
    <header><div><small>ПРОВЕРЯЕМОЕ ДЕЛО</small><h2>Дело №{text(c?.number||id)}</h2></div>
      {c&&<span className="approved-pc-stage">{text(c.kindName,'Разбирательство')}</span>}
    </header>
    {!c?<LoadingBlock error={detail.error} retry={detail.reload}/>:<>
      <h3>{text(c.title)}</h3>
      {c.text&&<Pane title="Обстоятельства"><p className="approved-pc-evidence">{c.text}</p></Pane>}
      {c.order&&<Pane title="Связанная заявка">
        <p><b>№{text(c.order.number)}</b> · {text(SERVICES[c.order.service]?.name||c.order.service)}</p>
        <p>Клиент: {text(c.order.client_name)} · Исполнитель: {text(c.order.performer_name)}</p>
        {c.order.result_note&&<p className="approved-pc-evidence">Комментарий исполнителя: {c.order.result_note}</p>}
        <a className="approved-pc-small-link" href={'#/order/'+c.order.id}>Открыть связанную заявку →</a>
      </Pane>}
      {c.booking&&<Pane title="Данные СТО"><p>{text(c.booking.center)} · счёт №{text(c.booking.number)}</p>
        <p>{Array.isArray(c.booking.works)?c.booking.works.join(', '):'Работы в деталях дела'}</p></Pane>}
      {!!c.chat?.length&&<Pane title={'Переписка по делу · '+c.chat.length}>
        {c.chat.slice(-5).map((m:any,i:number)=><p key={String(m.id||i)} className="approved-pc-evidence">
          <b>{text(m.sender,'Участник')}</b>: {text(m.body,'Сообщение без текста')}
        </p>)}
        <a className="approved-pc-small-link" href={'#/admin/case/'+id}>Вся переписка и хронология →</a>
      </Pane>}
      {c.review&&<Pane title="Отзыв"><p>Рейтинг: {text(c.review.stars)}</p>
        <p>{text(c.review.text,'Текст отзыва отсутствует')}</p></Pane>}
      {Array.isArray(c.log)&&c.log.length>0&&<p className="approved-pc-caveat">Записей в журнале: {c.log.length}. Полный журнал — в деле.</p>}
      {c.status!=='open'&&<p className="approved-pc-caveat">Уже принятое решение: {text(c.decisionName)}.</p>}
      <div className="approved-pc-case-actions">
        <a className="approved-pc-primary" href={'#/admin/case/'+id}>Открыть проверку и принять решение</a>
      </div>
      <p className="approved-pc-caveat">Решения доступны только при разрешённом доступе и сохраняются с записью в журнале. Здесь нет неподтверждённых блокировок или финансовых операций.</p>
    </>}
  </section>;
}

function ModeratorDesk(){
  const [kind,setKind]=useState<'dispute'|'appeal'|'review'>('dispute');
  const source=useLoad(()=>get<any>('/api/mod/cases?kind='+kind),[kind],e=>e.type==='mod_case');
  const [chosen,setChosen]=useState('');
  const confirmed=source.error?null:source.data;
  const items=confirmed?.items||[];
  const selected=items.find((o:any)=>String(o.id)===chosen)||items[0];
  return <main className="approved-pc approved-pc-moderator">
    <Heading title="Модератор" roleArt="moderator" description="Споры, обращения, проверка партнёров и журнал решений"/>
    <Tabs active={kind} onChange={id=>{setKind(id as typeof kind);setChosen('')}} items={[
      ['dispute','Споры и жалобы',null],['appeal','Обжалования',null],['review','Отзывы и отметки',null]]}/>
    <div className="approved-pc-subnav"><a href="#/moderation/support">Обращения</a><a href="#/moderation/verify">Проверка партнёров</a>
      <a href="#/moderation/flagged">Подозрительные сообщения</a><a href="#/moderation/cases">Журнал решений</a></div>
    <WorkLayout left={<Pane title="Очередь обращений">{!confirmed?<LoadingBlock error={source.error} retry={source.reload}/>:items.length?
      items.map((o:any)=><RowItem key={o.id} label={'№'+text(o.number)} info={text(o.title)}
        badge={o.priority===1?'Срочно':'На проверке'} active={selected?.id===o.id} onClick={()=>setChosen(String(o.id))}/>)
      :<Empty>Открытых дел в очереди нет.</Empty>}</Pane>}
      center={selected?<ModeratorSelectedCase id={String(selected.id)}/>:<Pane title="Модерация">
        {!confirmed?<LoadingBlock error={source.error} retry={source.reload}/>:<Empty>Выберите обращение слева.</Empty>}
      </Pane>}
      right={<><Pane title="Что проверить"><p>✓ Связанная заявка и статус</p><p>✓ Доказательства обеих сторон</p><p>✓ Переписка и правила площадки</p><p>✓ Основание и журнал решения</p></Pane>
        <Pane title="Рабочие инструменты"><a className="approved-pc-small-link" href="#/moderation/support">Очередь поддержки →</a>
          <a className="approved-pc-small-link" href="#/moderation/verify">Проверка партнёров →</a></Pane></>}/>
  </main>;
}
function AdminDesk(){
  const summary=useLoad(()=>get<any>('/api/admin/summary'),[],e=>['order','mod_case','service','partner','registry'].includes(e.type));
  const live=useLoad(()=>get<any[]>('/api/admin/live'),[],e=>e.type==='order');
  const d=summary.error?null:summary.data;
  const confirmedLive=live.error?null:live.data;
  const [geoChoice,setGeoChoice]=useState('');
  const geoCenters = (Array.isArray(d?.coverage?.centers)?d.coverage.centers:[])
    .filter((c:any)=>Number.isFinite(c?.lat)&&Number.isFinite(c?.lng)
      &&Math.abs(c.lat)<=90&&Math.abs(c.lng)<=180);
  const geoSelected = geoCenters.find((c:any)=>c.id===geoChoice)||geoCenters[0];
  const alertItems=(confirmedLive||[]).filter((o:any)=>o.unilateral_status==='disputed'||o.status==='no_performer'||o.is_sos).slice(0,5);
  const tiles:[string,string,string][]=[['Заявок сегодня',d?number(d.today?.orders):'—','#/admin/section/cases'],
    ['На линии',d?number((d.today?.mastersOnline||0)+(d.today?.towOnline||0)):'—','#/admin/section/dispatch'],
    ['Открытые споры',d?number(d.today?.disputesOpen):'—','#/admin/section/queue'],
    ['В очереди модерации',d?number(d.today?.modOpen):'—','#/admin/section/queue']];
  return <main className="approved-pc approved-pc-admin">
    <Heading title="Центр управления TrakSOS" roleArt="admin" description="Операции · Партнёры · Заявки · Проверки · Безопасность"/>
    <div className="approved-pc-metrics">{tiles.map(([label,value,href])=><a href={href} key={label}><small>{label}</small><strong>{value}</strong></a>)}</div>
    <WorkLayout left={<><Pane title="Требуют внимания">{!confirmedLive?<LoadingBlock error={live.error} retry={live.reload}/>:alertItems.length?
      alertItems.map((o:any)=><RowItem href={'#/order/'+o.id} key={o.id} label={'№'+text(o.number)} info={text(o.address,statusName(o))}
        badge={statusName(o)}/>):<Empty>Срочных заявок в текущей выборке нет.</Empty>}
    </Pane><Pane title="Управление"><a className="approved-pc-small-link" href="#/admin/section/registry">Единая база компаний и партнёров →</a>
      <a className="approved-pc-small-link" href="#/admin/section/payments">Финансы и комиссии →</a>
      <a className="approved-pc-small-link" href="#/admin/section/diagnostics">Журнал ошибок →</a></Pane></>}
    center={<><Pane title="Рабочая сводка"><div className="approved-pc-stats">
      <p><b>Заявок сегодня</b><strong>{d?number(d.today?.orders):'—'}</strong></p>
      <p><b>Мастеров на линии</b><strong>{d?number(d.today?.mastersOnline):'—'}</strong></p>
      <p><b>Эвакуаторщиков на линии</b><strong>{d?number(d.today?.towOnline):'—'}</strong></p>
      <p><b>Ждут подтверждения суммы</b><strong>{d?number(d.money?.awaitingConfirmation):'—'}</strong></p></div>
      {summary.error&&<LoadingBlock error={summary.error} retry={summary.reload}/>}
      <div className="approved-pc-case-actions"><a className="approved-pc-primary" href="#/admin/section/summary">Полная сводка</a>
        <a href="#/admin/section/stats">Аналитика</a><a href="#/admin/section/settings">Настройки</a></div>
      </Pane>
      {!d
        ? <div className="approved-pc-geo-loading"><span>Карта партнёров</span><LoadingBlock error={summary.error} retry={summary.reload}/></div>
        : geoCenters.length>0
        ? <Pane title={'Карта партнёрских СТО · '+geoCenters.length} className="approved-pc-geo-live">
            {geoCenters.length>1&&<div className="approved-pc-geo-switch" role="group" aria-label="Выбор партнёрского СТО">
              {geoCenters.map((c:any)=><button type="button" key={c.id} className={c.id===geoSelected?.id?'selected':''}
                aria-pressed={c.id===geoSelected?.id}
                onClick={()=>setGeoChoice(c.id)}>{text(c.name,'СТО')}</button>)}
            </div>}
            <div className="approved-pc-geo-details">
              <strong>{text(geoSelected?.name,'Партнёрское СТО')}</strong>
              <small>{text(geoSelected?.address,'Адрес не указан')}</small>
            </div>
            <RoadsideMap point={{lat:geoSelected.lat,lng:geoSelected.lng}} kind="service"
              address={geoSelected.address}/>
            <p className="approved-pc-caveat">Показаны только проверенные действующие СТО с фактическими координатами. Это не карта передвижения клиентов.</p>
            <a className="approved-pc-small-link" href="#/admin/section/registry">Все партнёры в реестре →</a>
          </Pane>
        : <details className="approved-pc-geo-compact">
            <summary><span className="approved-pc-geo-compact-title">Карта обслуживания</span>
              <span className="approved-pc-geo-compact-state">Пока нет подтверждённых точек</span>
              <span className="approved-pc-geo-chevron" aria-hidden="true"/></summary>
            <div className="approved-pc-geo-compact-body">
              <p>Карта раскроется автоматически, когда у проверенных партнёрских СТО появятся реальные координаты. Пока показывать нечего.</p>
              <a href="#/admin/section/registry">Открыть реестр партнёров →</a>
            </div>
          </details>}
      </>}
    right={<><Pane title="Состояние платформы"><p>Реальный статус интеграций — в диагностике; зелёные индикаторы из макета не являются подтверждением работы.</p>
      <a className="approved-pc-small-link" href="#/admin/section/diagnostics">Открыть диагностику →</a></Pane>
      <Pane title="Тестовые кабинеты"><div className="approved-pc-role-grid">
        {[['client','Клиент'],['owner','Владелец'],['driver','Водитель'],['master','Мастер'],
          ['tow','Эвакуатор'],['service','СТО'],['master_service','Мастер + СТО'],
          ['insurer','Страхование'],['inspection','Техосмотр'],['courier','Курьер'],
          ['moderator','Модератор'],['admin','Администратор']]
          .map(([id,label])=><a key={id} href={'#/admin/test-center/'+id}>{label}</a>)}
      </div><a className="approved-pc-primary" href="#/admin/test-center">Открыть тест-центр</a></Pane></>}/>
  </main>;
}
