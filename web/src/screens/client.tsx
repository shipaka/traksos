import {notifyTrakBotMotion,readTrakBotStill,saveTrakBotStill} from '../trakbotMotion.ts';
import {MyWarrantyClaims} from './warrantyClaims.tsx';
import {clearGaragePending,garageIntentHash,keepGaragePending,readGaragePending,type GarageCreatePayload} from './garageCreatePending20261213.ts';
import './knownPerformerInvite20261212.css';
import {readOrderGps,requiresPointConfirmation,sameOrderAddress,validRoadKm,type OrderGps} from './orderLocationInput.ts';
import { OrderVehiclePicker } from './orderVehiclePicker.tsx';
import {useGarageDriverAssignment} from './garageDriverAssignment20261213.tsx';
import { GarageTrailers } from './garageTrailers.tsx';
import { vehiclePlateSearchKey } from './vehiclePlateSearch.ts';
import { DiagnosticTimelineContent,type DiagnosticTimelineItem } from './miniTimeline.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type MouseEvent } from 'react';
import { ApiError, get, getToken, getSessionEpoch, post, postOrder, put, patch, del, rub, fmtTime, fmtPhone } from '../api.ts';
import {profileFields,profilePatch,profileConflicts,readProfileFields,remainingProfileDraft} from '../profileRecovery.ts';
import { SERVICES, SYMPTOMS, TIERS, STATUS, CONSULT_CONF, ON_SITE, RESULTS } from '../dict.ts';
import { useLoad, useAction, useMe, go, Loading, Field, Chips, Back, VehicleFields, LiveStrip, type VehicleValue } from '../ui.tsx';
import { BookingList, isOpenBooking } from './base.tsx';
import { groupClosedCases, closedCaseTimeline } from './fleetArchiveQa20261210.ts';
import {archiveStepMatches,noArchiveFilters,type ArchiveFilters} from './clientArchiveFilters20261213.ts';
import { DriverRules } from './fleet.tsx';
import { VehicleServiceApplication, VehicleServiceHistory } from './vehicleServices.tsx';
import { native } from '../native.ts';
import {InnInput,validInnLength} from '../innInput.tsx';
import { saveNewOrderDraft, readNewOrderDraft, clearNewOrderDraft, type SavedNewOrderDraft } from '../orderDraft.ts';
import { insurancePresentation, isOpenInsuranceRequest } from '../insurancePresentation.ts';
import { VehiclePhotoLink } from '../vehicleVisual.tsx';
import { APPROVED_VISUALS } from '../approvedVisuals.ts';
import { ApprovedEmptyScene } from '../approvedEmptyScene.tsx';
import { ApprovedServiceIllustration } from '../approvedServiceIllustration.tsx';
import { ApprovedOrderTruck } from '../approvedOrderTruck.tsx';
import { AndroidClientWorkspace, useMobileWorkspace } from './androidWorkspaces.tsx';
import { usePrivateRead } from './privateRead20261124.ts';
import { keepQueueControlVisible } from './queueControlVisibility20261211.ts';
import {decodeCollaborators,previousCallService,confirmedCollaborator,type CollaborationRow} from './clientPerformerRecovery20261209.ts';
import { ClientCalendar } from './clientCalendar.tsx';
import {archiveReturnKey,readArchiveReturn,archiveReturnY,archiveEntryKey,readArchiveEntry,readArchiveTabReturn,writeArchiveTabReturn,holdArchiveAnchor} from './clientArchiveReturn20261211.ts';
import { readOrderPrefill, saveOrderPrefill, clearOrderPrefill } from '../orderPrefill.ts';
import { readTrakbotConsultation, clearTrakbotConsultation } from '../trakbotConsultationHandoff.ts';
import {checkedOrderPricing,vehicleDraft,vehicleDelta,vehicleConflicts} from './fleetGarageQa20261210.ts';

// Главная: «Что случилось?» и услуги — как в демо --------------------------

/** Подставляет цены площадки в подсказки: {consult}, {eco}, {pro}, {tow} */
export function usePrices() {
  const pricing = useLoad(() => get('/api/pricing'), []);
  const p = pricing.data;
  const fill = (t: string) => !p?.tiers?.eco || !p?.tiers?.pro ? t.replace(/\{\w+\}/g, '…') : t
    .replace('{consult}', Number.isSafeInteger(p.consult?.price) && p.consult.price>0 ? rub(p.consult.price) : 'цена уточняется')
    .replace('{eco}', rub(p.tiers.eco.callOut)).replace('{pro}', rub(p.tiers.pro.callOut))
    .replace('{tow}', rub(p.towBase ?? 3_000_000));
  return { pricing: p, fill };
}


/** Same cabinet, but owner-disabled non-emergency actions are visibly unavailable. */
function FleetShortcut({href,locked,className,children}:{
  href:string; locked:boolean; className:string; children:ReactNode;
}) {
  return <a href={locked ? undefined : href} role={locked ? 'group' : undefined}
    className={className+(locked ? ' fleet-limited' : '')} aria-disabled={locked || undefined}>
    {children}
  </a>;
}

export function Home() {
  const {me}=useMe();
  return <ClientHomeForAccount key={me?.id??'guest'}/>;
}
function ClientHomeForAccount() {
  const {me}=useMe();
  const mobileWorkspace = useMobileWorkspace();
  const fleetRules = usePrivateRead<any>(()=>me?.owner_id?get('/api/fleet/rules'):Promise.resolve(null),
    'fleet-rules:'+(me?.id??'guest')+':'+(me?.owner_id??''));
  const restricted = (permission:'repair'|'tow'|'service'|'consult'|'insurance'|'inspection'|'shop') =>
    !!me?.owner_id && (!fleetRules.data || fleetRules.data.allow?.[permission] === false);
  const restrictionCopy=fleetRules.error?'Не удалось проверить права — повторите запрос'
    :fleetRules.loading?'Проверяем разрешения автопарка…'
      :'Ограниченный доступ · разрешает владелец';
  // Preserve only a navigation ID, never a private order snapshot or stale actions.
  const lastOrder=useRef<{id:string;epoch:number}|null>(null);
  const orderReadSerial=useRef(0);
  const [unconfirmedOrder,setUnconfirmedOrder]=useState<{id:string;epoch:number}|null>(null);
  const active = usePrivateRead<any[]>(async()=>{
    const serial=++orderReadSerial.current,epoch=getSessionEpoch();
    setUnconfirmedOrder(null);
    try{
      const data=await get<any[]>('/api/orders');
      if(!Array.isArray(data))throw new Error('Некорректный ответ списка заявок');
      if(serial===orderReadSerial.current&&epoch===getSessionEpoch()){
        const current=data.find(o=>['accepted','en_route','arrived','working','awaiting_confirmation'].includes(o.status))
          ??data.find(o=>o.status==='searching');
        lastOrder.current=typeof current?.id==='string'&&current.id?{id:current.id,epoch}:null;
      }
      return data;
    }catch(error){
      if(serial===orderReadSerial.current&&epoch===getSessionEpoch()){
        if(error instanceof ApiError&&error.status>=500&&error.status<600&&lastOrder.current?.epoch===epoch)
          setUnconfirmedOrder(lastOrder.current);
        else lastOrder.current=null;
      }
      throw error;
    }
  },'home-orders:'+(me?.id??'guest'),e=>e.type==='order');
  const staleOrder=active.error&&unconfirmedOrder?.epoch===getSessionEpoch()?unconfirmedOrder:null;
  const services = usePrivateRead<any[]>(()=>get('/api/vehicle-service-requests'),
    'home-services:'+(me?.id??'guest'),
    e=>e.type==='vehicle_service'||e.type==='connection_restored');
  const insuranceInProgress = (services.data ?? []).filter(r =>
    r.kind === 'insurance' && isOpenInsuranceRequest(r.status));
  const live = (active.data ?? []).filter((o: any) => !['completed', 'cancelled'].includes(o.status));
  // The same approved Android-sized workspace is the ONLY signed-in phone UI,
  // both in the APK WebView and the mobile browser. Previously the browser
  // silently fell through to the obsolete desktop hero and widgets.
  // Keep fleet permissions and real order data identical across both.
  if (mobileWorkspace) return <main className="client-home client-dashboard">
    {fleetRules.error&&<section className="card stack" role="alert">
      <b>Не удалось проверить разрешения автопарка</b>
      <button type="button" className="btn ghost small"
        onClick={()=>{void fleetRules.reload();}}>Повторить проверку доступа</button>
    </section>}
    {services.error&&<section className="card stack" role="alert">
      <b>Не удалось проверить активные страховые обращения</b>
      <button type="button" className="btn ghost small"
        onClick={()=>{void services.reload();}}>Повторить загрузку обращений</button>
    </section>}
    {staleOrder&&<section className="card stack" role="status">
      <b>Последняя известная активная заявка</b>
      <p>Статус не подтверждён: сервер временно недоступен. Карточка проверит актуальные данные и доступ заново.</p>
      <a className="btn ghost" href={'#/order/'+encodeURIComponent(staleOrder.id)}>Открыть последнюю заявку</a>
    </section>}
    <AndroidClientWorkspace orders={live} loading={!active.data && !active.error} error={active.error}
      retry={active.reload} me={me} insuranceInProgress={insuranceInProgress}
      disabledServices={{repair:restricted('repair'),tow:restricted('tow'),service:restricted('service'),consult:restricted('consult'),shop:restricted('shop')}} />
  </main>;
  return (
    <main className="client-home client-dashboard">
      <section className="desktop-hero" aria-label="Помощь грузовому транспорту">
        <div className="desktop-hero-copy">
          <span className="desktop-eyebrow">TRAKSOS · САНКТ-ПЕТЕРБУРГ И ЛЕНОБЛАСТЬ</span>
          <h1>Помощь грузовикам в пути <span>24/7</span></h1>
          <p>Выездной мастер, эвакуатор, грузовые СТО и консультации. Заявки, страхование и запчасти — в одном кабинете.</p>
          <div className="desktop-hero-buttons">
            <a className="desktop-primary-action" href="#/sos">SOS · Помощь в дороге ↗</a>
            <a className="desktop-outline-action" href="#/orders">Мои заявки</a>
          </div>
          <div className="launch-region" role="note">Зона запуска: Санкт-Петербург и Ленинградская область</div>
        </div>
        <img className="client-hero-scania" src={APPROVED_VISUALS.workspaceTruck} alt="Иллюстрация грузовика на дороге, не транспорт клиента" loading="eager" />
      </section>

      {insuranceInProgress.length>0&&(()=>{
        const urgent=insuranceInProgress.find(r =>
          insurancePresentation(r.insurance_stage,r.status).tone==='action') ?? insuranceInProgress[0];
        const state=insurancePresentation(urgent.insurance_stage,urgent.status);
        return <section className="client-insurance-mobile-quick" aria-label="Быстрый статус страховой заявки">
          <a className={'client-insurance-mobile-strip tone-'+state.tone}
            href={urgent.insurance_stage?`#/insurance/request/${urgent.id}`:'#/garage'}>
            <span className="client-insurance-mobile-icon" aria-hidden="true">◇</span>
            <span className="client-insurance-mobile-info">
              <span className="client-insurance-mobile-eyebrow">СТРАХОВАНИЕ · {urgent.brand} {urgent.model??''}</span>
              <strong>{state.label}</strong>
              <small>{state.next}</small>
            </span>
            <span className="client-insurance-mobile-arrow" aria-hidden="true">›</span>
          </a>
        </section>;
      })()}
      {fleetRules.error&&<section className="card stack" role="alert">
        <b>Не удалось проверить разрешения автопарка</b>
        <span className="note">Пока нет ответа сервера, действия с ограничениями недоступны. Это не означает блокировку владельцем.</span>
        <button type="button" className="btn ghost small"
          onClick={()=>{void fleetRules.reload();}}>Повторить проверку доступа</button>
      </section>}
      {services.error&&<section className="card stack" role="alert">
        <b>Не удалось проверить активные страховые обращения</b>
        <button type="button" className="btn ghost small"
          onClick={()=>{void services.reload();}}>Повторить загрузку обращений</button>
      </section>}
      <section className="desktop-quick-links" aria-label="Выберите помощь">
        <FleetShortcut href="#/sos" locked={false} className="desktop-quick-card"><span className="desktop-quick-icon">⚡</span><span><b>Выездной мастер</b><small>Электрика, диагностика, пневматика, шиномонтаж</small></span><ApprovedServiceIllustration kind="repair" /><span aria-hidden="true">↗</span></FleetShortcut>
        <FleetShortcut href="#/new/tow" locked={restricted("tow")} className="desktop-quick-card"><span className="desktop-quick-icon">↗</span><span><b>Эвакуатор</b><small>{restricted("tow") ? restrictionCopy : "Тягач, полуприцеп или сцепка"}</small></span><ApprovedServiceIllustration kind="tow" /><span aria-hidden="true">↗</span></FleetShortcut>
        <FleetShortcut href="#/services" locked={restricted("service")} className="desktop-quick-card"><span className="desktop-quick-icon">▤</span><span><b>СТО грузовых автомобилей</b><small>{restricted("service") ? restrictionCopy : "Выбор сервиса и запись на ремонт"}</small></span><ApprovedServiceIllustration kind="service" /><span aria-hidden="true">↗</span></FleetShortcut>
        <FleetShortcut href="#/new/consult" locked={restricted("consult")} className="desktop-quick-card"><span className="desktop-quick-icon">☎</span><span><b>Консультация по телефону</b><small>{restricted("consult") ? restrictionCopy : "Обсудить проблему со специалистом"}</small></span><ApprovedServiceIllustration kind="consult" /><span aria-hidden="true">↗</span></FleetShortcut>
      </section>

      <div className="desktop-home-columns">
        <section className="desktop-home-main">
          <div className="mobile-home-heading">
            <h1>{me?.name ? `${me.name}, что случилось?` : 'Что случилось?'}</h1>
            <div className="sub">Выберите проблему — подскажем, к кому обратиться. Работаем в Санкт-Петербурге и Ленинградской области.</div>
          </div>
          <div className="desktop-section-heading"><h2>Мои активные заявки</h2><a href="#/orders">Все заявки →</a></div>
          <div className="desktop-active-orders">
            {active.error ? <div className="desktop-empty-orders" role="alert">Не удалось загрузить заявки. 
                <button type="button" className="btn ghost small" onClick={()=>{void active.reload();}}>Повторить загрузку заявок</button>
                <a href="#/orders">Открыть раздел</a></div> : !active.data ? <div className="desktop-empty-orders">Загружаем заявки…</div> : live.length === 0 ? <div className="desktop-empty-orders tr-approved-empty-card">
               <ApprovedEmptyScene kind="orders" />
               <strong>Активных заявок пока нет</strong>
               <span>Выберите помощь — здесь появится ход реальной заявки, связь с исполнителем и статусы.</span>
               <a className="tr-approved-empty-action" href="#/sos">Создать заявку на помощь →</a>
               <small>Нет действующей заявки или маршрута. Страховые заявки отображаются отдельно.</small>
             </div> : null}
            {live.map((o: any) => (
              <a key={o.id} href={`#/order/${o.id}`} className="card hi" style={{ textDecoration: 'none', color: 'inherit' }}>
                <div className="between">
                  <b>Заявка №{o.number} · {SERVICES[o.service]?.name ?? o.service}</b>
                  <span className={`pill ${o.unilateral_status==='disputed'?'warn':STATUS[o.status]?.tone}`}>
                {o.unilateral_status==='pending_client'?'Работа сдана · нужен ваш ответ'
                  :o.unilateral_status==='disputed'?'На разбирательстве'
                  :STATUS[o.status]?.name}
              </span>
                </div>
                {o.service!=='consult' && <ApprovedOrderTruck order={o} />}
                <span className="note">{o.service === 'consult' ? 'по телефону' : o.address ?? o.estimate?.zoneName} · открыть →</span>
              </a>
            ))}
          </div>
          {insuranceInProgress.length>0&&<section className="client-insurance-home stack" aria-label="Мои активные страховые заявки">
            <div className="client-insurance-home-heading">
              <span><span className="insurance-step-title">TRAKSOS · СТРАХОВАНИЕ</span>
                <h2>Активные страховые заявки</h2>
              </span>
              <a href="#/garage">Все страховки →</a>
            </div>
            <div className="client-insurance-home-list">
              {insuranceInProgress.slice(0,3).map(r=>{
                const state=insurancePresentation(r.insurance_stage,r.status);
                return <a key={r.id} className={'client-insurance-home-card tone-'+state.tone}
                  href={r.insurance_stage?`#/insurance/request/${r.id}`:'#/garage'}>
                  <span className="client-insurance-home-vehicle">{r.brand} {r.model??''} · {r.plate||'номер не указан'}</span>
                  <strong>{state.label}</strong>
                  <span className="client-insurance-home-next">{state.next}</span>
                  <span className="client-insurance-home-open">Открыть заявку →</span>
                </a>;
              })}
            </div>
            {insuranceInProgress.length>3&&<span className="note">
              Ещё {insuranceInProgress.length-3} активных заявок — в разделе «Мой транспорт»
            </span>}
          </section>}
          <div className="desktop-section-heading"><h2>Сервисы TrakSOS</h2></div>
          <section className="client-dashboard-hubs" aria-label="Разделы кабинета">
            <FleetShortcut href="#/garage" locked={restricted("insurance") && restricted("inspection")} className="client-dashboard-hub"><span className="client-dashboard-hub-icon">◇</span><b>Страхование и техосмотр</b><small>{restricted("insurance") && restricted("inspection") ? restrictionCopy : "Документы и оформление для вашей техники"}</small><em>К автомобилям →</em></FleetShortcut>
            <FleetShortcut href="#/shop" locked={restricted("shop")} className="client-dashboard-hub"><span className="client-dashboard-hub-icon">▧</span><b>Грузовые запчасти</b><small>{restricted("shop") ? restrictionCopy : "Поиск, аналоги и история покупок. Магазин пока закрыт"}</small><em>Открыть раздел →</em></FleetShortcut>
            <a href="#/garage"><span className="client-dashboard-hub-icon">▤</span><b>Мой транспорт</b><small>Грузовики, прицепы и история обслуживания</small><em>Мой гараж →</em></a>
            <a href="#/support"><span className="client-dashboard-hub-icon">☏</span><b>Поддержка</b><small>Обращения и помощь по вашим заявкам</small><em>Написать →</em></a>
          </section>
        </section>
        <aside className="desktop-home-aside">
          <div className="desktop-aside-card">
            <div className="desktop-aside-symbol">24/7</div>
            <h2>Поддержка в дороге</h2>
            <p>Экстренный вызов мастера или эвакуатора, консультация и поиск сервиса.</p>
            <a href="#/sos" className="desktop-aside-cta">Перейти к SOS →</a>
          </div>
          <div className="desktop-aside-card"><h2>Ваш кабинет</h2><p>Профиль и уведомления доступны в личном кабинете.</p><a href="#/profile" className="desktop-aside-cta">Открыть профиль →</a></div>
        </aside>
      </div>

    </main>
  );
}

/** Direction-first SOS workflow is the single active customer help entry point. */
type Direction = 'master' | 'tow' | 'service';
let sosDirectionVisit=0;
type SosDirectionReturn={marker:number;epoch:number;direction:Direction};
let sosDirectionReturn:SosDirectionReturn|null=null;
function restoreSosDirection(saved:SosDirectionReturn|null,marker:unknown,epoch:number):Direction|null {
  return saved&&saved.marker===marker&&saved.epoch===epoch&&['master','tow','service'].includes(saved.direction)?saved.direction:null;
}
export function Sos() {
  const {me}=useMe();
  return <SosForAccount key={me?.id??'guest'} userId={me?.id}/>;
}
function SosForAccount({userId}:{userId?:string}) {
  const [direction, setDirection] = useState<Direction|null>(()=>restoreSosDirection(sosDirectionReturn,history.state?.sosDirectionReturn,getSessionEpoch()));
  // Only keep the selected direction in document memory for this history entry.
  function rememberDirection(e:MouseEvent<HTMLAnchorElement>){
    if(!direction||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.defaultPrevented)return;
    const marker=++sosDirectionVisit;
    try{
      history.replaceState({...history.state,sosDirectionReturn:marker},'');
      sosDirectionReturn={marker,epoch:getSessionEpoch(),direction};
    }catch{/* Navigation still works without history state. */}
  }
  const selectedHeading=useRef<HTMLHeadingElement>(null);
  const directionButtons=useRef<Partial<Record<Direction,HTMLButtonElement|null>>>({});
  const returnTo=useRef<Direction|null>(null);
  useEffect(()=>{
    if(direction){selectedHeading.current?.focus();return;}
    if(returnTo.current){
      directionButtons.current[returnTo.current]?.focus();
      returnTo.current=null;
    }
  },[direction]);
  const options = [
    { id: 'master', name: 'Выездной мастер', icon: '⚡', scene: 'repair', detail: 'Электрик, диагност, пневматика, отопители, шиномонтаж' },
    { id: 'tow', name: 'Эвакуатор', icon: null, scene: 'tow', detail: 'Тягач, прицеп или сцепка — перевозка и подача' },
    { id: 'service', name: 'Грузовая СТО', icon: '▤', scene: 'service', detail: 'Найти сервис, записаться, согласовать ремонт' },
  ] as const;
  const specialties = [
    { href: '#/new/electric?sos=light', icon: '⚡', name: 'Электрик', note: 'Проводка, запуск, освещение' },
    { href: '#/new/diag?sos=error', icon: '▣', name: 'Диагност', note: 'Ошибки ЭБУ, аварийный режим' },
    { href: '#/new/air?sos=air', icon: '◉', name: 'Пневматика и тормоза', note: 'ABS/EBS, воздух, тормоза' },
    { href: '#/new/autonomy?sos=heater', icon: '≋', name: 'Автономные отопители', note: 'Отопитель, печка' },
    { href: '#/new/tyre?sos=wheel', icon: '◎', name: 'Шиномонтаж', note: 'Колесо и проколы' },
  ];
  const chosen = options.find((item) => item.id === direction);
  return (
    <main className="client-sos-directions">
      <Back to="" />
      <div className="client-sos-intro">
        <span className="label">TRAKSOS · СРОЧНАЯ ПОМОЩЬ</span>
        <h1>Помощь в дороге</h1>
        <p>Выберите направление. Затем укажете машину, местоположение и детали заявки.</p>
      </div>
      {!direction ? (
        <section className="client-sos-choices" aria-label="Направление помощи">
          {options.map((item) => (
            <button key={item.id} type="button" className="client-sos-choice"
              ref={node=>{directionButtons.current[item.id]=node;}}
              onClick={() => setDirection(item.id)}>
              <span className="client-sos-choice-icon" aria-hidden="true">{item.icon ?? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 17v-4h11V8h5l4 5v4h-3m-4 0H8m5-4h9M4 13V7l7-3v5" />
                  <circle cx="6" cy="17" r="2" /><circle cx="17" cy="17" r="2" />
                </svg>
              )}</span>
              <span><b>{item.name}</b><small>{item.detail}</small></span>
              <span aria-hidden="true">›</span>
              <ApprovedServiceIllustration kind={item.scene} />
            </button>
          ))}
        </section>
      ) : (
        <section className="client-sos-selected">
          <div className="client-sos-selected-header">
            <div><span className="label">ВЫБРАНО НАПРАВЛЕНИЕ</span><h2 ref={selectedHeading} tabIndex={-1}>{chosen?.name}</h2></div>
            <button type="button" className="chip" aria-label="Изменить направление помощи"
              onClick={() => {
                if(sosDirectionReturn?.marker===history.state?.sosDirectionReturn)sosDirectionReturn=null;
                returnTo.current=direction; setDirection(null);
              }}>Изменить</button>
          </div>
          {direction === 'master' ? <>
            <p className="note">Выберите специализацию. Описание поломки можно будет уточнить своими словами.</p>
            <div className="client-sos-specialties">
              {specialties.map((item) => (
                <a key={item.href} href={item.href} className="client-sos-specialty" onClick={rememberDirection}>
                  <span className="client-sos-specialty-icon" aria-hidden="true">{item.icon}</span>
                  <span><b>{item.name}</b><small>{item.note}</small></span>
                  <span aria-hidden="true">↗</span>
                </a>
              ))}
            </div>
          </> : direction === 'tow' ? <>
            <p className="note">Для эвакуации укажете тип машины или сцепки, откуда и куда её везти.</p>
            <a className="btn" href="#/new/tow?urgent=1" onClick={rememberDirection}>Оформить вызов эвакуатора →</a>
          </> : <>
            <p className="note">В каталоге грузовых СТО выберите подходящий сервис и отправьте запрос на запись.</p>
            <a className="btn" href="#/services" onClick={rememberDirection}>Выбрать СТО →</a>
          </>}
        </section>
      )}
      <div className="client-sos-secondary"><span>Не знаете, кто нужен?</span><a href="#/new/consult">Консультация по телефону ›</a></div>
      {userId && <SosPlanningEntry />}
      <MyPlace userId={userId} />
    </main>
  );
}

function SosPlanningEntry() {
  const {me}=useMe();
  const enabled=(me as (typeof me & {plannedVisitPilotEnabled?:boolean}))?.plannedVisitPilotEnabled===true;
  return <div className="client-sos-secondary">
    <span>Нужен выезд не сейчас?</span>
    {enabled ? <a href="#/orders/calendar">Открыть предварительное планирование ›</a>
      : <span>Запись мастера на время пока недоступна.</span>}
  </div>;
}

/** Device GPS is informational; only a confirmed truck address transfers to an order. */
function MyPlace({userId}:{userId?:string}) {
  const [accuracy, setAccuracy] = useState<number|null>(null);
  const [state, setState] = useState<'idle' | 'wait' | 'ok' | 'fail'>('idle');
  const [edit, setEdit] = useState(false);
  const [saved, setSaved] = useState(() => readOrderPrefill(userId).address ?? '');
  const [addr, setAddr] = useState(saved);
  const [saveError, setSaveError] = useState(false);
  const locate = () => {
    setAccuracy(null);
    if (!navigator.geolocation) { setState('fail'); return; }
    setState('wait');
    navigator.geolocation.getCurrentPosition(p => {
      const {latitude, longitude, accuracy: acc} = p.coords;
      if (!Number.isFinite(latitude) || Math.abs(latitude)>90 ||
          !Number.isFinite(longitude) || Math.abs(longitude)>180 ||
          !Number.isFinite(acc) || acc<0) { setState('fail'); return; }
      setAccuracy(acc); setState('ok');
    }, () => setState('fail'), { timeout: 8000, maximumAge: 0 });
  };
  const save = () => {
    const value=addr.trim();
    if (!saveOrderPrefill(userId, {...readOrderPrefill(userId), address:value})) {
      setSaveError(true); return;
    }
    setSaved(value); setEdit(false); setSaveError(false);
  };
  return (
    <div className="card">
      <div className="between">
        <span className="stack" style={{ gap: 0 }}>
          <span>Место машины: <b style={{ color: 'var(--accent)' }}>{saved || 'не указано'}</b></span>
          <small className="note">Укажите адрес машины, даже если вы находитесь в другом месте.</small>
        </span>
        <button type="button" className="btn ghost small" onClick={() => {setAddr(saved);setSaveError(false);setEdit(!edit);}}>Изменить</button>
      </div>
      {edit && (
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="field" aria-label="Адрес машины" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Адрес, стоянка или км трассы" />
          <button type="button" className="btn small" onClick={save}>OK</button>
        </div>
      )}
      {saveError && <small role="alert" className="note">Не удалось сохранить адрес. Укажите его в самой заявке.</small>}
      <button type="button" className="btn ghost small" disabled={state==='wait'} onClick={locate}>Определить GPS устройства</button>
      <small className="note" role="status">{state==='ok' ? 'GPS устройства определён · точность ~'+Math.round(accuracy!)+' м. Это не адрес машины и не тарифная зона.'
        : state==='wait' ? 'Определяю GPS устройства…' : state==='fail' ? 'GPS недоступен. Укажите адрес машины вручную.'
        : 'GPS устройства проверяется только по нажатию. Регион и точку машины укажите в заявке.'}</small>
    </div>
  );
}

// Консультация по телефону — отдельная услуга: фиксированная цена, без выезда ----

export function Consult() {
  const {me}=useMe();
  return <ConsultForAccount key={(me?.id??'guest')+':'+location.hash}/>;
}
function ConsultForAccount() {
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const sym = SYMPTOMS.find((p) => p.id === params.get('p'));
  const { busy, run } = useAction();
  const { me } = useMe();
  const refreshAfterConflict=useRef(false);
  const pricingRead=usePrivateRead<any>(async()=>{
    const data=await get<any>(refreshAfterConflict.current?'/api/pricing?refresh=consult':'/api/pricing');
    if(!Number.isSafeInteger(data?.consult?.price)||data.consult.price<=0)
      throw new Error('Не удалось подтвердить стоимость консультации.');
    return data;
  },'consult-price:'+(me?.id??'guest'));
  const pricing=pricingRead.data;
  const vehicles=usePrivateRead<any[]>(()=>get('/api/vehicles'),'consult-vehicles:'+(me?.id??'guest'));
  const [vehicleId, setVehicleId] = useState('');
  const [car, setCar] = useState<VehicleValue>({ brand: '', model: '', year: '' });
  const fromTrakbot = params.get('from') === 'trakbot';
  const [description, setDescription] = useState(() => fromTrakbot ? readTrakbotConsultation(me?.id) : sym ? sym.name + '. ' : '');
  const [agree, setAgree] = useState(false);
  const [priceChanged, setPriceChanged] = useState(false);
  useEffect(() => { if (fromTrakbot) clearTrakbotConsultation(); }, [fromTrakbot]);
  useEffect(() => { if (!fromTrakbot && vehicles.data?.length && !vehicleId) setVehicleId(vehicles.data[0].id); }, [vehicles.data]); // eslint-disable-line
  const [tried, setTried] = useState(false);
  const consultMethod = pricing?.payments?.online===true ? 'online' : pricing?.payments?.invoice===true ? 'invoice' : null;
  const needC = { car: !!vehicleId || car.brand.trim().length >= 2, what:description.trim().length<=MAX_WHAT };
  const missingC = [
    !needC.car && { id: 'f-car', name: 'марка машины' },
    !needC.what && {id:'f-what',name:'сократите описание задачи'},
    !agree && { id: 'f-agree', name: 'согласие' },
    !consultMethod && { id: 'f-pay', name: 'безналичный способ оплаты' },
  ].filter(Boolean) as { id: string; name: string }[];
  const priceNotice = priceChanged && <div className="banner warn" role="status">Стоимость консультации изменилась. Заявка не создана. Проверьте новую цену и подтвердите её заново.</div>;
  if (!pricing) return <main className="stack">{priceNotice}<Loading error={pricingRead.error}/>
    {pricingRead.error&&<button type="button" className="btn ghost small"
      onClick={()=>{void pricingRead.reload();}}>Повторить проверку тарифа</button>}
  </main>;
  const c = pricing.consult;

  async function submit() {
    if(!consultMethod||missingC.length)return;
    const r = await run(async () => {
      try {
        return await postOrder({
          service: 'consult', expectedConsultPrice: c.price, problem: sym?.id, description: description.trim() || undefined,
          vehicleId: vehicleId || undefined, ...carBody(vehicleId, car), paymentMethod: consultMethod,
        });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409 || error.code !== 'consult_price_changed') throw error;
        setAgree(false);
        setTried(false);
        setPriceChanged(true);
        refreshAfterConflict.current=true;
        await pricingRead.reload();
        return null;
      }
    }, null);
    if (r) go(`order/${r.order.id}`);
  }

  return (
    <main>
      <Back to="" />
      <div><h1>Консультация по телефону</h1><div className="sub">Мастер ответит голосом и в чате, откуда бы вы ни звонили. Выезда нет — только разговор.</div></div>
      <SelfOrderWarning me={me} />
      <DriverRules />
      {priceNotice}
      <div className="card flat">
        <div className="sum total"><span>Стоимость консультации</span><span>{rub(c.price)}</span></div>
        {consultMethod&&<div className="sum"><span>Способ оплаты</span><b>{consultMethod==='invoice'?'Счёт на компанию':'СБП / карта'}</b></div>}
        {Number.isSafeInteger(c.backDiscount)&&c.backDiscount>0&&Number.isSafeInteger(c.backHours)&&c.backHours>0&&
          <span className="note">На выезд к той же машине в течение {c.backHours} ч возможна разовая скидка до {rub(c.backDiscount)}. Условия проверим при оформлении выезда.</span>}
      </div>

      {fromTrakbot && <div className="banner"><span>Проверьте перенесённый вопрос и выберите именно ту машину, о которой спрашивали. Ничего не отправлено автоматически.</span></div>}
      <Step n={1} id="f-car" title="Машина" req done={needC.car} missing={tried && !needC.car}>
        {vehicles.data?.length ? (
          <select className="field" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            {vehicles.data.map((v: any) => <option key={v.id} value={v.id}>{v.brand} {v.model ?? ''} {v.year ?? ''} {v.plate ?? ''}</option>)}
            <option value="">Другая машина</option>
          </select>
        ) : null}
        {!vehicleId && <VehicleFields value={car} onChange={setCar} />}
        <span className="note">Нужна только марка: ответит мастер, который хорошо её знает. Откуда вы звоните — не важно, консультация работает по всей России.</span>
      </Step>

      <Step n={2} id="f-what" title="Что случилось · по желанию" missing={tried&&!needC.what}>
        <textarea className="field" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Можно не писать — расскажете мастеру по телефону. Код ошибки, если есть." />
        <span className="note">{needC.what ? `До ${MAX_WHAT} символов; описание необязательно.` : `Сократите описание до ${MAX_WHAT} символов (сейчас ${description.trim().length})`}</span>
      </Step>

      <div className="card">
        <b>Как это работает</b>
        <ol className="howto">
          <li>Мастер берёт заявку и связывается с вами через TrakSOS: звонок и чат, вся переписка сохраняется.</li>
          <li>В конце мастер оставляет подсказку: что подозревает и насколько уверен.</li>
          <li>Если мастер помог, нажмите «Вопрос решён». Для той же машины можно отдельно заказать выезд и передать подсказку специалисту.</li>
          <li>Консультация даёт предварительное мнение. Если помощи не было, обратитесь в поддержку для проверки заявки.</li>
          <li>Без вашего подтверждения консультация автоматически не закрывается.</li>
        </ol>
      </div>

      <label className={`agree card ${tried && !agree ? 'missing' : ''}`} id="f-agree">
        <input type="checkbox" checked={agree} onChange={(e) => { setAgree(e.target.checked); if (e.target.checked) setPriceChanged(false); }} />
        <span>Согласен со стоимостью {rub(c.price)} и <a href="#/offer/client">офертой TrakSOS</a></span>
      </label>
      {!consultMethod && <div id="f-pay" className="banner warn">Консультация будет доступна после подключения безналичной оплаты. Наличные не принимаются.</div>}
      <CallBar busy={busy||!consultMethod} missing={missingC} price={rub(c.price)} label={`Заказать консультацию · ${rub(c.price)}`}
        onGo={() => { setTried(true); if (missingC.length) jump(missingC[0].id); else submit(); }} />
    </main>
  );
}

const MIN_WHAT = 10;
const MAX_WHAT = 1000;

/** Шаг анкеты: номер, «обязательно» / «по желанию», галочка, когда заполнен; подсвечивается, если пропущен */
function Step({ n, id, title, req, done, missing, children }: { n: number; id: string; title: string; req?: boolean; done?: boolean; missing?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} className={`step-card ${missing ? 'missing' : ''}`}>
      <div className="step-head">
        <span className={`step-n ${done ? 'done' : ''}`}>{done ? '✓' : n}</span>
        <b>{title}</b>
        <span className={`pill ${req ? (done ? 'good' : 'warn') : ''}`}>{req ? (done ? 'готово' : 'обязательно') : 'можно не менять'}</span>
      </div>
      {children}
    </section>
  );
}

/** Нижняя панель вызова: всегда видна, говорит, чего не хватает; нажали раньше времени — ведёт к пропущенному */
function CallBar({ busy, missing, price, label, onGo }: { busy: boolean; missing: { id: string; name: string }[]; price: string; label: string; onGo: () => void }) {
  return (
    <div className="callbar">
      <div className="callbar-in">
        <span className="note">{missing.length ? <>Осталось: <b style={{ color: 'var(--warn)' }}>{missing.map((m) => m.name).join(', ')}</b></> : <>Всё заполнено · {price}</>}</span>
        <button className={`btn ${missing.length ? 'pending' : ''}`} disabled={busy} onClick={onGo}>{missing.length ? `${label} · заполнить ${missing.length}` : label}</button>
      </div>
    </div>
  );
}

function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

/** Машина не из гаража: марка, модель и год — в заявку */
function carBody(vehicleId: string, car: VehicleValue) {
  if (vehicleId) return {};
  return { brand: car.brand.trim() || undefined, model: car.model.trim() || undefined, year: car.year ? Number(car.year) : undefined };
}

/** Исполнитель заказывает сам себе — свою заявку он взять не сможет */
function SelfOrderWarning({ me }: { me: any }) {
  if (!me?.roles?.some((r: string) => r === 'master' || r === 'tow')) return null;
  return (
    <div className="banner warn"><span>Вы заказываете со своего номера исполнителя. Свою заявку вы взять не сможете — её увидят другие мастера. Для проверки звонка заказывайте с другого номера.</span></div>
  );
}

// Новая заявка --------------------------------------------------------------

const SWITCHABLE_SPECIALTIES = ['electric', 'air', 'autonomy', 'tyre', 'diag', 'hydraulics'] as const;

export function standaloneMasterFormFamily(service:string, hash:string):string|null {
  const query=hash.split('?').slice(1).join('?');
  const keys=Array.from(new URLSearchParams(query).keys());
  return SWITCHABLE_SPECIALTIES.some(key=>key===service) &&
    keys.every(key=>key==='sos'||key==='p') ? 'field-master?'+query : null;
}

export function NewOrder({service}:{service:string}) {
  const {me}=useMe();
  // Only sibling services in the same standalone master request share form
  // state. Linked/parallel orders, changed symptom context, and sessions never do.
  const family=standaloneMasterFormFamily(service,location.hash);
  const formScope=JSON.stringify([me?.id??'guest',getSessionEpoch(),family??location.hash]);
  return <NewOrderForAccount key={formScope} service={service}
    formScope={formScope} canSwitchSpecialty={family!==null}/>;
}
function NewOrderForAccount({service,formScope,canSwitchSpecialty}:{
  service:string;formScope:string;canSwitchSpecialty:boolean;
}) {
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const sos = SYMPTOMS.find((p) => p.id === params.get('sos'));
  // An urgent tow is not automatically an accident. Old explicit symptom
  // links still open their original preset; only the SOS entry is neutral.
  const isSos = !!sos || (service==='tow' && params.get('urgent')==='1');
  const sym = sos ?? SYMPTOMS.find((p) => p.id === params.get('p'));
  const fromConsult = params.get('from');
  const parallelWith = service === 'tow' ? params.get('parallel') : null;
  const continueFrom = service === 'tow' ? params.get('continue') : null;
  const recommendationId = params.get('recommendation');
  const preferredPerformerId = params.get('preferred') ?? '';
  const { me } = useMe();
  const { busy, run } = useAction();
  const scope=formScope;
  const pricing=usePrivateRead<any>(()=>get('/api/pricing').then(checkedOrderPricing),'order-price:'+scope);
  const vehicles=usePrivateRead<any[]>(()=>get('/api/vehicles'),'order-vehicles:'+scope);
  const trailers=usePrivateRead<{items:{id:string,brand:string,model:string,plate:string,archived_at:string|null,truck_id:string|null}[]}>(()=>get('/api/me/mini-trailers'),'order-trailers:'+scope);
  const pastPerformers=usePrivateRead<CollaborationRow[]>(()=>preferredPerformerId
    ?get('/api/my-performers').then(decodeCollaborators):Promise.resolve([]),
    'order-performers:'+scope+':'+preferredPerformerId);
  const selectedPerformer=confirmedCollaborator(pastPerformers.data,preferredPerformerId);
  const consult=usePrivateRead<any>(async()=>{
    if(!fromConsult)return null;
    const source=await get<any>('/api/orders/'+encodeURIComponent(fromConsult));
    if(source?.id!==fromConsult||source.you!=='client'||source.service!=='consult'||
      !['accepted','awaiting_confirmation','completed'].includes(source.status)||
      parallelWith||continueFrom||
      (source.vehicleId!=null&&(typeof source.vehicleId!=='string'||!source.vehicleId.trim()))||
      (!source.vehicleId&&(typeof source.brand!=='string'||source.brand.trim().length<2))||
      (source.garageTrailerId!=null&&(typeof source.garageTrailerId!=='string'||!source.garageTrailerId.trim())))
      throw new Error('Не удалось проверить исходную консультацию');
    return source;
  },
    'order-consult:'+scope+':'+(fromConsult??''));
  const parallelSource=usePrivateRead<any>(()=>(parallelWith||continueFrom)
    ?get(`/api/orders/${parallelWith||continueFrom}`):Promise.resolve(null),
    'order-parallel:'+scope+':'+(parallelWith||continueFrom||''));
  const [parallelAgree,setParallelAgree] = useState(false);
  const [agree, setAgree] = useState(false);

  // A region is not a tariff zone. Neither GPS nor IP must silently assign
  // the Petersburg call-out price to another part of the country.
  const [regionId, setRegionId] = useState<'' | 'spb' | 'lo' | 'other'>('');
  const [zoneId, setZoneId] = useState('');
  const [coverageError, setCoverageError] = useState('');
  const [tier, setTier] = useState<'eco' | 'comfort' | 'pro'>(service === 'diag' ? 'pro' : 'eco');
  const [night, setNight] = useState<boolean | null>(null);
  const [group, setGroup] = useState(false);
  const [verifiedOnly,setVerifiedOnly]=useState(false);
  // Linked orders always use the source snapshot, even after a late garage
  // response or a local draft restore. Never copy a different truck into it.
  const [selectedVehicleId, setVehicleId] = useState<string>('');
  const [selectedTrailerId,setGarageTrailerId]=useState('');
  const [enteredCar, setCar] = useState<VehicleValue>({ brand: '', model: '', year: '' });
  const vehicleId=fromConsult ? consult.data?.vehicleId??'' : selectedVehicleId;
  const garageTrailerId=fromConsult ? consult.data?.garageTrailerId??'' : selectedTrailerId;
  const car:VehicleValue=fromConsult ? {
    brand:consult.data?.brand??consult.data?.vehicle?.brand??'',
    model:consult.data?.model??consult.data?.vehicle?.model??'',
    year:String(consult.data?.year??consult.data?.vehicle?.year??''),
  } : enteredCar;
  const consultBlocked=!!fromConsult&&!consult.data;
  const discount=consult.data?.consultDiscountAvailable;
  const availableTrailers=(trailers.data?.items??[]).filter(t=>!t.archived_at&&(!me?.owner_id||!vehicleId||t.truck_id===vehicleId));
  const [description, setDescription] = useState(sym ? sym.name : '');
  const [prefill] = useState(() => readOrderPrefill(me?.id));
  useEffect(() => { clearOrderPrefill(); }, []);
  const [address, setAddress] = useState(prefill.address ?? '');
  const [roadside, setRoadside] = useState(false);
  const [roadName, setRoadName] = useState('');
  const [roadKm, setRoadKm] = useState('');
  const [roadDirection, setRoadDirection] = useState('');
  const [roadSide, setRoadSide] = useState<'right'|'left'|'unknown'>('unknown');
  const [geo, setGeo] = useState<OrderGps | null>(null);
  const [pendingGeo,setPendingGeo]=useState<OrderGps|null>(null);
  const [geoState, setGeoState] = useState<'idle' | 'wait' | 'ok' | 'fail' | 'confirm'>('idle');
  const [geoNotice,setGeoNotice]=useState('');
  const addressRef=useRef<HTMLInputElement>(null);
  const geoGeneration=useRef(0);
  useEffect(()=>()=>{geoGeneration.current+=1;},[]);
  const clearGeo=(message='')=>{
    geoGeneration.current+=1;setGeo(null);setPendingGeo(null);setGeoState('idle');setGeoNotice(message);
  };
  const changeAddress=(value:string)=>{
    if(!sameOrderAddress(address,value)&&(geo||pendingGeo||geoState==='wait')){
      clearGeo('Адрес изменился. Предыдущая GPS-точка сброшена; при необходимости определите её заново.');
    }
    setAddress(value);
  };
  const [method, setMethod] = useState<'cash' | 'online' | 'invoice'>('online');
  const [estimateResult, setEst] = useState<{ key: string; price: any } | null>(null);
  const [estimateAttempt,setEstimateAttempt]=useState(0);
  const [destination, setDestination] = useState(prefill.destination ?? '');
  const [cargo, setCargo] = useState<'tractor' | 'semitrailer' | 'coupling' | 'truck12' | 'bus' | 'special'>('tractor');
  const [loaded, setLoaded] = useState<'empty' | 'loaded' | 'adr'>('empty');
  const [driverOnSite, setDriverOnSite] = useState(true);
  const isTow = service === 'tow';
  const isConsult = service === 'consult';
  // Never treat a quote for previous form inputs as current, even before effect cleanup.
  const estimateKey = JSON.stringify([scope, service, tier, regionId, zoneId, night, group, address, geo?.lat, geo?.lng]);
  const est = estimateResult?.key === estimateKey ? estimateResult.price : null;

  useEffect(() => {
    if (pricing.data && night === null) setNight(pricing.data.nightNow);
  }, [pricing.data]); // eslint-disable-line
  useEffect(() => {
    if (!fromConsult && vehicles.data?.length && !vehicleId) setVehicleId(vehicles.data[0].id);
  }, [vehicles.data]); // eslint-disable-line
  // A second tow must use the very same incident and car.
  useEffect(()=>{
    const source=parallelSource.data;
    if(!source)return;
    changeAddress(source.address??'');
    setRegionId(source.locationRegion??'');
    setZoneId(source.zoneId??'');
    setGarageTrailerId(source.garageTrailerId??'');
    if(source.vehicleId)setVehicleId(source.vehicleId);
    else {setVehicleId('');setCar({brand:source.brand??'',model:source.model??'',
      year:source.year?String(source.year):''});}
    setDescription(parallelWith ? 'Эвакуация параллельно работам по заявке №'+source.number
      : 'Эвакуация после завершения заявки №'+source.number);
  },[parallelSource.data,parallelWith]);
  // A retry may finish after the customer has already typed a description.
  useEffect(() => {
    const description=consult.data?.description;
    if (typeof description==='string') setDescription(previous=>previous||description);
  }, [consult.data]);
  useEffect(() => {
    // Cancel stale previews when the declared region, address or GPS changes.
    // A delayed response must never restore an older SPb estimate.
    let active = true;
    setEst(null);
    setAgree(false);
    setCoverageError('');
    if (night === null || (!isConsult && (!regionId || regionId === 'other' || !zoneId))) return;
    const timer = window.setTimeout(() => {
      post('/api/pricing/estimate', {
        service, tier, regionId: regionId || undefined, zoneId: zoneId || 'phone',
        night, group, address: address || undefined, lat: geo?.lat, lng: geo?.lng,
      }).then(price => { if (active) setEst({ key: estimateKey, price }); })
        .catch(error => {
          if (active) { setEst(null); setCoverageError(error?.message || 'Не удалось проверить регион и тарифную зону'); }
        });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [estimateKey,estimateAttempt]);

  function locate() {
    // Drop the former point before requesting a fresh one. Late callbacks may
    // not reintroduce a point after an address change, cancellation or unmount.
    clearGeo();
    const generation=geoGeneration.current;
    const fail=()=>{
      if(generation!==geoGeneration.current)return;
      setGeoState('fail');
      setGeoNotice('Не удалось определить место. Старая точка не используется; укажите адрес или повторите GPS.');
    };
    if (!navigator.geolocation) {fail();return;}
    setGeoState('wait');
    navigator.geolocation.getCurrentPosition(
      p=>{
        if(generation!==geoGeneration.current)return;
        const point=readOrderGps(p.coords);
        if(!point){fail();return;}
        if(requiresPointConfirmation(point)){setPendingGeo(point);setGeoState('confirm');}
        else {setGeo(point);setGeoState('ok');}
      },
      fail,
      { enableHighAccuracy: true, timeout: 15_000, maximumAge:0 },
    );
  }
  // Location sharing is optional and user-initiated: an automatically
  // acquired point may be the *person's* position, not a remote truck's.

  const zones = (pricing.data?.zones ?? []).filter((z: any) =>
    regionId === 'spb' ? z.id === 'spb'
      : regionId === 'lo' ? z.id !== 'spb'
        : false);
  const zone = zones.find((z: any) => z.id === zoneId);
  const groupAllowed = service !== 'tow' && !!zone && zone.km > 30;
  const methods = fromConsult ? {online:pricing.data?.payments?.online===true,invoice:pricing.data?.payments?.invoice===true,cash:false} : pricing.data?.payments;
  useEffect(() => {
    // Old drafts may contain 'cash': only server-approved methods can be chosen.
    if (!methods || methods[method]) return;
    setMethod(methods.online ? 'online' : methods.invoice ? 'invoice' : methods.cash ? 'cash' : 'online');
  }, [methods?.online, methods?.invoice, methods?.cash, method]);

  async function submit() {
    if(consultBlocked)return;
    if(description.trim().length<MIN_WHAT||description.length>MAX_WHAT)return;
    if(preferredPerformerId&&!selectedPerformer)return;
    if (!pricing.data || !methods?.[method] || plannedTime || geoState==='wait'||geoState==='confirm'||(roadside&&!validRoadKm(roadKm))) return;
    const r = await run(() => postOrder( {
      service, isSos, problem: sos?.id, description: description || undefined, address: address || undefined,
      lat: geo?.lat, lng: geo?.lng, regionId: regionId || undefined, zoneId: zoneId || 'phone',
      tier: service === 'tow' ? undefined : tier, vehicleId: vehicleId || undefined, garageTrailerId:garageTrailerId||undefined,
      ...carBody(vehicleId, car), groupTrip: groupAllowed && group, night: night ?? undefined, paymentMethod: method,
      ...(isTow ? { destination: destination || undefined, cargo, loaded, driverOnSite } : {}),
      fromConsult: fromConsult || undefined,
      continueFrom: continueFrom || undefined,
      recommendationId: recommendationId || undefined,
      preferredPerformerId: preferredPerformerId || undefined,
      verifiedOnly,
      parallelWith: parallelWith || undefined,
      parallelConsent: parallelWith ? parallelAgree : undefined,
      parallelCallOut: parallelWith ? est?.callOut : undefined,
      site: (!isTow && Object.keys(site).length) || roadside ? {
        ...(!isTow ? site : {}),
        ...(!isTow ? { meet: site.meet || undefined, time: site.time || undefined } : {}),
        ...(roadside ? { road: {
          highway: roadName.trim() || undefined,
          km: roadKm.trim() && Number.isFinite(Number(roadKm.replace(',', '.'))) ? Number(roadKm.replace(',', '.')) : undefined,
          direction: roadDirection.trim() || undefined, side: roadSide,
        } } : {}),
      } : undefined,
    }));
    if (!r) return;
    clearNewOrderDraft();
    if (r.confirmationUrl) location.href = r.confirmationUrl;
    else go(`order/${r.order.id}`);
  }

  const [site, setSite] = useState<{ place?: string; pass?: string; meet?: string; state?: string; when?: string; time?: string }>({});
  const plannedTime = !isConsult && !isTow && (site.when === 'today' || site.when === 'tomorrow' || !!site.time?.trim());
  const [deviceDraft,setSavedDraft]=useState<SavedNewOrderDraft|null>(null);
  const savedDraft=deviceDraft?.data.service === service ? deviceDraft : null;
  const previousSpecialty=useRef(service);
  const [specialtyChanged,setSpecialtyChanged]=useState(false);
  useLayoutEffect(()=>{
    if(previousSpecialty.current===service)return;
    previousSpecialty.current=service;
    // A prior quote, class and consent cannot carry over to another service.
    // The symptom, truck, verified-only preference and location still describe
    // the same incident; do not make the user enter or confirm them again.
    setTier(service==='diag'?'pro':'eco');
    setAgree(false);
    setEst(null);
    setTried(false);
    setSpecialtyChanged(true);
  },[service]);
  useEffect(()=>{
    let active=true;
    if(me?.id)void readNewOrderDraft(me.id,service).then(d=>{if(active)setSavedDraft(d)});
    return ()=>{active=false};
  },[me?.id,service]);

  async function saveDraftOnDevice(){
    if(!me?.id)return;
    const saved=await run(()=>saveNewOrderDraft(me.id,{
      service,regionId,zoneId,tier,night,group,vehicleId,garageTrailerId,car,description,address,
      destination,cargo,loaded,driverOnSite,method,site,
      roadside,roadName,roadKm,roadDirection,roadSide,
    }),'Черновик зашифрован и сохранён только на устройстве');
    if(saved)setSavedDraft(saved);
  }
  function restoreDraftFromDevice(){
    const d=savedDraft?.data;
    if(!d)return;
    setRegionId(d.regionId);setZoneId(d.zoneId);setTier(d.tier);
    setNight(d.night);setGroup(d.group);setVehicleId(d.vehicleId);setGarageTrailerId(d.garageTrailerId??'');
    setCar(d.car);setDescription(d.description);setAddress(d.address);
    setDestination(d.destination);setCargo(d.cargo);setLoaded(d.loaded);
    setDriverOnSite(d.driverOnSite);setMethod(d.method);setSite(d.site??{});
    setRoadside(d.roadside);setRoadName(d.roadName);setRoadKm(d.roadKm);
    setRoadDirection(d.roadDirection);setRoadSide(d.roadSide);
    clearGeo(); // Never treat old GPS as a current fix.
    setAgree(false);setEst(null);setTried(false);
  }

  const [tried, setTried] = useState(false);
  const need = {
    car: !!vehicleId || car.brand.trim().length >= 2,
    what: description.trim().length >= MIN_WHAT && description.length <= MAX_WHAT,
    where: geoState === 'ok' || address.trim().length >= 3,
    tow: !isTow || destination.trim().length >= 3,
  };
  const missing = [
    consultBlocked && { id:'f-car',name:'проверенная исходная консультация' },
    plannedTime && { id: 'f-site', name: sos ? 'подтвердите переход на срочный вызов' : 'выберите «Сейчас»: запись на время пока недоступна' },
    !isConsult && !regionId && { id: 'f-where', name: 'регион' },
    !isConsult && regionId !== 'other' && !zoneId && { id: 'f-where', name: 'тарифная зона' },
    !isConsult && regionId === 'other' && { id: 'f-where', name: 'индивидуальное согласование региона' },
    !est && { id: 'f-where', name: 'проверенная предварительная смета' },
    !consultBlocked && !need.car && { id: 'f-car', name: 'марка машины' },
    !need.what && { id:'f-what', name:description.length>MAX_WHAT?'сократите описание задачи':'описание задачи' },
    !need.where && { id: 'f-where', name: 'где машина' },
    (geoState==='wait'||geoState==='confirm')&&{id:'f-where',name:'подтвердите GPS-точку или используйте только адрес'},
    roadside&&!validRoadKm(roadKm)&&{id:'f-where',name:'километр трассы от 0 до 15 000'},
    !need.tow && { id: 'f-tow', name: 'куда везти' },
    !agree && { id: 'f-agree', name: 'согласие с суммами' },
    !methods?.[method] && { id: 'f-pay', name: 'безналичный способ оплаты' },
    !!parallelWith && (!parallelSource.data || !parallelAgree || !!me?.owner_id) &&
      {id:'f-agree',name:'отдельное согласие владельца на второй выезд'},
  ].filter(Boolean) as { id: string; name: string }[];
  // The same blocking conditions drive the stage indicator and final CallBar.
  const stageComplete = (id: string) => !missing.some(item => item.id === id);

  if (!pricing.data) return <main>
    <Back to={isSos?'sos':''} />
    <div className="banner warn">{pricing.error ?? 'Проверяем тарифы и тарифные зоны. Без связи отправка новой заявки недоступна.'}</div>
    {pricing.error&&<button type="button" className="btn ghost small"
      onClick={()=>{void pricing.reload();}}>Повторить проверку тарифа</button>}
    {savedDraft && <div className="card stack">
      <b>Ваш локальный черновик сохранён</b>
      <span className="note">Сохранён {fmtTime(new Date(savedDraft.savedAt).toISOString())}. Описание: {savedDraft.data.description.slice(0,180)||'не указано'}</span>
      <span className="note">Дождитесь проверки тарифа при восстановлении соединения. Черновик никогда не отправится без вашего нажатия.</span>
    </div>}
  </main>;
  const s = SERVICES[service];

  return (
    <main>
      <Back to={parallelWith ? `order/${parallelWith}` : continueFrom ? `order/${continueFrom}` : fromConsult ? `order/${fromConsult}` : isSos ? 'sos' : ''} />
      <div>
        <h1>{sym ? sym.name : s?.name ?? 'Заявка'}</h1>
        <div className="sub">{isSos ? `${s?.name} · срочный вызов` : sym ? s?.name : s?.hint}</div>
      </div>
      <SelfOrderWarning me={me} />
      <DriverRules />
      <div className="card stack" aria-label="Локальный черновик для слабого интернета">
        <b>Черновик заявки · для плохой связи</b>
        <span className="note">Сохраняется только по вашему нажатию, зашифрован на этом устройстве на срок до 48 часов. Не отправляется автоматически. Координаты GPS намеренно не сохраняем — перед вызовом проверьте положение машины.</span>
        <div className="row">
          <button type="button" className="btn ghost small" disabled={busy||!me?.id}
            onClick={saveDraftOnDevice}>Сохранить черновик</button>
          {savedDraft && <button type="button" className="chip"
            onClick={()=>{clearNewOrderDraft();setSavedDraft(null);}}>Удалить</button>}
        </div>
        {savedDraft && <div className="stack" style={{gap:4}}>
          <span className="note">Сохранён {fmtTime(new Date(savedDraft.savedAt).toISOString())} · только на этом устройстве</span>
          <button type="button" className="btn ghost small" onClick={restoreDraftFromDevice}>Восстановить поля (без GPS и согласия на оплату)</button>
        </div>}
      </div>
      {parallelWith && <div className="card stack">
        <b>Параллельный эвакуатор · отдельный оплачиваемый выезд</b>
        <span className="note">{parallelSource.data
          ? `Первая заявка №${parallelSource.data.number} остаётся у мастера. Эвакуатор может ехать одновременно, но погрузка начнётся после окончания работ мастера.`
          : 'Проверяем связь с исходной заявкой. Без неё нельзя отправить второй вызов.'}</span>
        <span className="note">Это отдельная заявка с собственной стоимостью, исполнителем, отменой и документами. Случайное повторное создание второго этапа запрещено.</span>
        {me?.owner_id && <span className="banner warn">Второй платный выезд должен отдельно подтвердить владелец автопарка.</span>}
        <label className="agree"><input type="checkbox" checked={parallelAgree}
          disabled={!parallelSource.data||!est||!!me?.owner_id}
          onChange={e=>setParallelAgree(e.target.checked)}/>
          <span>Я отдельно согласен на второй вызов эвакуатора: предварительный выезд {est ? rub(est.callOut) : 'после проверки тарифа'} (остальные расходы — по отдельной смете).</span>
        </label>
      </div>}
      {preferredPerformerId && <div className="card stack">
        <b>Повторный вызов знакомого исполнителя</b>
        <span className="note" role="status">{selectedPerformer
          ? 'Первым пригласим '+(selectedPerformer.name??'вашего специалиста')+'. Если он занят, не подходит или откажется — общий поиск продолжится автоматически.'
          : pastPerformers.error ? 'Не удалось проверить историю сотрудничества. Вызов с предпочтением пока недоступен.'
          : pastPerformers.data
            ? 'Специалист не найден в доступной истории. Вернитесь к списку своих мастеров или вызовите без предпочтения.'
            : 'Проверяем историю сотрудничества…'}</span>
        {pastPerformers.error&&<button type="button" className="btn ghost small" onClick={()=>void pastPerformers.reload()}>Повторить проверку мастера</button>}
        <a className="btn ghost small" href={'#/new/'+service}>Вызвать без предпочтения</a>
      </div>}
      {(!isTow && !sos || canSwitchSpecialty) && (
        <div className="stack">
          <div className="scroll-x" role="group" aria-label="Какой мастер нужен">
            {SWITCHABLE_SPECIALTIES.map((k) => (
              <button key={k} type="button" className="chip" aria-pressed={service === k} disabled={busy}
                onClick={() => {
                  if(k===service)return;
                  const suffix=location.hash.includes('?')?'?'+location.hash.split('?').slice(1).join('?'):'';
                  go(`new/${k}${suffix}`);
                }}>{SERVICES[k].name}</button>
            ))}
          </div>
          {specialtyChanged&&<span className="note" role="status">Специалист изменён: {SERVICES[service]?.name}. Данные заявки сохранены. Проверьте стоимость заново.</span>}
        </div>
      )}
      {Array.isArray(consult.data?.consultHint?.hints) && (
        <div className="card flat">
          <span className="label">Подсказка мастера по телефону</span>
          <b>Подозрение: {consult.data.consultHint.hints.join(', ').toLowerCase()}</b>
          <span className="note">{CONSULT_CONF[consult.data.consultHint.confidence]}{consult.data.consultHint.note ? ` · ${consult.data.consultHint.note}` : ''}. Мастер на выезде увидит её в заявке.</span>
        </div>
      )}

      <Step n={1} id="f-car" title="Машина" req done={need.car} missing={tried && !need.car}>
        {fromConsult ? <div className="stack">
          {consult.data ? <>
            <span className="label">Машина из консультации</span>
            <b>{[car.brand,car.model,car.year,consult.data.vehicle?.plate].filter(Boolean).join(' ')||'Машина из гаража'}</b>
            <span className="note">Подсказка мастера относится только к этой машине.</span>
          </> : consult.error ? <>
            <span role="alert">Не удалось проверить исходную консультацию</span>
            <button type="button" className="btn ghost small" onClick={()=>void consult.reload()}>Повторить загрузку консультации</button>
          </> : <span role="status">Проверяем исходную консультацию…</span>}
          <a className="btn ghost small" href={'#/new/'+service}>Другая машина — отдельная заявка</a>
        </div> : vehicles.data?.length ? (
          <OrderVehiclePicker vehicles={vehicles.data} value={vehicleId} onChange={id => {
            setVehicleId(id);if(!fromConsult&&!parallelWith&&!continueFrom)setGarageTrailerId('');
          }} />
        ) : null}
        {!fromConsult&&!vehicleId && <VehicleFields value={car} onChange={setCar} />}
        <label>Обслуживаемый прицеп (необязательно)
          <select className="field" value={garageTrailerId} disabled={!!(fromConsult||parallelWith||continueFrom)||trailers.loading} onChange={e=>setGarageTrailerId(e.target.value)}>
            <option value="">Без привязки к прицепу</option>
            {garageTrailerId&&!availableTrailers.some(t=>t.id===garageTrailerId)&&<option value={garageTrailerId}>Ранее выбранный прицеп — требуется проверка</option>}
            {availableTrailers.map(t=><option key={t.id} value={t.id}>{[t.brand,t.model,t.plate].filter(Boolean).join(' · ')}</option>)}
          </select></label>
        <span className="note">Выбирайте только прицеп, к которому относится заявка. Это не меняет тариф и тип эвакуации.</span>
        {trailers.error&&<button type="button" className="btn ghost small" onClick={()=>void trailers.reload()}>Повторить загрузку прицепов</button>}
        {!fromConsult&&!vehicleId && <span className="note">{isTow?'Марка — обязательно, модель и год — по желанию. Это сведения о машине для заявки.':'Марка — обязательно, модель и год — по желанию: так подберём мастера, который знает вашу машину.'}</span>}
      </Step>

      <Step n={2} id="f-what" title="Задача для специалиста" req done={need.what} missing={tried && !need.what}>
        <textarea className="field" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Коротко опишите, какая помощь нужна. Если причина неизвестна, так и напишите." />
        <span className="note">{description.length>MAX_WHAT ? `Сократите описание до ${MAX_WHAT} символов (сейчас ${description.length})` : need.what ? '✓ Описание заполнено' : `Хотя бы пару слов — ещё ${MIN_WHAT - description.trim().length} симв.`}</span>
      </Step>

      <Step n={3} id="f-where" title={isTow ? 'Откуда забрать' : 'Где машина'} req done={stageComplete('f-where')} missing={tried && !stageComplete('f-where')}>
        <label className="stack">{isTow?'Адрес подачи эвакуатора':'Адрес машины'}
          <input ref={addressRef} className="field" placeholder="Адрес: регион, населённый пункт, улица или км трассы" value={address} onChange={(e)=>changeAddress(e.target.value)}/>
        </label>
        <div className="row">
          <button type="button" className="chip" onClick={locate} disabled={geoState === 'wait'}>
            {geoState === 'wait' ? 'Определяем GPS…' : 'Использовать мою GPS-точку'}
          </button>
          {(geo||pendingGeo||geoState==='wait')&&<button type="button" className="chip" onClick={()=>{
            clearGeo('GPS не используется. Проверьте адрес машины.');addressRef.current?.focus();
          }}>Использовать только адрес</button>}
        </div>
        {geoNotice&&<span className="note" role="status">{geoNotice}</span>}
        {geoState==='ok'&&geo&&<span className="note" role="status">✓ GPS-точка указана · точность около {Math.round(geo.accuracy)} м. Проверьте, что это место машины, а не ваше текущее положение.</span>}
        {geoState==='wait'&&<span className="note" role="status">Определяю место…</span>}
        {geoState==='confirm'&&pendingGeo&&<div className="banner warn stack" role="status">
          <b>Приблизительная GPS-точка · точность около {Math.round(pendingGeo.accuracy)} м</b>
          <span>{pendingGeo.lat.toFixed(5)}, {pendingGeo.lng.toFixed(5)}. Координаты пока не используются.</span>
          <a href={'https://yandex.ru/maps/?ll='+pendingGeo.lng+','+pendingGeo.lat+'&pt='+pendingGeo.lng+','+pendingGeo.lat+'&z=13'}
            {...(document.documentElement.classList.contains('traksos-native')?{}:{target:'_blank',rel:'noopener noreferrer'})}>Проверить точку на карте</a>
          <span className="note">{address.trim().length<3?'Для приблизительной точки сначала укажите адрес, затем определите GPS снова.':'Сверьте координаты с указанным адресом машины.'}</span>
          <button type="button" className="btn ghost" disabled={address.trim().length<3} onClick={()=>{
            setGeo(pendingGeo);setPendingGeo(null);setGeoState('ok');
          }}>Подтверждаю приблизительную точку</button>
        </div>}
        <button type="button" className="opt" aria-pressed={roadside} onClick={() => setRoadside(!roadside)}>
          <b>{roadside ? '✓ ' : ''}Машина на трассе — указать километр и направление</b>
          <small>Необязательно, но очень помогает мастеру и эвакуаторщику найти правильную сторону дороги.</small>
        </button>
        {roadside && <div className="card stack" style={{gap:8}}>
          <span className="label">Трасса и дорожный ориентир (по желанию)</span>
          <div className="grid2">
            <input className="field" value={roadName} maxLength={80} onChange={e=>setRoadName(e.target.value)} placeholder="Трасса: М-10, А-181, КАД…" />
            <label className="stack">Километр трассы, км
              <input className="field" value={roadKm} type="number" min="0" max="15000" step="0.1" aria-invalid={!validRoadKm(roadKm)} aria-describedby="road-km-hint" onChange={e=>setRoadKm(e.target.value)} placeholder="Километр (например, 87,5)" />
              <span id="road-km-hint" className="note" role={!validRoadKm(roadKm)?'alert':undefined}>Допустимо от 0 до 15 000 км, шаг 0,1 км.</span>
            </label>
          </div>
          <input className="field" value={roadDirection} maxLength={100} onChange={e=>setRoadDirection(e.target.value)}
            placeholder="В сторону чего: СПб / Москвы / Выборга…" />
          <span className="label">С какой стороны по ходу движения стоит машина</span>
          <div className="grid3">
            {([['unknown','Не знаю'],['right','Справа'],['left','Слева']] as const).map(([id,label])=>
              <button key={id} type="button" className="seg" aria-pressed={roadSide===id} onClick={()=>setRoadSide(id)}>{label}</button>)}
          </div>
          <span className="note">Номер километра и направление не заменяют GPS. Не угадывайте их: неправильная сторона трассы может сильно увеличить время подъезда.</span>
        </div>}
        {!isConsult && <>
          <span className="label">Регион местонахождения машины — выберите вручную</span>
          <Chips value={regionId} onChange={(value) => {
            setRegionId(value as 'spb' | 'lo' | 'other');
            setZoneId(''); setEst(null); setAgree(false);
          }} options={[
            { id: 'spb', name: 'Санкт-Петербург' },
            { id: 'lo', name: 'Ленинградская область' },
            { id: 'other', name: 'Другой регион' },
          ]} />
          {regionId === 'other' ? (
            <div className="banner warn">
              Тарифы выезда для других регионов пока не подтверждены. Мы не показываем цены КАД
              и не создаём платёж. Возможность выезда и полную смету нужно согласовать отдельно.
              <a href="#/support/new">Запросить индивидуальную помощь</a>
            </div>
          ) : regionId ? (
            <>
              <span className="label">Тарифная зона — выберите отдельно от региона</span>
              <Chips value={zoneId} onChange={(value) => {
                setZoneId(value); setEst(null); setAgree(false);
              }} options={zones.map((z: any) => ({
                id: z.id, name: z.km > 30 ? `${z.name} · ${z.km} км` : z.name,
              }))} />
              <span className="note">Зона выбирается вручную, а не по IP или GPS. За пределами согласованной зоны стоимость уточняется до заказа.</span>
            </>
          ) : (
            <span className="note">Сначала выберите регион. Сумма выезда не появится, пока не будет указана тарифная зона.</span>
          )}
        </>}
        {coverageError && <div role="alert" className="banner warn">{coverageError}
          <button type="button" className="btn ghost small" onClick={()=>setEstimateAttempt(n=>n+1)}>Повторить проверку сметы</button>
        </div>}
        {regionId !== 'other' && <div className="grid2">
          <button type="button" className="seg" aria-pressed={!night} onClick={() => setNight(false)}>Днём</button>
          <button type="button" className="seg" aria-pressed={!!night} onClick={() => setNight(true)}>Ночь 22–7</button>
        </div>}
        {groupAllowed && (
          <button type="button" className="opt" aria-pressed={group} onClick={() => setGroup(!group)}>
            <b>{group ? '✓ ' : ''}Совместный выезд</b>
            <small>Мастер едет к нескольким машинам рядом — вы платите 70% выезда. Может быть дольше.</small>
          </button>
        )}
      </Step>

      {!isTow && (
        <Step n={4} id="f-site" title="Место и условия" done>
          <div className="grid4">{([['parking', 'Парковка'], ['yard', 'Стоянка'], ['plant', 'Завод'], ['road', 'Трасса']] as const).map(([k, n]) => (
            <button key={k} type="button" className="seg" style={{ fontSize: 13, padding: 0 }} aria-pressed={site.place === k} onClick={() => setSite({ ...site, place: site.place === k ? undefined : k })}>{n}</button>
          ))}</div>
          {site.place === 'plant' && (
            <>
              <span className="label">Пропуск</span>
              <div className="grid3">{([['none', 'Не нужен'], ['onsite', 'Оформим на месте'], ['ahead', 'Заранее']] as const).map(([k, n]) => (
                <button key={k} type="button" className="seg" style={{ fontSize: 13 }} aria-pressed={site.pass === k} onClick={() => setSite({ ...site, pass: k })}>{n}</button>
              ))}</div>
              <input className="field" placeholder="Кто встретит на проходной — имя" value={site.meet ?? ''} onChange={(e) => setSite({ ...site, meet: e.target.value })} />
              <span className="note">Долгий въезд и досмотр оплачиваются по ставке ожидания мастера.</span>
            </>
          )}
          <span className="label">Что с машиной</span>
          <div className="grid3">{([['free', 'Свободна'], ['loading', 'Погрузка'], ['other_work', 'Другие работы']] as const).map(([k, n]) => (
            <button key={k} type="button" className="seg" style={{ fontSize: 13 }} aria-pressed={(site.state ?? 'free') === k} onClick={() => setSite({ ...site, state: k })}>{n}</button>
          ))}</div>
          {site.state && site.state !== 'free' && <span className="note">Мастеру придётся работать параллельно — это может стоить дороже, он скажет сумму до начала.</span>}
          {sos ? <>
            <span className="label">Когда</span>
            {!plannedTime && <span className="note">Сейчас · срочный вызов. Выезд на другое время оформляется отдельно.</span>}
            {plannedTime && <div className="banner warn" role="alert">
              В черновике указано другое время. Заявка не будет отправлена как срочная без вашего решения.
              <button type="button" className="btn ghost small" onClick={() => {setSite({...site,when:'now',time:undefined});setAgree(false);}}>Перейти на срочный вызов</button>
            </div>}
          </> : <>
          <span className="label">Когда</span>
          <div className="grid3">{([['now', 'Сейчас'], ['today', 'Сегодня'], ['tomorrow', 'Завтра']] as const).map(([k, n]) => (
            <button key={k} type="button" className="seg" aria-pressed={(site.when ?? 'now') === k} onClick={() => { setSite({ ...site, when: k, time: k === 'now' ? undefined : site.time }); setAgree(false); }}>{n}</button>
          ))}</div>
          {site.when && site.when !== 'now' && <input className="field" placeholder="Примерно к … (например, 14:00)" value={site.time ?? ''} onChange={(e) => { setSite({ ...site, time: e.target.value }); setAgree(false); }} />}
          {plannedTime && <div role="alert" className="banner warn">Запись на время пока недоступна. Заявка не будет отправлена и оплата не начнётся. Для помощи сейчас выберите «Сейчас»; для будущей записи можно сохранить черновик на устройстве. {(me as (typeof me & {plannedVisitPilotEnabled?:boolean}))?.plannedVisitPilotEnabled===true&&<a className="btn ghost small" href="#/orders/calendar">Открыть предварительное планирование</a>}</div>}
          </>}
        </Step>
      )}

      {!isTow && ON_SITE[service] && (
        <details className="card">
          <summary><b>Что {SERVICES[service].name.toLowerCase()} сделает на месте, а что нет</b></summary>
          <div className="stack" style={{ gap: 4, marginTop: 8 }}>
            {ON_SITE[service].yes.map((x) => <span key={x} className="note" style={{ color: 'var(--fg)' }}>✓ {x}</span>)}
            {ON_SITE[service].no.map((x) => <span key={x} className="note">✕ {x}</span>)}
            <span className="note">Если на месте не исправить — мастер поставит диагноз и посоветует сервис-партнёр, клиенту там скидка.</span>
          </div>
        </details>
      )}
      <div className="card stack" style={{gap:6}}>
        <label className="row" style={{alignItems:'center',gap:10,cursor:'pointer'}}>
          <input type="checkbox" checked={verifiedOnly}
            onChange={e=>setVerifiedOnly(e.target.checked)}
            aria-label="Только проверенные"/>
          <b>Только проверенные</b>
        </label>
        <small className="note">
          {verifiedOnly?'Заявка будет направляться исключительно исполнителям с подтверждённой проверкой TrakSOS. Если таких нет, поиск может занять больше времени.':
            'Проверенные получают преимущество в поиске. Непроверенные тоже могут работать, но без значка подтверждения.'}
        </small>
      </div>
      {!isTow && regionId !== 'other' && <MastersNearby service={service} geo={geo} brand={vehicles.data?.find((v: any) => v.id === vehicleId)?.brand ?? car.brand} verifiedOnly={verifiedOnly} />}

      {isTow ? (
        <Step n={4} id="f-tow" title="Куда и что везём" req done={need.tow} missing={tried && !need.tow}>
          <label className="stack">Адрес назначения
            <input className="field" placeholder="Куда везти: сервис, стоянка, адрес" value={destination} onChange={(e) => setDestination(e.target.value)} />
          </label>
          <Chips value={cargo} onChange={setCargo} options={[{ id: 'tractor', name: 'Тягач' }, { id: 'semitrailer', name: 'Полуприцеп' }, { id: 'coupling', name: 'Сцепка целиком' }, { id: 'truck12', name: 'Грузовик до 12 т' }, { id: 'bus', name: 'Автобус' }, { id: 'special', name: 'Спецтехника' }]} />
          <span className="label">Груз в прицепе</span>
          <Chips value={loaded} onChange={setLoaded} options={[{ id: 'empty', name: 'Пустой' }, { id: 'loaded', name: 'Гружёный' }, { id: 'adr', name: 'Опасный ADR' }]} />
          <span className="note">Тип и состояние груза — предварительные сведения. Массу, габариты и возможность перевозки уточните с исполнителем. Совместимость пока не подтверждена.</span>
          <div className="grid2">
            <button type="button" className="seg" aria-pressed={driverOnSite} onClick={() => setDriverOnSite(true)}>Водитель на месте</button>
            <button type="button" className="seg" aria-pressed={!driverOnSite} onClick={() => setDriverOnSite(false)}>Водителя нет</button>
          </div>
        </Step>
      ) : (
        <Step n={5} id="f-tier" title="Класс мастера" done>
          {(Object.keys(TIERS) as (keyof typeof TIERS)[]).map((t) => (
            <button key={t} type="button" className="opt" aria-pressed={tier === t} onClick={() => setTier(t as any)}>
              <div className="between"><b>{TIERS[t].name}</b><span className="note">выезд {rub(pricing.data.tiers[t].callOut)}</span></div>
              <small>{TIERS[t].hint}</small>
            </button>
          ))}
        </Step>
      )}

      {regionId !== 'other' && <Step n={isTow ? 5 : 6} id="f-pay" title="Оплата" req done={stageComplete('f-pay')} missing={tried && !stageComplete('f-pay')}>
        <div className="grid2">
          {methods?.cash && <button type="button" className="seg" aria-pressed={method === 'cash'} onClick={() => setMethod('cash')}>Исторический тестовый способ</button>}
          <button type="button" className="seg" aria-pressed={method === 'online'} disabled={!methods?.online} onClick={() => setMethod('online')}>СБП / карта</button>
        </div>
        {methods?.invoice && <button type="button" className="seg" aria-pressed={method === 'invoice'} onClick={() => setMethod('invoice')}>Счёт на компанию</button>}
        {!methods?.online && !methods?.invoice && !methods?.cash && <span className="note" role="alert">Новые платные заявки временно недоступны, пока банк не подключён. Наличную оплату TrakSOS не предлагает.</span>}
        {method === 'online' && methods?.online && <span className="note">Выезд оплачивается сейчас и замораживается. Мастеру деньги уйдут после того, как вы подтвердите работу.</span>}
      </Step>}

      {est && (
        <div className={`card hi ${tried && !agree ? 'missing' : ''}`} id="f-agree">
          {est.provisional && <div role="note" className="banner warn">
            {est.coverageNote || 'Предварительная смета. Проверим фактический адрес и согласуем стоимость до выезда.'}
          </div>}
          <span className="label" style={{ color: 'var(--accent)' }}>{isTow ? 6 : 7} · Проверьте перед вызовом</span>
          <div className="sum"><span>{isTow ? 'Обычная цена перевозки' : 'Вызов специалиста · выезд'}{est.km ? <small className="note" style={{ display: 'block' }}>{est.roadKm} км: туда и половина обратно</small> : null}</span><b>{rub(est.callOut)}</b></div>
          {est.hour != null && <>
            <div className="sum"><span>Первый час: диагностика <i>или</i> ремонт<small className="note" style={{ display: 'block' }}>одно из двух, не вместе</small></span><b>{rub(est.hour)}</b></div>
            <div className="sum"><span>Каждый следующий час</span><b>{rub(est.hour)}</b></div>
            <div className="sum"><span>Запчасти и расходники</span><b>по чеку, отдельной строкой</b></div>
            <span className="note">{pricing.data?.billingStep === 30 ? 'Время работы считается по получасам: начатые полчаса — полные полчаса.' : 'Каждый начатый час работы считается полным — даже если работа заняла 10 минут.'} Сумму за работу мастер не вводит руками — её считает таймер.</span>
          </>}
          {fromConsult && <span className="note">{Number.isSafeInteger(discount)&&discount>0
            ? `Возможная скидка до ${rub(discount)}. В смете она ещё не учтена. При оформлении проверим её повторно.`
            : discount===0?'Скидка по этой консультации сейчас недоступна.':'Доступность скидки пока не подтверждена.'}</span>}
          {est.night && <span className="note">Ночной тариф уже учтён.</span>}
          {est.group && <span className="note">Совместный выезд: 70% от полной цены.</span>}
          <div className="hr" />
          <span className="note" style={{ color: 'var(--fg-2)' }}>{isTow
            ? 'Это обычная цена. Если исполнители откликнутся, вы сможете сравнить их предложения (от −15% до +30% от этой цены) по цене, подаче и рейтингу. Перевозку оплачиваете по факту.'
            : 'Мастера рядом откликнутся по этой цене или со своей — вы выберете. Работу мастер назовёт на месте, и без вашего «Да» ничего не начнётся.'}</span>
          <label className="agree">
            <input type="checkbox" checked={agree} disabled={consultBlocked} onChange={(e) => setAgree(e.target.checked)} />
            <span>Согласен с суммами и <a href="#/offer/client">офертой TrakSOS</a>{me?.company_name ? `: вызов от имени ${me.company_name}` : ''}. Отказ платить за выполненную работу взыскивается по оферте.</span>
          </label>
        </div>
      )}

      {regionId !== 'other' && <CallBar busy={busy||consultBlocked} missing={missing}
        price={est ? `предварительно: ${isTow ? 'перевозка' : 'выезд'} ${rub(est.callOut)}` : ''}
        label={preferredPerformerId&&!selectedPerformer?'Сначала проверьте мастера':isTow ? 'Вызвать эвакуатор' : 'Вызвать мастера'}
        onGo={() => { setTried(true); if (missing.length) jump(missing[0].id); else submit(); }} />}
    </main>
  );
}

// Мои заявки ----------------------------------------------------------------

type ClientOrdersTab = 'now' | 'my' | 'hist' | 'black';
const clientOrdersRoutes: Record<ClientOrdersTab,string> = {now:'orders',my:'orders/masters',hist:'orders/history',black:'orders/blacklist'};
type ClientOrdersSection=ClientOrdersTab|'calendar';
// The route boundary remounts on navigation. Transfer only an explicit
// keyboard/AT activation, in memory, to the matching authenticated route.
let pendingClientOrdersFocus:{userId:string;epoch:ReturnType<typeof getSessionEpoch>;route:string;until:number}|null=null;
export function Orders({as,calendarDate,calendarPeriod,clientTab='now'}:{as:'client'|'performer';calendarDate?:string;calendarPeriod?:'day'|'week';clientTab?:ClientOrdersTab}) {
  const {me}=useMe();
  useLayoutEffect(()=>{
    const request=pendingClientOrdersFocus;
    if(!request)return;
    const target=calendarDate!==undefined?'orders/calendar':clientOrdersRoutes[clientTab];
    if(as!=='client'||request.userId!==(me?.id??'guest')||request.epoch!==getSessionEpoch()||request.until<Date.now()||request.route!==target){
      pendingClientOrdersFocus=null;return;
    }
    // Calendar first canonicalizes its date via location.replace. Focus only
    // the final route, not a tab that will immediately be unmounted again.
    if(calendarDate==='')return;
    pendingClientOrdersFocus=null;
    if(document.activeElement&&document.activeElement!==document.body)return;
    document.querySelector<HTMLButtonElement>('main.client-orders-page [role="tablist"][aria-label="Разделы заявок"] [role="tab"][aria-selected="true"]')?.focus();
  },[as,calendarDate,clientTab,me?.id]);
  if(calendarDate!==undefined)
    return <ClientCalendar key={(me?.id??'guest')+':'+as} userId={me?.id??'guest'} date={calendarDate} as={as} period={calendarPeriod}
      plannedVisitPilotEnabled={as==='client'&&(me as (typeof me & {plannedVisitPilotEnabled?:boolean}))?.plannedVisitPilotEnabled===true}
      plannedVisitOwner={!!me&&!me.owner_id&&me.roles.includes('client')&&!me.roles.includes('driver')}
      plannedVisitNegotiationEnabled={(me as (typeof me & {plannedVisitNegotiationEnabled?:boolean}))?.plannedVisitNegotiationEnabled===true&&(as==='client'?!!me&&!me.owner_id&&me.roles.includes('client')&&!me.roles.includes('driver'):!!me&&me.roles.some(role=>role==='master'||role==='tow'))}/>;
  return <OrdersForAccount key={JSON.stringify([me?.id??'guest',as,as==='client'?getSessionEpoch():null])} as={as} userId={me?.id??'guest'} ctab={clientTab}/>;
}
const archiveOpenedKey='traksosArchiveOpened20261212';
const archiveKeyboardReturnKey='traksosArchiveKeyboardReturn20261213';
function OrdersForAccount({as,userId,ctab}:{as:'client'|'performer';userId:string;ctab:ClientOrdersTab}) {
  const [tab, setTab] = useState<'list' | 'black' | 'cars'>('list');
  const [tabStop,setTabStop]=useState<ClientOrdersSection>(ctab);
  const activateSection=(section:ClientOrdersSection,keyboard:boolean)=>{
    const target=section==='calendar'?'orders/calendar':clientOrdersRoutes[section];
    pendingClientOrdersFocus=keyboard&&target!==clientOrdersRoutes[ctab]
      ?{userId,epoch:getSessionEpoch(),route:target,until:Date.now()+10000}:null;
    go(target);
  };
  const clientOrdersVisible=as==='client'&&(ctab==='now'||ctab==='hist');
  const readOrders=clientOrdersVisible||(as==='performer'&&tab==='cars');
  const list=usePrivateRead<any[]>(()=>readOrders?get(`/api/orders?as=${as}`):Promise.resolve([]),
    'orders:'+userId+':'+as+':'+readOrders,
    e=>readOrders&&(e.type==='order'||(clientOrdersVisible&&e.type==='connection_restored'&&e.reconnected===true)),clientOrdersVisible);
  const bookings=usePrivateRead<any[]>(()=>clientOrdersVisible?get('/api/bookings'):Promise.resolve([]),
    'bookings:'+userId+':'+as+':'+clientOrdersVisible,
    e=>clientOrdersVisible&&(e.type==='booking'||(e.type==='connection_restored'&&e.reconnected===true)),clientOrdersVisible);
  const recheckingOrders=clientOrdersVisible&&((list.loading&&list.data)||(bookings.loading&&bookings.data));
  const currentOrdersRetry=useRef<HTMLButtonElement|null>(null);
  const currentOrdersRetryButton=useRef<HTMLButtonElement>(null);
  const currentOrdersHeading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    const anchor=currentOrdersRetry.current;
    if(!anchor)return;
    if(as!=='client'||ctab!=='now'){currentOrdersRetry.current=null;return;}
    if(list.loading)return;
    currentOrdersRetry.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==anchor)return;
    const target=list.error?currentOrdersRetryButton.current:list.data?currentOrdersHeading.current:null;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest',behavior:'instant'});
    if(target)keepQueueControlVisible(target);
  },[as,ctab,list.loading,list.error,list.data]);
  const activeBookingsRetry=useRef<HTMLButtonElement|null>(null);
  const activeBookingsRetryButton=useRef<HTMLButtonElement>(null);
  const activeBookingsHeading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    const anchor=activeBookingsRetry.current;
    if(!anchor)return;
    if(as!=='client'||ctab!=='now'){activeBookingsRetry.current=null;return;}
    if(bookings.loading)return;
    activeBookingsRetry.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==anchor)return;
    const target=bookings.error?activeBookingsRetryButton.current:bookings.data?activeBookingsHeading.current:null;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest',behavior:'instant'});
    if(target)keepQueueControlVisible(target);
  },[as,ctab,bookings.loading,bookings.error,bookings.data]);
  const archiveMain=useRef<HTMLElement|null>(null);
  const archiveRestored=useRef(false);
  const archiveEntry=useRef<string|null>(null);
  const archiveLeaving=useRef(false);
  const stopArchiveHold=useRef<(()=>void)|null>(null);
  useLayoutEffect(()=>()=>{stopArchiveHold.current?.();stopArchiveHold.current=null;},[as,ctab,userId]);
  const [archiveHistoryWake,setArchiveHistoryWake]=useState(0);
  useEffect(()=>{
    const back=()=>{
      stopArchiveHold.current?.();stopArchiveHold.current=null;
      if(location.hash!=='#/orders/history')return;
      // Back can arrive before the intermediate card commits, leaving this
      // very archive instance mounted. Its prior position must still replay.
      archiveRestored.current=false;archiveLeaving.current=false;
      setArchiveHistoryWake(n=>n+1);
    };
    window.addEventListener('hashchange',back);
    return()=>window.removeEventListener('hashchange',back);
  },[]);
  const [claimsSettled,setClaimsSettled]=useState(false);
  const isArchive=as==='client'&&ctab==='hist';
  const archiveReadable=isArchive&&!list.loading&&!bookings.loading&&!list.error&&!bookings.error&&!!list.data&&!!bookings.data;
  // Claims are above the order rows: wait for their layout before replaying
  // an anchor, but keep saving while the already-readable archive is visible.
  const archiveReady=archiveReadable&&claimsSettled;
  useLayoutEffect(()=>{
    if(!isArchive){archiveRestored.current=false;archiveLeaving.current=false;archiveEntry.current=null;setClaimsSettled(false);return;}
    if(archiveRestored.current||!archiveReady)return;
    let token=readArchiveEntry(history.state);
    if(!token&&userId!=='guest'){
      try{token=crypto.randomUUID();history.replaceState({...history.state,[archiveEntryKey]:token},'');}
      catch{token=null;}
    }
    archiveEntry.current=token;
    let saved=readArchiveReturn(history.state,userId);
    if(token){try{saved=readArchiveTabReturn(sessionStorage,token,userId)??saved;}catch{/* history fallback */}}

    if(!saved){archiveRestored.current=true;return;}
    const frame=requestAnimationFrame(()=>{
      if(location.hash!=='#/orders/history'||!archiveMain.current)return;
      const main=archiveMain.current;
      const link=Array.from(main.querySelectorAll<HTMLAnchorElement>('a[href]')).find(a=>a.getAttribute('href')===saved.href);
      window.scrollTo({top:archiveReturnY(saved,window.scrollY,link?.getBoundingClientRect().top??null),behavior:'instant'});
      archiveRestored.current=true;
      stopArchiveHold.current?.();
      stopArchiveHold.current=link?holdArchiveAnchor(main,link,saved.top):null;

      // A keyboard departure is an intent on this history entry, not on
      // every scroll/reload of the archive. Never refocus a pointer return
      // or interrupt someone who already chose another control.
      const state=history.state;
      const keyboard=readArchiveReturn({[archiveReturnKey]:state?.[archiveKeyboardReturnKey]},userId);
      if(!keyboard?.href)return;
      try{history.replaceState({...state,[archiveKeyboardReturnKey]:null},'');}catch{/* optional history focus */}
      if(document.activeElement&&document.activeElement!==document.body)return;
      const target=keyboard.href===saved.href?link:
        Array.from(main.querySelectorAll<HTMLAnchorElement>('a[href]')).find(a=>a.getAttribute('href')===keyboard.href);
      if(target){
        target.focus({preventScroll:true});
      }else{
        const historyTab=main.querySelector<HTMLButtonElement>('[role="tablist"][aria-label="Разделы заявок"] [role="tab"][aria-selected="true"]');
        if(historyTab){
          historyTab.focus({preventScroll:true});
          historyTab.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
          keepQueueControlVisible(historyTab);
        }
      }
    });
    return()=>cancelAnimationFrame(frame);
  },[isArchive,userId,archiveReady,list.data,bookings.data,archiveHistoryWake]);
  // Browser history restoration competes with the archive's own row
  // anchor on hard reload. Own only this route, not unrelated history.
  useLayoutEffect(()=>{
    if(!isArchive||userId==='guest'||!('scrollRestoration' in history))return;
    history.scrollRestoration='manual';
    return()=>{history.scrollRestoration='auto';};
  },[isArchive,userId]);
  useEffect(()=>{
    if(!archiveReadable||userId==='guest')return;
    let timer:number|undefined;
    const save=()=>{
      if(!archiveRestored.current||archiveLeaving.current||location.hash!=='#/orders/history'||!archiveMain.current)return;
      const visible=Array.from(archiveMain.current.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(a=>{
        if(!/^#\/(?:order|booking)\/[^/?#]+$/.test(a.getAttribute('href')??''))return false;
        const r=a.getBoundingClientRect();
        return r.height>0&&r.bottom>0&&r.top<window.innerHeight;
      });
      // Keep the detail the person returned from if it is still visibly in
      // the archive. A partially visible earlier row is a worse anchor: its
      // height/spacing can change independently while claims are reloading.
      const lastOpened=readArchiveReturn({[archiveReturnKey]:history.state?.[archiveOpenedKey]},userId)?.href;
      const link=visible.find(a=>{
        if(a.getAttribute('href')!==lastOpened)return false;
        const r=a.getBoundingClientRect();
        const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return hit!==null&&a.contains(hit);
      })??visible[0];
      const entry={account:userId,href:link?.getAttribute('href')??null,top:link?.getBoundingClientRect().top??0,y:window.scrollY};
      const token=archiveEntry.current;
      if(token){try{writeArchiveTabReturn(sessionStorage,token,entry);}catch{/* fallback on explicit Back */}}
      else {try{history.replaceState({...history.state,[archiveReturnKey]:entry},'');}catch{/* optional history fallback */}}
    };
    const scroll=()=>{
      if(unloading||timer!==undefined)return;
      timer=window.setTimeout(()=>{timer=undefined;save();},120);
    };
    let unloading=false;
    const beforeUnload=()=>{
      if(timer!==undefined){window.clearTimeout(timer);timer=undefined;}
      // Read the current row before the browser prepares the outgoing
      // document for F5; do not overwrite that snapshot on pagehide.
      save();unloading=true;
    };
    const pageHide=()=>{if(!unloading)save();};
    const pageShow=()=>{unloading=false;};
    window.addEventListener('scroll',scroll,{passive:true});
    window.addEventListener('beforeunload',beforeUnload);
    window.addEventListener('pagehide',pageHide);
    window.addEventListener('pageshow',pageShow);
    return()=>{
      if(timer!==undefined)window.clearTimeout(timer);
      window.removeEventListener('scroll',scroll);
      window.removeEventListener('beforeunload',beforeUnload);
      window.removeEventListener('pagehide',pageHide);
      window.removeEventListener('pageshow',pageShow);
    };
  },[archiveReadable,userId]);
  if (as === 'performer' && tab === 'black') return <main><h1>История</h1><HistoryTabs tab={tab} setTab={setTab} /><a className="btn ghost small" href="#/work/jobs/calendar">Календарь выездов</a><PerformerBlacklist /></main>;
  if (as === 'performer' && tab === 'cars') return <main><h1>История</h1><HistoryTabs tab={tab} setTab={setTab} /><a className="btn ghost small" href="#/work/jobs/calendar">Календарь выездов</a>
    <p className="note">Сводка по машинам: текущие заявки и до 100 недавних записей истории. Полный поиск и страницы — во вкладке «Все заявки».</p>
    {list.data ? <JobsByCar orders={list.data} /> : <div className="stack"><Loading error={list.error}/>{list.error&&<button type="button" className="btn ghost small" onClick={()=>void list.reload()}>Повторить загрузку заявок по машинам</button>}</div>}</main>;
  if (as === 'performer' && tab === 'list') return <main className="performer-orders-page"><h1>История</h1>
    <HistoryTabs tab={tab} setTab={setTab} /><a className="btn ghost small" href="#/work/jobs/calendar">Календарь выездов</a>
    <PerformerOrderPages userId={userId}/>
  </main>;
  const live = (o: any) => !['completed', 'cancelled', 'no_performer'].includes(o.status);
  const shown = as === 'performer' ? list.data : (list.data ?? []).filter((o: any) => ctab === 'now' ? live(o) : !live(o));
  const activeBookings = (bookings.data ?? []).filter(isOpenBooking);
  const showingNow = as === 'client' && ctab === 'now';
  return (
    <main ref={archiveMain} className={as === 'performer' ? 'performer-orders-page' : 'client-orders-page'}
      onFocus={e=>{
        if(isArchive&&e.target instanceof HTMLAnchorElement&&/^#\/(?:order|booking)\/[^/?#]+$/.test(e.target.getAttribute('href')??''))
          keepQueueControlVisible(e.target);
      }} onClickCapture={e=>{
      if(!isArchive||userId==='guest'||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.defaultPrevented)return;
      const link=e.target instanceof Element?e.target.closest<HTMLAnchorElement>('a[href]'):null;
      const href=link?.getAttribute('href');
      if(!link||!href||!/^#\/(?:order|booking)\/[^/?#]+$/.test(href))return;
      archiveLeaving.current=true;
      const entry={account:userId,href,top:link.getBoundingClientRect().top,y:window.scrollY};
      const token=archiveEntry.current;
      if(token){try{writeArchiveTabReturn(sessionStorage,token,entry);}catch{/* optional tab cache */}}
      try{history.replaceState({...history.state,[archiveReturnKey]:entry,[archiveOpenedKey]:entry,
        [archiveKeyboardReturnKey]:e.detail===0?entry:null},'');}catch{/* Navigation must still work when history state is unavailable. */}
    }}>
      <h1>{as === 'performer' ? 'История' : 'Заявки'}</h1>
      {as === 'performer' && <><HistoryTabs tab={tab} setTab={setTab} /><a className="btn ghost small" href="#/work/jobs/calendar">Календарь выездов</a></>}
      {as === 'client' && (
        <div className="scroll-x" role="tablist" aria-label="Разделы заявок"
          onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setTabStop(ctab);}}
          onKeyDown={e=>{
          if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
          const tabs=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const i=tabs.indexOf(document.activeElement as HTMLButtonElement);
          const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
          e.preventDefault();tabs[next]?.focus();
        }}>
          {([['now', `Сейчас${clientOrdersVisible&&list.data ? ` · ${list.data.filter(live).length}` : ''}`], ['my', 'Мои мастера'], ['hist', 'История'], ['black', 'Чёрный список']] as const).map(([k, n]) => (
            <button key={k} type="button" className="chip" role="tab" aria-selected={ctab === k} aria-pressed={ctab === k}
              tabIndex={tabStop===k?0:-1} onFocus={()=>setTabStop(k)} onClick={e=>activateSection(k,e.detail===0)}>{n}</button>
          ))}
          <button type="button" className="chip" role="tab" aria-selected={false} aria-pressed={false}
            tabIndex={tabStop==='calendar'?0:-1} onFocus={()=>setTabStop('calendar')} onClick={e=>activateSection('calendar',e.detail===0)}>Календарь</button>
        </div>
      )}
      {recheckingOrders&&<p className="note" role="status">Сверяем заявки и записи с сервером. Пока показаны результаты последней загрузки.</p>}
      {clientOrdersVisible&&ctab==='now'&&list.error&&<section className="card stack" role="alert">
        <b>Не удалось загрузить заявки</b>
        <button ref={currentOrdersRetryButton} type="button" className="btn ghost small"
          style={{scrollMarginBlock:'84px 76px'}} onClick={e=>{
            currentOrdersRetry.current=e.currentTarget;
            void list.reload();
          }}>
          Повторить загрузку заявок
        </button>
      </section>}
      {showingNow&&list.data&&<h2 ref={currentOrdersHeading} tabIndex={-1}
        style={{scrollMarginBlock:'84px 76px'}}>Текущие обращения и заявки на подтверждении · {list.data.filter(live).length}</h2>}
      {as === 'client' && ctab === 'hist' && <MyWarrantyClaims onSettled={setClaimsSettled}/>}
      {as === 'client' && ctab === 'hist' && <TaskArchive userId={userId} orders={list.data?.filter((o: any) => !live(o))??null} orderError={list.error} retryOrders={()=>void list.reload()} bookings={bookings.data} bookingError={bookings.error} retryBookings={()=>void bookings.reload()} />}
      {as === 'client' && (ctab === 'my' || ctab === 'black') ? <MyPerformers black={ctab === 'black'} /> :
      as === 'client' && ctab === 'hist' ? null : !list.data ? <Loading error={list.error} /> : !shown!.length ?
        showingNow && (!bookings.data || activeBookings.length > 0)
          ? <span className="note">Активных выездов и консультаций сейчас нет.</span>
          : <div className="empty">{showingNow ? 'Активных выездов и записей на СТО сейчас нет' : 'Выездов пока нет'}</div> : (
        <div className="rows">
          {shown!.map((o: any) => (
            <a key={o.id} href={`#/order/${o.id}`} className="list-item"
              onFocus={showingNow ? e=>keepQueueControlVisible(e.currentTarget) : undefined}>
              <div className="stack" style={{ gap: 2 }}>
                <b>№{o.number} · {SERVICES[o.service]?.name ?? o.service}{o.is_sos ? ' · SOS' : ''}</b>
                <span className="note">{fmtTime(o.created_at)} · {o.address ?? o.estimate?.zoneName}</span>
              </div>
              <span className={`pill ${STATUS[o.status]?.tone}`}>{STATUS[o.status]?.name}</span>
            </a>
          ))}
        </div>
      )}
      {showingNow && <section className="stack" aria-label="Активные записи на СТО">
        <h2 ref={activeBookingsHeading} tabIndex={-1} style={{scrollMarginBlock:'84px 76px'}}>Записи на СТО{bookings.error||!bookings.data?'':` · ${activeBookings.length}`}</h2>
        {bookings.error ? <div className="card stack" role="alert">
          <span className="note">Не удалось загрузить записи на СТО: {bookings.error}</span>
          <button ref={activeBookingsRetryButton} type="button" className="btn ghost small" style={{scrollMarginBlock:'84px 76px'}}
            onClick={e=>{
              activeBookingsRetry.current=document.activeElement===e.currentTarget?e.currentTarget:null;
              void bookings.reload();
            }}>Повторить загрузку записей</button>
        </div>
          : !bookings.data ? <Loading />
            : activeBookings.length > 0 ? <BookingList rows={activeBookings} />
              : <span className="note">Открытых записей на СТО сейчас нет. Завершённые — в истории.</span>}
      </section>}
    </main>
  );
}

/** «Мои мастера»: кто уже был у вас — в избранное (предлагаем первым), «не предлагать», вызвать снова */
function MyPerformers({ black }: { black: boolean }) {
  const {me}=useMe();
  const readKey='my-performers:'+(me?.id??'guest');
  const list=usePrivateRead<CollaborationRow[]>(()=>get('/api/my-performers').then(decodeCollaborators),readKey);
  const retryFocus=useRef<{anchor:HTMLButtonElement;key:string;black:boolean}|null>(null);
  const retryButton=useRef<HTMLButtonElement>(null);
  const { busy, run } = useAction();
  const [checking,setChecking]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const locked=useRef(false);
  const heading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    const retry=retryFocus.current;
    if(!retry)return;
    if(retry.key!==readKey||retry.black!==black){retryFocus.current=null;return;}
    if(list.loading)return;
    retryFocus.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==retry.anchor)return;
    const target=list.error?retryButton.current:list.data?heading.current:null;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest',behavior:'instant'});
  },[readKey,black,list.loading,list.error,list.data]);
  const rows = (list.data??[]).filter(p => black ? p.pref === 'hide' : p.pref !== 'hide');
  const set = async (id: string, pref: string | null, msg: string) => {
    if(locked.current)return;
    locked.current=true;setChecking(true);setUncertain(false);
    heading.current?.focus({preventScroll:true});
    try{
      const result=await run(()=>put(`/api/my-performers/${encodeURIComponent(id)}`,{pref}),msg);
      setUncertain(result===undefined);
      await list.reload();
    }finally{locked.current=false;setChecking(false);}
  };
  return (
    <div className="stack">
      <h2 tabIndex={-1} ref={heading} style={{scrollMarginBlock:'84px 76px'}}>{black?'Не предлагать':'Знакомые исполнители'}</h2>
      {checking&&<span role="status" className="note">Проверяем состояние списка…</span>}
      {uncertain&&<p role="status" className="note">Ответ на изменение не подтверждён. Сверьте текущее состояние списка перед новым действием.</p>}
      {!list.data&&(list.error?<div className="stack">
        <p className="note" role="alert">Не удалось загрузить список мастеров.</p>
        <button ref={retryButton} type="button" className="btn ghost small" style={{scrollMarginBlock:'84px 76px'}} onClick={e=>{
          retryFocus.current={anchor:e.currentTarget,key:readKey,black};void list.reload();
        }}>Повторить загрузку мастеров</button>
      </div>:<Loading/>)}
      {list.data&&!rows.length&&<div className="empty">{black?'Список пуст. «Не предлагать» — в карточке мастера во вкладке «Мои мастера».':'Здесь появятся мастера и эвакуаторщики, которые у вас уже были.'}</div>}
      {!black && <span className="note">Мастера, которые уже у вас были. Избранных предлагаем первыми.</span>}
      {rows.map((p: any) => (
        <div key={p.id} className="card" style={{ gap: 8 }}>
          <div className="between">
            <div style={{minWidth:0,flex:"1 1 auto",overflowWrap:"anywhere"}}><b>{p.name ?? 'Исполнитель'}</b><div className="note">{p.kind === 'tow' ? 'Эвакуатор' : 'Мастер'}{p.rating ? ` · ★ ${p.rating.toFixed(1)}` : ''}{p.jobs ? ` · у вас ${p.jobs} раз` : ''}{p.last_at ? ` · последний ${fmtTime(p.last_at)}` : ''}</div></div>
            <span className={`pill ${p.line_status === 'online' ? 'good' : ''}`} style={{flex:"0 0 auto",maxWidth:"42%",whiteSpace:"normal",overflowWrap:"anywhere"}}>{p.line_status === 'online' ? 'на линии' : p.line_status === 'on_job' ? 'на выезде' : 'не на линии'}</span>
          </div>
          {black ? <button className="btn ghost small" disabled={busy||checking} onClick={() => set(p.id, null, 'Снова будем предлагать')}>Убрать из чёрного списка</button> : (
            <>
              <div className="row">
                <button className="chip" disabled={busy||checking} aria-pressed={p.pref === 'fav'} onClick={() => set(p.id, p.pref === 'fav' ? null : 'fav', p.pref === 'fav' ? 'Убрано из избранного' : 'В избранном — предлагаем первым')}>{p.pref === 'fav' ? '★ В избранном' : '☆ В избранное'}</button>
                <button className="chip" disabled={busy||checking} onClick={() => set(p.id, 'hide', 'Больше не предлагаем — он в чёрном списке')}>Не предлагать</button>
              </div>
              {!p.jobs?<button className="btn small" disabled>Нет завершённых выездов</button>:previousCallService(p)?<button type="button" className="btn small known-performer-invite" disabled={checking} onClick={()=>go(`new/${previousCallService(p)}?preferred=${encodeURIComponent(p.id)}`)}>Пригласить снова · {SERVICES[previousCallService(p)!]?.name??previousCallService(p)}</button>:<details>
                <summary>Выбрать услугу для повторного вызова</summary>
                <p className="note">{p.last_service==='consult'?'Последняя услуга — консультация. Выбор конкретного консультанта в телефонной заявке недоступен.':'Предыдущая услуга не определена.'} Выберите нужное направление.</p>
                <div className="row">{['electric','air','autonomy','tyre','diag','hydraulics'].map(service=><a key={service} className="chip" href={`#/new/${service}?preferred=${encodeURIComponent(p.id)}`}>{SERVICES[service]?.name??service}</a>)}</div>
                <a className="btn ghost small" href="#/new/consult">Консультация без выбора мастера</a>
              </details>}
            </>
          )}
        </div>
      ))}
    </div>
  );
}

type PerformerOrderView='active'|'history';
type PerformerOrderReturn={userId:string;view:PerformerOrderView;page:number;query:string;href:string;keyboard:boolean};
const performerOrderHistoryKey='traksosPerformerOrderReturn20261213';
const validPerformerOrderQuery=(value:string)=>value===''||(/^[0-9]{1,10}$/.test(value)&&Number(value)>0&&Number(value)<=2147483647);
function readPerformerOrderReturn(userId:string):PerformerOrderReturn|null{
  const x=history.state?.[performerOrderHistoryKey];
  return location.hash==='#/work/jobs'&&userId!=='guest'&&x?.userId===userId&&
    (x.view==='active'||x.view==='history')&&Number.isSafeInteger(x.page)&&x.page>=1&&x.page<=100000&&
    typeof x.query==='string'&&validPerformerOrderQuery(x.query)&&typeof x.href==='string'&&
    /^#\/order\/[^/?#]+$/.test(x.href)&&typeof x.keyboard==='boolean'?x:null;
}
function PerformerOrderPages({userId}:{userId:string}) {
  const [returned]=useState(()=>readPerformerOrderReturn(userId));
  const [view,setView]=useState<PerformerOrderView>(returned?.view??'active');
  const [page,setPage]=useState(returned?.page??1);
  const [input,setInput]=useState(returned?.query??'');
  const [query,setQuery]=useState(returned?.query??'');
  const host=useRef<HTMLElement>(null);
  const restored=useRef(false);
  const valid=validPerformerOrderQuery(input.trim());
  const params=new URLSearchParams({view,page:String(page),q:query});
  const path='/api/performer/orders/page?'+params;
  const list=usePrivateRead<{items:any[];page:number;pageSize:number;hasNext:boolean}>(async()=>{
    const result=await get(path);
    if(!result||!Array.isArray(result.items)||result.page!==page||result.pageSize!==30||
      result.items.length>30||typeof result.hasNext!=='boolean')throw new Error('Некорректный ответ списка заявок');
    return result;
  },'performer-orders:'+userId+':'+path,e=>e.type==='order'||(e.type==='connection_restored'&&e.reconnected===true));
  useLayoutEffect(()=>{
    if(restored.current||!returned)return;
    if(returned.view!==view||returned.page!==page||returned.query!==query){restored.current=true;return;}
    if(list.loading||!list.data)return;
    restored.current=true;
    if(document.activeElement!==document.body)return;
    const target=Array.from(host.current?.querySelectorAll<HTMLAnchorElement>('[data-performer-order-row]')??[])
      .find(link=>link.getAttribute('href')===returned.href);
    if(returned.keyboard){
      const focus=target??host.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      focus?.focus({preventScroll:true});
      if(focus){focus.scrollIntoView({block:'center',behavior:'instant'});keepQueueControlVisible(focus);}
    }else if(target&&window.scrollY===0)target.scrollIntoView({block:'center',behavior:'instant'});
  },[returned,list.data,list.loading,view,page,query]);
  return <section ref={host} className="stack" aria-label="Заявки исполнителя">
    <div className="grid2" role="group" aria-label="Раздел заявок">
      {(['active','history'] as const).map(v=><button type="button" className="seg" key={v}
        aria-pressed={view===v} onClick={()=>{setView(v);setPage(1);}}>{v==='active'?'Активные':'История'}</button>)}
    </div>
    <form className="stack" onSubmit={e=>{e.preventDefault();if(valid){setQuery(input.trim());setPage(1);}}}>
      <label className="stack" style={{gap:4}}><span className="label">Поиск по номеру в выбранном разделе</span>
        <input inputMode="numeric" value={input} onChange={e=>setInput(e.target.value)} placeholder="Номер заявки" maxLength={10} aria-invalid={!valid}/>
      </label>
      {!valid&&<span className="err">Введите корректный номер заявки.</span>}
      <div className="note stack" role="status" style={{gap:2}}>
        <span>{query?'Применённый поиск: №'+query:'Применённый поиск: все номера'}</span>
        {input.trim()!==query&&<span>Поиск изменён. Нажмите «Найти», чтобы обновить список.</span>}
      </div>
      <div className="row" style={{flexWrap:'wrap'}}>
        <button type="submit" className="btn small" disabled={!valid}>Найти</button>
        {(input!==''||query!=='')&&<button type="button" className="btn ghost small" onClick={()=>{setInput('');setQuery('');setPage(1);}}>Сбросить</button>}
      </div>
    </form>
    {list.error?<div className="card stack" role="alert"><b>Не удалось загрузить заявки</b>
      <button type="button" className="btn ghost small" onClick={()=>{void list.reload();}}>Повторить загрузку заявок</button></div>
      :!list.data?<Loading/>:list.data.items.length===0?<div className="empty">{query?'В этом разделе заявка с таким номером не найдена.':view==='active'?'Активных заявок сейчас нет.':'На этой странице нет завершённых заявок.'}</div>
      :<div className="rows">{list.data.items.map(o=><a key={o.id} href={`#/order/${o.id}`} className="list-item"
        data-performer-order-row onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>{
          if(userId==='guest'||e.button!==0||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.defaultPrevented)return;
          const state:PerformerOrderReturn={userId,view,page,query,href:e.currentTarget.getAttribute('href')??'',keyboard:e.detail===0};
          try{history.replaceState({...history.state,[performerOrderHistoryKey]:state},'');}catch{/* returning remains possible */}
        }}>
        <div className="stack" style={{gap:2}}><b>№{o.number} · {SERVICES[o.service]?.name??o.service}{o.is_sos?' · SOS':''}</b>
          <span className="note">{fmtTime(o.created_at)} · {o.address??o.estimate?.zoneName}</span></div>
        <span className={`pill ${STATUS[o.status]?.tone??''}`}>{o.unilateral_status==='disputed'?'Разбирательство':o.unilateral_status==='pending_client'?'На подтверждении':STATUS[o.status]?.name??o.status}</span>
      </a>)}</div>}
    <div className="row" style={{flexWrap:'wrap',alignItems:'center'}}>
      <button type="button" className="btn ghost small" disabled={page===1||list.loading} onClick={()=>setPage(p=>Math.max(1,p-1))}>Назад</button>
      <span className="note" aria-live="polite">Страница {page}</span>
      <button type="button" className="btn ghost small" disabled={!list.data?.hasNext||list.loading||page>=100000} onClick={()=>setPage(p=>p+1)}>Далее</button>
    </div>
  </section>;
}

function HistoryTabs({ tab, setTab }: { tab: string; setTab: (t: any) => void }) {
  return (
    <div className="grid3" role="tablist">
      <button className="seg" aria-pressed={tab === 'list'} onClick={() => setTab('list')}>Все заявки</button>
      <button className="seg" aria-pressed={tab === 'cars'} onClick={() => setTab('cars')}>По машинам</button>
      <button className="seg" aria-pressed={tab === 'black'} onClick={() => setTab('black')}>Чёрный список</button>
    </div>
  );
}

function PerformerBlacklist() {
  const {me}=useMe();
  const list=usePrivateRead<any[]>(()=>get('/api/performer/blacklist'),
    'performer-blacklist:'+(me?.id??'guest'));
  const { busy, run } = useAction();
  if(!list.data)return <div className="stack"><Loading error={list.error}/>
    {list.error&&<button type="button" className="btn ghost small"
      onClick={()=>{void list.reload();}}>Повторить загрузку чёрного списка</button>}</div>;
  return (
    <div className="stack">
      {!list.data.length ? <div className="empty">Список пуст</div> : list.data.map((b: any) => (
        <div key={b.client_id} className="card" style={{ gap: 6 }}>
          <div className="between"><b>{b.company_name ?? b.name ?? 'Клиент'}</b><span className="note">{fmtTime(b.created_at)}</span></div>
          {b.reason && <span className="note">Причина: {b.reason}</span>}
          <button className="btn ghost small" disabled={busy} onClick={async () => { if (await run(() => del(`/api/performer/blacklist/${b.client_id}`), 'Убрано — заявки клиента снова будут приходить')) list.reload(); }}>Убрать из чёрного списка</button>
        </div>
      ))}
      <span className="note">Заявки от них к вам не приходят. Добавить — в заявке, вкладка «Клиент и машина». Причину видите только вы и модератор.</span>
    </div>
  );
}

// Гараж ---------------------------------------------------------------------

export function Garage({focusVehicleId}:{focusVehicleId?:string}={}) {
  const {me}=useMe();
  return <GarageForAccount key={JSON.stringify([me?.id??'guest',getSessionEpoch()])} focusVehicleId={focusVehicleId}
    userId={me?.id??'guest'}/>;
}
function decodeGarageVehicles(value:unknown){
  const validOptional=(value:unknown)=>value==null||typeof value==='string';
  if(!Array.isArray(value)||!value.every(row=>row&&typeof row.id==='string'&&typeof row.brand==='string'
    &&validOptional(row.model)&&validOptional(row.plate)&&validOptional(row.trailer_plate)
    &&(row.year==null||typeof row.year==='number'&&Number.isFinite(row.year))))
    throw new Error('Получен неполный список транспорта');
  return value;
}
function decodeGarageServiceSummary(value:unknown){
  const validOptional=(value:unknown)=>value==null||typeof value==='string';
  if(!Array.isArray(value)||!value.every(row=>row&&typeof row.id==='string'&&typeof row.kind==='string'
    &&(row.kind!=='insurance'||(typeof row.vehicle_id==='string'&&typeof row.status==='string'
      &&validOptional(row.insurance_stage)&&validOptional(row.brand)&&validOptional(row.model)&&validOptional(row.plate)))))
    throw new Error('Получена неполная страховая сводка');
  return value;
}

function GarageForAccount({focusVehicleId,userId}:{
  focusVehicleId?:string;userId:string;
}) {
  const {me}=useMe();
  const list=usePrivateRead<any[]>(async()=>decodeGarageVehicles(await get('/api/vehicles')),'garage:'+userId,
    e=>e.type==='connection_restored'&&e.reconnected===true,true);
  const { busy, run } = useAction();
  const [form, setForm] = useState({ brand: '', model: '', year: '', plate: '', trailerPlate: '', vin: '' });
  const addLock=useRef(false);
  const addAttempt=useRef<{requestId:string;payload:GarageCreatePayload}|null>(null);
  const [storedAdd,setStoredAdd]=useState(()=>readGaragePending(userId));
  const [adding,setAdding]=useState(false),[addPending,setAddPending]=useState(false),[addNotice,setAddNotice]=useState('');
  const [receiptMissing,setReceiptMissing]=useState(false);

  const driverAssignment=useGarageDriverAssignment(list.reload);
  const isDriver = !!me?.owner_id;
  const canAssignGarageDriver=!!me&&!isDriver&&me.roles.includes('client')&&!me.roles.includes('driver');
  const [serviceHistoryVersion, setServiceHistoryVersion] = useState(0);
  const [detailsReceipt,setDetailsReceipt]=useState<{id:string;text:string}|null>(null);
  const [vehicleQuery, setVehicleQuery] = useState('');
  const garageSearch=useRef<HTMLInputElement>(null);
  const garageEmpty=useRef<HTMLElement>(null);
  const unavailableTitle=useRef<HTMLElement>(null);
  const garageRetrySource=useRef<HTMLButtonElement|null>(null);
  const garageRetryLock=useRef(false);
  const [garageRetrying,setGarageRetrying]=useState(false);
  function focusGarageControl(target:HTMLElement|null){
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest',behavior:'instant'});
    if(target)keepQueueControlVisible(target);
  }
  useEffect(()=>{
    const cancel=(e:FocusEvent)=>{
      if(garageRetrySource.current&&e.target!==garageRetrySource.current&&e.target!==document.body)garageRetrySource.current=null;
    };
    document.addEventListener('focusin',cancel);
    return ()=>document.removeEventListener('focusin',cancel);
  },[]);

  const focusTrailerId=focusVehicleId?.startsWith('trailer-')?focusVehicleId.slice(8):undefined;
  const detailsExitGuard=useRef<(() => boolean)|null>(null);
  const [expandedVehicleId, setExpandedVehicleId] = useState<string|null>(focusTrailerId?null:focusVehicleId ?? null);
  const focusedTruck=useRef<string|null>(null);
  const pendingGarageFocus=useRef<string|null>(null);
  useEffect(()=>{
    const id=pendingGarageFocus.current;
    if(!id||expandedVehicleId!==id||vehicleQuery||!list.data?.some(v=>v.id===id))return;
    const frame=requestAnimationFrame(()=>{
      const heading=document.getElementById('garage-vehicle-heading-'+id);
      if(heading){pendingGarageFocus.current=null;heading.focus({preventScroll:true});heading.scrollIntoView({block:'start',behavior:'auto'});}
    });
    return ()=>cancelAnimationFrame(frame);
  },[expandedVehicleId,vehicleQuery,list.data]);
  useEffect(() => {
    if (focusVehicleId && !focusTrailerId) { setVehicleQuery(''); setExpandedVehicleId(focusVehicleId); }
    focusedTruck.current=null;
  }, [focusVehicleId,focusTrailerId]);
  useEffect(()=>{
    if(!focusVehicleId||focusTrailerId||focusedTruck.current===focusVehicleId||
      !list.data?.some(v=>v.id===focusVehicleId))return;
    const frame=requestAnimationFrame(()=>{
      const card=document.getElementById('garage-vehicle-'+focusVehicleId);
      if(card){focusedTruck.current=focusVehicleId;card.scrollIntoView({block:'start',behavior:'auto'});}
    });
    return ()=>cancelAnimationFrame(frame);
  },[focusVehicleId,focusTrailerId,list.data]);
  const trucks = list.data ?? [];
  const unavailableTruck=!!focusVehicleId&&!focusTrailerId&&!list.loading&&!list.error&&!!list.data&&!trucks.some(v=>v.id===focusVehicleId);
  useLayoutEffect(()=>{
    const source=garageRetrySource.current;
    if(!source)return;
    if(list.loading||garageRetrying){if(document.activeElement===source)keepQueueControlVisible(source);return;}
    garageRetrySource.current=null;
    if(!list.data||document.activeElement!==document.body&&document.activeElement!==source)return;
    const exact=focusVehicleId&&!focusTrailerId&&!unavailableTruck?
      document.getElementById('garage-vehicle-heading-'+focusVehicleId):null;
    focusGarageControl(unavailableTruck?unavailableTitle.current:exact??garageSearch.current??garageEmpty.current);
  },[list.data,list.loading,garageRetrying,focusVehicleId,focusTrailerId,unavailableTruck]);

  // One account-scoped summary preserves active insurance visibility without
  // mounting each vehicle's private service history in a large garage.
  const multipleTrucks=trucks.length>1;
  const garageServices=usePrivateRead<any[]>(async()=>multipleTrucks?decodeGarageServiceSummary(await get('/api/vehicle-service-requests')):[],
    'garage-active-services:'+userId+':'+multipleTrucks+':'+serviceHistoryVersion,
    e=>e.type==='vehicle_service'||(e.type==='connection_restored'&&e.reconnected===true));
  const garageInsurance=(garageServices.data??[]).filter(r=>r.kind==='insurance'&&isOpenInsuranceRequest(r.status));
  const insuranceReadLock=useRef(false),insuranceReadSource=useRef<HTMLButtonElement|null>(null);
  const insuranceReadHeading=useRef<HTMLHeadingElement>(null);
  const [insuranceReading,setInsuranceReading]=useState(false),[insuranceReadRequested,setInsuranceReadRequested]=useState(false);
  useEffect(()=>{
    const respectFocus=(event:FocusEvent)=>{
      if(event.target!==insuranceReadSource.current&&event.target!==document.body)insuranceReadSource.current=null;
    };
    document.addEventListener('focusin',respectFocus);
    return ()=>document.removeEventListener('focusin',respectFocus);
  },[]);
  useLayoutEffect(()=>{
    const source=insuranceReadSource.current;
    if(!source)return;
    if(!multipleTrucks){insuranceReadSource.current=null;return;}
    if(insuranceReading||garageServices.loading){keepQueueControlVisible(source);return;}
    insuranceReadSource.current=null;
    if(document.activeElement!==source&&document.activeElement!==document.body)return;
    if(garageServices.data){
      const heading=insuranceReadHeading.current;
      heading?.focus({preventScroll:true});
      if(heading){heading.scrollIntoView({block:'center',behavior:'instant'});keepQueueControlVisible(heading);}
    }else if(garageServices.error)keepQueueControlVisible(source);
  },[multipleTrucks,insuranceReading,garageServices.loading,garageServices.data,garageServices.error]);
  const normalized = (value: unknown) => String(value ?? '').toLocaleLowerCase('ru-RU').replace(/[\s-]+/g, '');
  const matchesTruck=(v:any,value:string)=>{
    const q=normalized(value);
    if(!q||normalized([v.brand,v.model,v.year,v.plate,v.trailer_plate].join(' ')).includes(q))return true;
    // Only a complete valid plate can use Latin/Cyrillic equivalence;
    // ordinary brand/model/year/partial text matching remains unchanged.
    const plate=vehiclePlateSearchKey(value);
    return plate!==null&&[v.plate,v.trailer_plate].some(p=>vehiclePlateSearchKey(p)===plate);
  };
  const visibleTrucks=trucks.filter(v=>matchesTruck(v,vehicleQuery));
  function changeVehicleQuery(value:string){
    const active=visibleTrucks.find(v=>(trucks.length===1&&!unavailableTruck)||v.id===expandedVehicleId);
    if(active&&!matchesTruck(active,value)&&detailsExitGuard.current?.()===false)return;
    setVehicleQuery(value);
  }
  const validPlates=form.plate.length<=15&&form.trailerPlate.length<=15;
  const validCreateVin=!form.vin.trim()||/^[A-HJ-NPR-Z0-9]{17}$/.test(form.vin.trim().toUpperCase());
  const scrollToSection = (id:string,keyboard:boolean,block:ScrollLogicalPosition='start') => {
    const section=document.getElementById(id);
    if(!section)return;
    if(!keyboard){
      section.scrollIntoView({block,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      return;
    }
    const heading=section.querySelector<HTMLElement>('[data-garage-jump-heading], h2')??section;
    if(!heading.hasAttribute('tabindex'))heading.setAttribute('tabindex','-1');
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'center',behavior:'instant'});
    keepQueueControlVisible(heading);
  };
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible' && navigator.onLine) setServiceHistoryVersion(v => v + 1); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => { document.removeEventListener('visibilitychange', refresh); window.removeEventListener('online', refresh); };
  }, []);

  function finishAdd(id:string,notice:string,resetForm:boolean){
    clearGaragePending(userId,id);addAttempt.current=null;setStoredAdd(null);
    setAddPending(false);setReceiptMissing(false);setAddNotice(notice);
    if(resetForm)setForm({brand:'',model:'',year:'',plate:'',trailerPlate:'',vin:''});
    void list.reload();
  }
  async function checkAddReceipt(){
    const id=storedAdd?.requestId??addAttempt.current?.requestId;
    if(!id||busy||addLock.current)return;
    const token=getToken(),epoch=getSessionEpoch();
    const current=()=>getToken()===token&&getSessionEpoch()===epoch;
    addLock.current=true;setAdding(true);setReceiptMissing(false);setAddNotice('Проверяем квитанцию…');
    try{
      const data=await get<{state:string;vehicleId?:string}>('/api/vehicles/create-receipts/'+encodeURIComponent(id));
      if(!current())return;
      if(data?.state==='saved'&&typeof data.vehicleId==='string'&&data.vehicleId){
        finishAdd(id,'Сохранение подтверждено. Машина в гараже.',true);
      }else if(data?.state==='removed'){
        finishAdd(id,'Машина этой попытки удалена. Она не будет добавлена повторно.',true);
      }else if(data?.state==='missing'){
        setReceiptMissing(true);setAddNotice('Квитанции пока нет. Для повтора введите прежние данные машины полностью.');
      }else throw new Error('Не удалось проверить результат');
    }catch{if(current())setAddNotice('Не удалось проверить квитанцию. Попробуйте проверить ещё раз.');}
    finally{addLock.current=false;if(current())setAdding(false);}
  }
  async function add() {
    if(!validPlates||!validCreateVin||busy||addLock.current||!form.brand||storedAdd&&!receiptMissing)return;
    const token=getToken(),epoch=getSessionEpoch();
    const current=()=>getToken()===token&&getSessionEpoch()===epoch;
    const payload={brand:form.brand,model:form.model||undefined,year:form.year?Number(form.year):undefined,plate:form.plate||undefined,trailerPlate:form.trailerPlate||undefined,vin:form.vin.trim().toUpperCase()||undefined};
    addLock.current=true;setAdding(true);
    let id=storedAdd?.requestId??addAttempt.current?.requestId;
    let pending=storedAdd;
    try{
      if(!id){
        const bytes=crypto.getRandomValues(new Uint8Array(16));
        bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
        const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
        id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
      }
      if(storedAdd){
        if(await garageIntentHash(id,payload)!==storedAdd.fingerprint){
          if(current())setAddNotice('Для повтора укажите прежние данные машины. Изменённые данные не отправлены.');
          return;
        }
      }else if(!addAttempt.current){
        // Never put VIN, registration marks or vehicle details in browser storage.
        // Old WebViews without secure storage keep the prior mounted-page retry.
        try{
          const next={requestId:id,fingerprint:await garageIntentHash(id,payload)};
          if(!current())return;
          keepGaragePending(userId,next);pending=next;setStoredAdd(next);
        }catch{/* no durable recovery; the existing in-page key still applies */}
      }
      if(!current())return;
      const attempt=addAttempt.current??{requestId:id,payload};
      addAttempt.current=attempt;setAddPending(true);setReceiptMissing(false);setAddNotice('Сохраняем машину…');
      const result=await post('/api/vehicles',{...attempt.payload,requestId:attempt.requestId});
      if(!current())return;
      if(!result||typeof result.id!=='string')throw new Error('Invalid vehicle receipt');
      finishAdd(attempt.requestId,'Машина добавлена.',true);
    }catch(error){
      if(!current())return;
      if(id&&error instanceof ApiError&&error.status===400&&!storedAdd){
        finishAdd(id,error.message,false);
      }else if(id&&error instanceof ApiError&&['vehicle_request_removed','vehicle_request_changed'].includes(error.code)){
        finishAdd(id,error.code==='vehicle_request_removed'?'Машина этой попытки больше недоступна.':'Данные попытки не совпали. Проверьте гараж перед новой отправкой.',true);
      }else if(pending)setAddNotice('Результат не подтверждён. Сначала проверьте квитанцию, не добавляйте машину заново.');
      else setAddNotice('Результат не подтверждён. Повтор той же попытки не создаст вторую машину. Не закрывайте и не обновляйте страницу до проверки.');
    }finally{addLock.current=false;if(current())setAdding(false);}
  }

  return (
    <main className="client-garage-page">
      <div className="client-section-hero client-section-hero-garage">
        <h1>Мой гараж</h1>
        <div className="sub">Машина сохраняется один раз и выбирается одним нажатием во всех заявках.</div>
      </div>
      {list.loading&&list.data!==null&&<p className="note" role="status">Сверяем список машин с сервером. Пока показаны данные последней успешной загрузки.</p>}
      {unavailableTruck&&<section className="card stack" role="status">
        <b ref={unavailableTitle} tabIndex={-1}>Машина по этой ссылке недоступна</b>
        <span className="note">Она не найдена в вашем гараже. Можно вернуться к списку и выбрать другую.</span>
        <a className="btn ghost small" href="#/garage">К списку машин</a>
      </section>}
      {multipleTrucks&&(garageServices.error||insuranceReading)&&<section className="card stack" aria-label="Повтор страховой сводки">
        {garageServices.error?<b role="alert">Не удалось загрузить активные страховые заявки</b>:<p role="status">Загружаем страховые заявки…</p>}
        <button type="button" className="btn ghost small" aria-disabled={insuranceReading}
          onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>{
            if(insuranceReadLock.current||garageServices.loading)return;
            insuranceReadLock.current=true;
            insuranceReadSource.current=e.detail===0&&document.activeElement===e.currentTarget?e.currentTarget:null;
            setInsuranceReading(true);setInsuranceReadRequested(true);
            void garageServices.reload().finally(()=>{insuranceReadLock.current=false;setInsuranceReading(false);});
          }}>Повторить загрузку страховых заявок</button>
      </section>}
      {multipleTrucks&&!insuranceReading&&!!garageServices.data&&(garageInsurance.length>0||insuranceReadRequested)&&<section className="insurance-garage-active stack" aria-label="Активные страховые заявки">
        <h2 tabIndex={-1} ref={insuranceReadHeading}>Активные страховые заявки</h2>
        {!garageInsurance.length&&<p role="status" className="note">Активных страховых заявок нет.</p>}
        {garageInsurance.map(r=>{
          const state=insurancePresentation(r.insurance_stage,r.status);
          const vehicle=trucks.find(v=>v.id===r.vehicle_id);
          return <article className={'insurance-garage-live tone-'+state.tone} key={r.id}>
            <span className="insurance-step-title">{[r.brand??vehicle?.brand,r.model??vehicle?.model,r.plate??vehicle?.plate].filter(Boolean).join(' · ')||'Активная страховка'}</span>
            <strong>{state.label}</strong><p>{state.next}</p>
            {r.insurance_stage?<a className="btn small insurance-garage-offers-action" onFocus={e=>keepQueueControlVisible(e.currentTarget)} href={'#/insurance/request/'+encodeURIComponent(r.id)}>Открыть заявку и предложения →</a>
              :vehicle?<button className="btn ghost small" type="button" onClick={()=>{pendingGarageFocus.current=vehicle.id;setVehicleQuery('');setExpandedVehicleId(vehicle.id);const heading=document.getElementById('garage-vehicle-heading-'+vehicle.id);if(heading){pendingGarageFocus.current=null;heading.focus({preventScroll:true});heading.scrollIntoView({block:'start',behavior:'auto'});}}}>Открыть машину</button>:null}
          </article>;
        })}
      </section>}
      {list.data && trucks.length > 0 && <section className="card flat stack" aria-label="Поиск транспорта">
        <label className="stack" style={{gap:4}}><span className="label">Найти машину</span>
          <input ref={garageSearch} className="field" type="search" value={vehicleQuery} onChange={e=>changeVehicleQuery(e.target.value)} placeholder="Марка, модель, год или госномер" />
        </label>
        <div className="row" style={{flexWrap:'wrap',gap:8}}>
          {!isDriver && <button type="button" className="btn ghost small" onClick={e=>scrollToSection('garage-add-form',e.detail===0)}>Добавить машину</button>}
          {(isDriver || me?.roles.includes('client')) && <button type="button" className="btn ghost small" onClick={e=>scrollToSection('garage-trailers-section',e.detail===0)}>Прицепы</button>}
          {vehicleQuery && <button type="button" className="btn ghost small" onClick={e=>{setVehicleQuery('');if(e.detail===0)focusGarageControl(garageSearch.current);}}>Сбросить поиск</button>}
        </div>
        <span className="note" role="status">Показано машин: {visibleTrucks.length} из {trucks.length}</span>
      </section>}
      {!isDriver && (
        <button className="linkrow" onClick={() => go('fleet')}>
          <span><b>Мой парк</b><small>водители и лимиты, QR-наклейки, подтверждение заказов, ЭДО</small></span><span aria-hidden="true">›</span>
        </button>
      )}
      {list.data?.length===0 && <section className="tr-approved-garage-compact" aria-label="Транспорт пока не добавлен" role="status" ref={garageEmpty} tabIndex={-1}>
        <span className="tr-approved-garage-compact-symbol" aria-hidden="true">▤</span>
        <div className="tr-approved-garage-compact-copy">
          <strong>{isDriver?'Транспорт ещё не назначен':'Ваш автопарк пока пуст'}</strong>
          <p>{isDriver?'Когда владелец закрепит за вами машину, она появится здесь.':'Добавьте первый грузовик или прицеп — здесь появятся его карточка, документы и история.'}</p>
        </div>
        {!isDriver && <button type="button" className="tr-approved-garage-compact-link" onClick={e=>scrollToSection('garage-add-form',e.detail===0,'center')}>Добавить машину <span aria-hidden="true">↗</span></button>}
      </section>}
      {canAssignGarageDriver&&driverAssignment.receipt&&<p ref={driverAssignment.receiptRef} tabIndex={-1} role="status">{driverAssignment.receipt}</p>}
      {canAssignGarageDriver&&driverAssignment.locked&&driverAssignment.draft&&list.data&&(
        !trucks.some(v=>v.id===driverAssignment.draft?.id)
          ? driverAssignment.editor(driverAssignment.draft.id,'Машина отсутствует в текущем списке')
          : (trucks.length>1&&expandedVehicleId!==driverAssignment.draft.id)||!visibleTrucks.some(v=>v.id===driverAssignment.draft?.id)
            ? <button type="button" className="btn ghost small" onClick={()=>{setVehicleQuery('');setExpandedVehicleId(driverAssignment.draft?.id??null);}}>Вернуться к текущему назначению водителя</button>
            : null)}

      {!list.data ? <div className="stack">
        {list.error?<p className="note" role="alert">Не удалось загрузить список машин.</p>:<Loading/>}
        {(list.error||garageRetrying)&&<button type="button" className="btn ghost small"
          aria-disabled={garageRetrying} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>{
            if(garageRetryLock.current)return;
            garageRetryLock.current=true;
            garageRetrySource.current=e.detail===0?e.currentTarget:null;
            setGarageRetrying(true);
            void list.reload().finally(()=>{garageRetryLock.current=false;setGarageRetrying(false);});
          }}>{garageRetrying?'Транспорт загружается…':'Повторить загрузку транспорта'}</button>}</div>
        : visibleTrucks.map((v: any) => {
        const collapsible=trucks.length>1||unavailableTruck;
        const expanded=!collapsible||expandedVehicleId===v.id;
        return <div key={v.id} id={`garage-vehicle-${v.id}`} className="card">
          {collapsible && <button type="button" className="linkrow" aria-expanded={expanded}
            onClick={e=>{if(detailsExitGuard.current?.()===false)return;setExpandedVehicleId(expanded?null:v.id);driverAssignment.toggleVehicleDetails(v.id,expanded,e.currentTarget);}}>
            <span><b>{v.brand} {v.model ?? ''}{v.year ? `, ${v.year}` : ''}</b><small>{v.plate || 'без номера'}{v.trailer_plate ? ` · Прицеп ${v.trailer_plate}` : ''} · Машина {trucks.findIndex(t=>t.id===v.id)+1} в списке</small></span>
            <span>{expanded?'Свернуть':'Открыть'}</span>
          </button>}
          {expanded && <>
          <VehiclePhotoLink brand={v.brand} model={v.model} year={v.year} plate={v.plate} href={`#/garage/${v.id}`}/>
          <div className="between"><b id={'garage-vehicle-heading-'+v.id} tabIndex={-1}>{v.brand} {v.model ?? ''}{v.year ? `, ${v.year}` : ''}</b><span className="pill">{v.plate ?? 'без номера'}</span></div>
          {v.trailer_plate && <span className="note">Прицеп {v.trailer_plate}</span>}
          {v.fixed_at && <span className="pill good" style={{ alignSelf: 'flex-start' }}>уточнено мастером · {fmtTime(v.fixed_at)}</span>}
          <div className="row" style={{gap:8, flexWrap:'wrap'}}>
            <a className="btn ghost small" href={`#/shop?vehicleId=${encodeURIComponent(v.id)}`}>Запчасти для этой машины · доступность каталога</a>
            <a className="btn ghost small" href={`#/shop/history/${v.id}`}>История покупок</a>
          </div>
          {!isDriver&&detailsReceipt?.id===v.id&&<p role="status">{detailsReceipt.text}</p>}
          <VehicleExtendedDetails vehicle={v} isDriver={isDriver} exitGuard={detailsExitGuard} initialOpen={focusVehicleId===v.id&&new URLSearchParams(location.hash.split('?')[1]??'').get('section')==='details'} onSaved={receipt=>{setDetailsReceipt(receipt?{id:v.id,text:receipt}:null);void list.reload();}} />
          <VehicleServiceApplication vehicleId={v.id} onCreated={() => setServiceHistoryVersion(v => v + 1)} />
          <VehicleServiceHistory id={v.id} isDriver={isDriver} garageChecking={list.loading} refreshVersion={serviceHistoryVersion} hideActivePreview={multipleTrucks&&!garageServices.error&&!garageServices.loading} />
          <VehicleHistory id={v.id} initialOpen={focusVehicleId===v.id} />
          <a className="btn ghost small" href={'#/mini-diagnostic/'+encodeURIComponent(v.id)}>Мои диагностики этой машины</a>

          {canAssignGarageDriver && (driverAssignment.draft?.id===v.id
            ? driverAssignment.editor(v.id,[v.brand,v.model,v.plate].filter(Boolean).join(' · '))
            : <div className="row">
              {driverAssignment.entry(v.id,!!v.driver_id,busy||list.loading)}
              {v.driver_id && <button className="btn ghost small" disabled={busy||driverAssignment.locked||list.loading} onClick={async () => { if (await run(() => post(`/api/vehicles/${v.id}/driver`, { phone: null }), 'Доступ водителя закрыт')) list.reload(); }}>Убрать водителя</button>}
              <button className="btn bad small" disabled={driverAssignment.locked||list.loading} onClick={async () => { if (confirmDelete() && await run(() => del(`/api/vehicles/${v.id}`))) list.reload(); }}>Удалить</button>
            </div>)}
          </>}
        </div>;
      })}
      {list.data && trucks.length > 0 && visibleTrucks.length === 0 && <p className="note" role="status">Машины по этому запросу не найдены.</p>}
      {(isDriver || me?.roles.includes('client')) && <div id="garage-trailers-section" onFocus={e=>keepQueueControlVisible(e.target)}><GarageTrailers trucks={trucks} readOnly={isDriver||!!me?.roles.includes('driver')} focusTrailerId={focusTrailerId} /></div>}

      {!isDriver && (
        <form id="garage-add-form" className="card" onFocus={e=>keepQueueControlVisible(e.target)} onSubmit={(e) => { e.preventDefault(); add(); }}>
          <b role="heading" aria-level={2} tabIndex={-1} data-garage-jump-heading>Добавить машину</b>
          <fieldset disabled={adding||(storedAdd?!receiptMissing:addPending)} style={{border:0,padding:0,margin:0,minWidth:0}} className="stack">
          <VehicleFields value={{ brand: form.brand, model: form.model, year: form.year }} onChange={(v) => setForm({ ...form, ...v })} />
          <div className="grid2">
            <label className="stack">
              <span id="garage-registration-truck-label" className="label">Госномер тягача</span>
              <input className="field" placeholder="Госномер тягача" value={form.plate}
                aria-labelledby="garage-registration-truck-label" aria-invalid={form.plate.length>15} aria-describedby={form.plate.length>15?'garage-registration-limit garage-registration-truck-error':'garage-registration-limit'}
                onChange={(e) => setForm({ ...form, plate: e.target.value })} />
              {form.plate.length>15&&<span id="garage-registration-truck-error" role="alert" className="err">В госномере тягача больше 15 символов.</span>}
            </label>
            <label className="stack">
              <span id="garage-registration-trailer-label" className="label">Госномер прицепа</span>
              <input className="field" placeholder="Прицеп" value={form.trailerPlate}
                aria-labelledby="garage-registration-trailer-label" aria-invalid={form.trailerPlate.length>15} aria-describedby={form.trailerPlate.length>15?'garage-registration-limit garage-registration-trailer-error':'garage-registration-limit'}
                onChange={(e) => setForm({ ...form, trailerPlate: e.target.value })} />
              {form.trailerPlate.length>15&&<span id="garage-registration-trailer-error" role="alert" className="err">В госномере прицепа больше 15 символов.</span>}
            </label>
          </div>
          <span id="garage-registration-limit" className="note">Госномер тягача и прицепа — не более 15 символов каждый.</span>
          <label className="stack">
            <span id="garage-create-vin-label" className="label">VIN (необязательно)</span>
            <input className="field" value={form.vin} autoComplete="off" spellCheck={false} autoCapitalize="characters"
              aria-labelledby="garage-create-vin-label" aria-invalid={!validCreateVin} aria-describedby="garage-create-vin-hint"
              onChange={e=>setForm({...form,vin:e.target.value.toUpperCase()})}/>
            <span id="garage-create-vin-hint" className={validCreateVin?'note':'err'} role={!validCreateVin?'alert':undefined}>
              {validCreateVin?'VIN помогает сверять запчасти. Можно добавить позже.':'Проверьте VIN: 17 символов, буквы I, O, Q не используются'}
            </span>
          </label>
          </fieldset>
          <span className="note">Год влияет на подбор мастера: у разных поколений своя электрика.</span>
          {(addNotice||storedAdd)&&<p role="status">{addNotice||'Есть незавершённая попытка. Проверьте квитанцию перед новой отправкой.'}</p>}
          {storedAdd&&<button type="button" className="btn ghost" disabled={busy||adding} onClick={()=>void checkAddReceipt()}>Проверить квитанцию добавления</button>}
          <button className="btn" disabled={busy||adding||!form.brand||!validPlates||!validCreateVin||!!storedAdd&&!receiptMissing}>{adding?'Подождите…':storedAdd?'Повторить ту же попытку':addPending?'Проверить и повторить ту же попытку':'Сохранить'}</button>
        </form>
      )}
    </main>
  );
}

/** More accurate spare-parts matching without making SOS registration onerous. */
function VehicleExtendedDetails({vehicle:v,isDriver,onSaved,initialOpen=false,exitGuard}:{
  vehicle:any;isDriver:boolean;onSaved:(receipt?:string)=>void;initialOpen?:boolean;exitGuard?:{current:(()=>boolean)|null}
}) {
  const [open,setOpen]=useState(initialOpen);
  useEffect(()=>{if(initialOpen)setOpen(true);},[initialOpen,v.id]);
  const [vin,setVin]=useState(v.vin??'');
  const [engine,setEngine]=useState(v.engine??'');
  const [notes,setNotes]=useState(v.configuration_notes??'');
  const [detailsBaseline,setDetailsBaseline]=useState(()=>vehicleDraft(v));
  const [detailsConflict,setDetailsConflict]=useState('');
  const [busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const [notice,setNotice]=useState('');
  const lock=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const pending=useRef<ReturnType<typeof vehicleDelta>|null>(null);
  const dirty=!isDriver&&(vin!==detailsBaseline.vin||engine!==detailsBaseline.engine||notes!==detailsBaseline.configurationNotes);
  function allowClose(){
    if(lock.current||pending.current)return false;
    return !dirty||window.confirm('Сбросить несохранённые характеристики этой машины?');
  }
  useLayoutEffect(()=>{
    if(!exitGuard)return;
    exitGuard.current=allowClose;
    return ()=>{if(exitGuard.current===allowClose)exitGuard.current=null;};
  });
  const labels={vin:'VIN',engine:'двигатель',configurationNotes:'комплектация'};
  type DetailKey=keyof typeof labels;
  const keys=(delta:ReturnType<typeof vehicleDelta>)=>Object.keys(delta) as DetailKey[];
  const actualText=(row:ReturnType<typeof vehicleDraft>,delta:ReturnType<typeof vehicleDelta>)=>
    keys(delta).map(k=>labels[k]+': '+(row[k]||'—')).join('; ');
  async function readVehicle(){
    const rows=await get('/api/vehicles');
    const latest=Array.isArray(rows)?rows.find(row=>row?.id===v.id):null;
    if(!latest||!['vin','engine','configuration_notes'].every(k=>Object.hasOwn(latest,k)&&
      (latest[k]===null||typeof latest[k]==='string')))throw new Error('Машина или её характеристики не подтверждены в гараже.');
    return vehicleDraft(latest);
  }
  async function verify(current:()=>boolean){
    const delta=pending.current;
    if(!delta)return;
    try{
      const latest=await readVehicle();
      if(!current())return;
      pending.current=null;setUncertain(false);
      if(keys(delta).every(k=>latest[k]===(delta[k]??''))){
        setDetailsBaseline(latest);setVin(latest.vin);setEngine(latest.engine);setNotes(latest.configurationNotes);
        setDetailsConflict('');
        onSaved('Сервер подтвердил характеристики: '+actualText(latest,delta));
      }else{
        setNotice('На сервере: '+actualText(latest,delta)+'. Черновик сохранён. Проверьте его перед новой отправкой.');
      }
    }catch{
      if(current())setNotice('Не удалось сверить характеристики. Проверьте сервер без повторной записи.');
    }
  }
  async function save(checkOnly=false){
    if(isDriver||lock.current||(!checkOnly&&pending.current))return;
    if(checkOnly&&!pending.current)return;
    lock.current=true;setBusy(true);
    const token=getToken(),epoch=getSessionEpoch();
    const current=()=>mounted.current&&token===getToken()&&epoch===getSessionEpoch();
    try{
      if(checkOnly){await verify(current);return;}
      const delta=vehicleDelta(detailsBaseline,{vin,engine,configurationNotes:notes});
      if(!keys(delta).length){setDetailsConflict('Нет изменённых характеристик.');return;}
      setDetailsConflict('');setNotice('');
      const latest=await readVehicle();
      if(!current())return;
      const conflicts=vehicleConflicts(detailsBaseline,latest,delta);
      if(conflicts.length){setDetailsConflict('На сервере изменены те же поля: '+conflicts.map(k=>labels[k]).join(', ')+'. Черновик сохранён; перечитайте карточку перед новой правкой.');return;}
      pending.current=delta;setUncertain(true);setNotice('Сверяем характеристики…');
      // Both a successful response and a lost response must be confirmed by a fresh owner read.
      try{await patch('/api/vehicles/'+v.id+'/details',delta);}catch{/* The outcome may be unknown; do not resend. */}
      if(current())await verify(current);
    }catch{
      if(current())setDetailsConflict('Не удалось проверить актуальные характеристики. Запись не отправлена.');
    }finally{lock.current=false;if(current())setBusy(false);}
  }
  async function resetFromServer(){
    if(lock.current||pending.current||!confirm('Перечитать карточку и сбросить черновик характеристик?'))return;
    lock.current=true;setBusy(true);
    const token=getToken(),epoch=getSessionEpoch();
    const current=()=>mounted.current&&token===getToken()&&epoch===getSessionEpoch();
    try{
      const latest=await readVehicle();
      if(!current())return;
      setDetailsBaseline(latest);setVin(latest.vin);setEngine(latest.engine);setNotes(latest.configurationNotes);
      setDetailsConflict('');setNotice('Показаны актуальные характеристики с сервера.');
    }catch{if(current())setDetailsConflict('Не удалось перечитать карточку. Черновик сохранён.');}
    finally{lock.current=false;if(current())setBusy(false);}
  }
  function toggleDetails(){
    if(open&&!allowClose())return;
    if(!isDriver){
      const base=vehicleDraft(v);
      setDetailsBaseline(base);setVin(base.vin);setEngine(base.engine);setNotes(base.configurationNotes);
      setDetailsConflict('');setNotice('');
    }
    setOpen(x=>!x);
  }
  const fields=[v.vin,v.engine,v.configuration_notes].filter((x:any)=>!!String(x??'').trim()).length;
  const validVin=!vin.trim()||/^[A-HJ-NPR-Z0-9]{17}$/.test(vin.trim().toUpperCase());
  return <div className="stack" style={{gap:7}}>
    <button type="button" className="linkrow" disabled={busy||uncertain} onClick={toggleDetails}
      aria-expanded={open} aria-label="Дополнительные данные машины">
      <span><b>Характеристики для точного подбора запчастей</b>
        <small>{fields===3?'Заполнены VIN, двигатель и особенности комплектации'
          : 'Заполнено '+fields+' из 3. Необязательно, но желательно уточнить.'}</small>
      </span><span aria-hidden="true">{open?'˄':'˅'}</span>
    </button>
    {open && <div className="card stack" style={{gap:8}}>
      <span className="note">Уточнение VIN, двигателя и заменённых агрегатов помогает избежать ошибочного подбора. SOS и вызов мастера доступны и без этих данных.</span>
      {isDriver ? <div className="banner warn">
        <b>Ограниченный доступ</b>
        <span className="note">Вы можете посмотреть характеристики закреплённой машины, но изменяет их только владелец автопарка.</span>
        <span className="note">VIN: {v.vin??'не заполнен'} · Двигатель: {v.engine??'не заполнен'}</span>
        {v.configuration_notes&&<span className="note">{v.configuration_notes}</span>}
      </div> : <>
        <label className="stack" style={{gap:3}}>
          <span className="label">VIN (необязательно)</span>
          <input className="field" value={vin} disabled={busy||uncertain} maxLength={17} autoCapitalize="characters"
            onChange={e=>setVin(e.target.value.toUpperCase())}
            placeholder="17 символов — можно оставить пустым"/>
          {!validVin&&<span role="alert" className="note">Проверьте VIN: 17 символов, буквы I, O, Q не используются</span>}
        </label>
        <label className="stack" style={{gap:3}}>
          <span className="label">Фактический двигатель</span>
          <input className="field" maxLength={80} value={engine} disabled={busy||uncertain} onChange={e=>setEngine(e.target.value)}
            placeholder="Например, DCI 11 / D13 / двигатель заменён"/>
        </label>
        <label className="stack" style={{gap:3}}>
          <span className="label">Комплектация и замены</span>
          <textarea className="field" maxLength={500} value={notes} disabled={busy||uncertain} onChange={e=>setNotes(e.target.value)}
            placeholder="Уточнения по коробке, мостам, установленным агрегатам и изменённым деталям"/>
        </label>
        {detailsConflict&&<div className="banner warn" role="alert">{detailsConflict}
          <button type="button" className="btn ghost small" disabled={busy||uncertain} onClick={()=>void resetFromServer()}>Перечитать карточку</button>
        </div>}
        {notice&&<p role="status">{notice}</p>}
        {uncertain&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>void save(true)}>Проверить характеристики без повтора</button>}
        <button type="button" className="btn small" disabled={busy||uncertain||!validVin} onClick={()=>void save()}>Сохранить характеристики</button>
      </>}
    </div>}
  </div>;
}

/** История машины: что и когда делали, комментарий мастера. Свёрнута, раскрывается по нажатию. */
function VehicleHistory({ id,initialOpen=false }: { id: string; initialOpen?:boolean }) {
  const {me}=useMe();
  const readScope=JSON.stringify([me?.id??'guest',getSessionEpoch(),id]);
  return <VehicleHistoryForScope key={readScope} id={id} initialOpen={initialOpen} readScope={readScope}/>;
}
function decodeVehicleHistory(value:unknown,expectedId:string,expectedPage:number){
  const read=value as Record<string,any>|null;
  const text=(v:unknown)=>typeof v==='string';
  const optionalText=(v:unknown)=>v==null||text(v);
  const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v);
  const integer=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v);
  const validDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
  const validRepair=(o:any)=>o&&text(o.id)&&validDate(o.created_at)&&text(o.status)
    &&optionalText(o.service)&&optionalText(o.performer_name)&&optionalText(o.description)&&optionalText(o.result_note)
    &&(o.amount==null||number(o.amount))
    &&(o.consult_hint==null||(Array.isArray(o.consult_hint.hints)&&o.consult_hint.hints.every(text)&&optionalText(o.consult_hint.note)))
    &&(o.lines==null||(Array.isArray(o.lines)&&o.lines.every((l:any)=>l&&text(l.label)&&number(l.amount))));
  const validDiagnostic=(item:any)=>item&&text(item.id)&&text(item.kind)&&validDate(item.at)
    &&text(item.title)&&optionalText(item.subtitle);
  if(!read||!read.summary||!integer(read.summary.total)||read.summary.total<0
    ||(read.summary.isPage!=null&&typeof read.summary.isPage!=='boolean')
    ||(read.summary.spent!=null&&!number(read.summary.spent))
    ||!Array.isArray(read.items)||!read.items.every(validRepair)
    ||(read.diagnostics!=null&&(!Array.isArray(read.diagnostics)||!read.diagnostics.every(validDiagnostic)))
    ||(read.page!=null&&read.page!==expectedPage)
    ||(read.nextPage!=null&&(!integer(read.nextPage)||read.nextPage!==expectedPage+1||read.nextPage>1000))
    ||(read.vehicle?.id!=null&&read.vehicle.id!==expectedId))
    throw new Error('Получен неполный ответ истории машины');
  return read;
}
const vehicleBookingHistoryStatus = new Map([
  ['new','Новый запрос'],['clarify','Сервис уточняет'],['expected','Ожидаем'],
  ['arrived','Машина приехала'],['diagnostics','Диагностика'],['in_work','В работе'],
  ['waiting_part','Ждём запчасть'],['agreeing','Согласуем с клиентом'],['ready','Готова'],
  ['invoiced','Счёт выставлен'],['disputed','Спор по работам'],
]);
function VehicleHistoryForScope({id,initialOpen,readScope}:{id:string;initialOpen:boolean;readScope:string}){
  const [open, setOpen] = useState(initialOpen);
  const [page,setPage]=useState(1);
  const [diagnosticsOpen,setDiagnosticsOpen]=useState(false);
  useEffect(()=>{
    if(!initialOpen)return;
    setOpen(true);
    const el=document.getElementById('garage-vehicle-'+id);
    el?.scrollIntoView({block:'start',behavior:'auto'});
  },[initialOpen,id]);
  // Only the current account/vehicle can retain already verified Mini rows.
  // Retain during explicit repair pagination or retry and on transient 5xx;
  // a denial, missing vehicle or changed session must discard the snapshot.
  const h=usePrivateRead<{kind:'ok';payload:ReturnType<typeof decodeVehicleHistory>}|{kind:'temporary'}>(async()=>{
    try{return {kind:'ok',payload:decodeVehicleHistory(await get(`/api/vehicles/${id}/history?page=${page}`),id,page)};}
    catch(error){
      if(error instanceof ApiError && error.status>=500 && error.status<600)return {kind:'temporary'};
      throw error;
    }
  },'vehicle-history:'+readScope+':'+page,e=>e.type==='order');
  const d=h.data?.kind==='ok'?h.data.payload:null;
  const temporary=h.data?.kind==='temporary';
  const failed=temporary||!!h.error;
  const lastDiagnostics=useRef<DiagnosticTimelineItem[]>([]);
  const intent=useRef<{page:number;anchor:HTMLElement}|null>(null);
  const repairedTitle=useRef<HTMLButtonElement>(null),retryButton=useRef<HTMLButtonElement>(null);
  const retryPending=useRef(false);
  const retrying=h.loading&&!!retryButton.current&&intent.current?.anchor===retryButton.current;
  const showPreviousDiagnostics=!d&&!h.error&&(temporary||h.loading&&intent.current?.page===page);
  const diagnosticRows:DiagnosticTimelineItem[]=d?.diagnostics??(showPreviousDiagnostics?lastDiagnostics.current:[]);
  useLayoutEffect(()=>{
    if(d)lastDiagnostics.current=d.diagnostics??[];
    else if(h.error)lastDiagnostics.current=[];
    const next=intent.current;
    if(h.loading||!next||next.page!==page)return;
    intent.current=null;
    if(document.activeElement===document.body||document.activeElement===next.anchor){
      const target=d?repairedTitle.current:retryButton.current;
      target?.focus({preventScroll:true});
      if(target){
        target.scrollIntoView({block:'nearest',behavior:'instant'});
        keepQueueControlVisible(target);
      }
    }
  },[d,h.error,h.loading,page,temporary]);
  const paging=<div className="row">
    <button type="button" disabled={page===1} onClick={e=>{intent.current={page:page-1,anchor:e.currentTarget};setPage(page-1);}}>Назад</button>
    <span>Страница {page}</span>
    <button type="button" disabled={!d?.nextPage} onClick={e=>{const next=d?.nextPage;if(next){intent.current={page:next,anchor:e.currentTarget};setPage(next);}}}>Далее</button>
  </div>;
  const miniHref='#/mini-diagnostic/'+encodeURIComponent(id);
  const repairs=[...(d?.items??[])].sort((a,b)=>+new Date(b.created_at)-+new Date(a.created_at)||a.id.localeCompare(b.id));
  const last=repairs.length?fmtTime(repairs[0].created_at):null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {d?<div className="stack" style={{gap:8}}>
      <button ref={repairedTitle} type="button" className="linkrow" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><b>История · {d.summary.isPage?'на странице ':''}обращений {d.summary.total}</b>
          <small>{last?(d.summary.isPage?'Самое свежее на этой странице: ':'Последнее обращение: ')+last:'На этой странице нет обращений'}{d.summary.spent != null && d.summary.spent > 0 ? ` · Сумма завершённых обращений TrakSOS${d.summary.isPage?' на странице':''}: ${rub(d.summary.spent)} (не подтверждает оплату)` : ''}</small></span>
        <span aria-hidden="true">{open ? '˄' : '˅'}</span>
      </button>
      {open && repairs.length>0 && (
        <ol className="tl">
          {repairs.map(o => {
            return <li key={'repair:'+o.id}>
              <i className={o.status === 'completed' ? 'ok' : o.status === 'cancelled' || o.status === 'no_performer' ? 'off' : 'now'} />
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
              <a href={o.kind === 'service' ? `#/booking/${o.id}` : `#/order/${o.id}`} style={{ textDecoration: 'none', color: 'inherit', display: 'flex', flexDirection: 'column' }}>
                <b>{o.kind === 'service' ? `Ремонт на рембазе` : o.service === 'consult' ? 'Консультация по телефону' : o.service === 'tow' ? 'Эвакуатор' : `Выезд · ${SERVICES[o.service]?.name ?? o.service}`}{o.is_sos ? ' · SOS' : ''}</b>
                <small>{fmtTime(o.created_at)}{o.performer_name ? ` · ${o.performer_name}` : ''} · {o.kind==='service'?(o.status==='completed'?STATUS.completed.name:vehicleBookingHistoryStatus.get(o.status)??'Статус записи уточняется'):(STATUS[o.status]?.name??o.status)}{o.amount && !o.lines?.length ? ` · ${rub(o.amount)}` : ''}</small>
                {o.description && <small>{o.kind === 'service' ? (o.status==='completed'?'Сделано':'Работы по записи') : 'Было'}: {o.description}</small>}
                {o.consult_hint && <small>Подсказка по телефону: {o.consult_hint.hints.join(', ').toLowerCase()}{o.consult_hint.note ? ` — ${o.consult_hint.note}` : ''}</small>}
                {o.result_note && <small style={{ color: 'var(--fg)' }}>Мастер: {o.result_note}</small>}
              </a>
              {o.lines?.length > 0 && (
                <details style={{ marginTop: 4 }}>
                  <summary className="note" style={{ cursor: 'pointer' }}>Сумма {rub(o.amount)} — развернуть</summary>
                  <div className="stack" style={{ gap: 2, marginTop: 4 }}>
                    {o.lines.map((l: any, i: number) => <div key={i} className="sum" style={{ fontSize: 13 }}><span>{l.label}</span><span>{l.amount < 0 ? '−' : ''}{rub(Math.abs(l.amount))}</span></div>)}
                    <div className="sum" style={{ fontSize: 13, fontWeight: 700 }}><span>Итого</span><span>{rub(o.amount)}</span></div>
                  </div>
                </details>
              )}
              </div>
            </li>;
          })}
        </ol>
      )}
      {open&&(page>1||d.nextPage)&&paging}
      </div>:(failed||retrying)?<div className="card stack">
        {failed?<span role="alert">Не удалось загрузить историю машины.</span>:<span role="status">Загрузка истории машины…</span>}
        <button ref={retryButton} type="button" className="btn ghost small" aria-disabled={retrying} onClick={e=>{
          if(h.loading||retryPending.current)return;
          retryPending.current=true;
          intent.current={page,anchor:e.currentTarget};
          void h.reload().finally(()=>{retryPending.current=false;});
        }}>Повторить загрузку истории</button>
        {!retrying&&paging}
      </div>:page>1?<div><span role="status">Загрузка истории ремонтов…</span>{paging}</div>:null}
      {diagnosticRows.length>0&&<details className="card" aria-label="Диагностики этой машины" open={diagnosticsOpen}>
        {/* The next repair page can replace this node before the native
            asynchronous toggle event. Remember the user's action here. */}
        <summary onClick={event=>{event.preventDefault();setDiagnosticsOpen(value=>!value);}}>
          <b>Диагностики Mini · показано {diagnosticRows.length}</b>
        </summary>
        <p className="note">{showPreviousDiagnostics
          ?'Диагностики показаны по последней успешной загрузке. История ремонтов пока недоступна.'
          :'Диагностики относятся к машине и не меняются при перелистывании ремонтов.'}</p>
        <ol className="tl">{diagnosticRows.map(item=><li key={item.kind+':'+item.id}>
          <i className="ok"/><DiagnosticTimelineContent item={item} href={miniHref}/>
        </li>)}</ol>
      </details>}
    </div>
  );
}

// В браузере confirm() есть всегда; в Android WebView — тоже (Capacitor показывает системный диалог)
function confirmDelete() {
  return window.confirm('Удалить машину из гаража?');
}

// Профиль -------------------------------------------------------------------

export function Profile({tourSettings}:{tourSettings?:ReactNode}={}) {
  const {me}=useMe();
  return <ProfileForAccount key={me?.id??'guest'} tourSettings={tourSettings}/>;
}
function ProfileForAccount({tourSettings}:{tourSettings?:ReactNode}) {
  const { me, reload, mode } = useMe();
  const [name, setName] = useState(me?.name ?? '');
  const [company, setCompany] = useState(me?.company_name ?? '');
  const [inn, setInn] = useState(me?.company_inn ?? '');
  const baseline=useRef(profileFields(me??{name:null,company_name:null,company_inn:null}));
  const profileAlive=useRef(true);
  useEffect(()=>{profileAlive.current=true;return()=>{profileAlive.current=false;};},[]);
  const [profileNotice,setProfileNotice]=useState('');
  const [checkStage,setCheckStage]=useState<'read'|'write'|null>(null);
  const [profileWorking,setProfileWorking]=useState(false);
  const profileLock=useRef(false);
  const profileCheck=useRef<HTMLButtonElement>(null);
  const profileStatus=useRef<HTMLParagraphElement>(null);
  const profileReturnFocus=useRef<{anchor:Element|null;target:'retry'|'status'}|null>(null);
  useLayoutEffect(()=>{
    if(profileWorking||!profileReturnFocus.current)return;
    const pending=profileReturnFocus.current;profileReturnFocus.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==pending.anchor)return;
    const target=pending.target==='retry'?profileCheck.current:profileStatus.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
    if(target)keepQueueControlVisible(target);
  },[profileWorking]);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [appLock, setAppLock] = useState(() => native.appLockEnabled());
  const [trakBotStill,setTrakBotStill]=useState(()=>readTrakBotStill(me?.id));
  const [reducedMotion, setReducedMotion] = useState(() => localStorage.getItem('traksos.reduceMotion') === '1');
  const toggleMotion = (enabled: boolean) => {
    setReducedMotion(enabled);
    localStorage.setItem('traksos.reduceMotion', enabled ? '1' : '0');
    document.documentElement.classList.toggle('traksos-reduced-motion', enabled);
    notifyTrakBotMotion();
  };
  if (!me) return null;
  const isPerformer = me.roles.some((r) => r === 'master' || r === 'tow');
  const isCustomer = me.roles.some((r) => r === 'client' || r === 'driver');
  const canEditCompany=!me.owner_id&&!me.roles.includes('driver');
  // Legacy unchanged identifiers do not block unrelated personal edits.
  const innChanged=canEditCompany&&inn!==baseline.current.inn;
  const innInvalid=innChanged&&!!inn&&!validInnLength(inn,false);
  const nameInvalid=name!==baseline.current.name&&(!name.trim()||name.length>100);
  const companyInvalid=canEditCompany&&company.length>200;
  const clearingUnsupported=canEditCompany&&((!company&&!!baseline.current.company)||(!inn&&!!baseline.current.inn));
  const draft={name,company,inn};
  const changes=profilePatch(baseline.current,draft,canEditCompany);
  async function saveProfile(checkOnly:boolean) {
    if(profileLock.current||!me||(!checkOnly&&(checkStage||nameInvalid||companyInvalid||innInvalid||clearingUnsupported||!Object.keys(changes).length)))return;
    profileLock.current=true;setProfileWorking(true);
    const anchor=document.activeElement,token=getToken(),epoch=getSessionEpoch(),id=me.id;
    const active=()=>profileAlive.current&&getToken()===token&&getSessionEpoch()===epoch;
    const before=baseline.current;
    let writeSent=false;
    const adopt=(fields:ReturnType<typeof profileFields>,remaining=fields)=>{
      baseline.current=fields;setName(remaining.name);setCompany(remaining.company);setInn(remaining.inn);
    };
    const finish=(message:string,retry:'read'|'write'|null=null)=>{
      setCheckStage(retry);setProfileNotice(message);
      profileReturnFocus.current={anchor,target:retry?'retry':'status'};
    };
    try {
      const latest=await get<unknown>('/api/me');
      if(!active())return;
      const fields=readProfileFields(latest,id,canEditCompany);
      if(!fields)throw new Error('incomplete profile read');
      const conflicts=profileConflicts(before,draft,fields,canEditCompany);
      // Only local edits still different from the fresh server snapshot may be sent.
      const remaining=remainingProfileDraft(before,draft,fields,canEditCompany);
      const pending=profilePatch(fields,remaining,canEditCompany);
      const hasPending=Object.keys(pending).length>0;
      if(checkOnly||conflicts.length||!hasPending){
        adopt(fields,remaining);
        finish(conflicts.length?'Данные изменились в другом сеансе. Текущее значение на сервере: '+conflicts.map(k=>({name:'Имя',company:'Компания',inn:'ИНН'}[k])+': '+(fields[k]||'не указано')).join('; ')+'. Проверьте черновик перед новым сохранением.':hasPending?'Статус проверен. Проверьте черновик перед сохранением.':'Данные уже сохранены на сервере.');
        void reload();return;
      }
      writeSent=true;
      const saved=await patchMe(pending);
      if(!active())return;
      const next=readProfileFields(saved,id,canEditCompany);
      if(!next)throw new Error('incomplete profile write receipt');
      adopt(next);
      finish('Сохранено');void reload();
    } catch {
      if(active()){
        const uncertain=writeSent||checkStage==='write';
        finish(uncertain
          ?'Не удалось подтвердить сохранение. Проверьте данные на сервере; повторной записи автоматически не будет.'
          :'Не удалось прочитать профиль. Изменения не отправлены. Проверьте данные на сервере.',
          uncertain?'write':'read');
      }
    } finally {profileLock.current=false;if(active())setProfileWorking(false);}
  }
  return (
    <main className="account-profile-page">
      <h1>Профиль</h1>
      {native.isApp && <div className="card">
        <b>Быстрый безопасный вход</b>
        <label className="row" style={{ alignItems: 'center' }}>
          <input type="checkbox" checked={appLock} onChange={(e) => {
            const value = e.target.checked;
            if (native.setAppLockEnabled(value)) setAppLock(value);
            else window.alert('Чтобы включить защиту, настройте отпечаток пальца или код блокировки телефона.');
          }} />
          <span>Разблокировать TrakSOS отпечатком или PIN телефона</span>
        </label>
        <span className="note">При возвращении в приложение после перерыва. Статус «На линии» и входящие вызовы не отключаются.</span>
      </div>}
      <a href="#/invite" className="card" style={{ textDecoration: 'none', color: 'inherit', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <span><b>🎁 Пригласить и получать баллы</b><small className="note" style={{ display: 'block' }}>Баллы гасят сбор и комиссию TrakSOS</small></span><span>›</span>
      </a>
      <div className="card">
        <dl className="kv">
          <dt>Телефон</dt><dd>{fmtPhone(me.phone)}</dd>
          <dt>Рейтинг</dt><dd>{me.rating ? `${me.rating.toFixed(2)} · ${me.rating_count} оценок` : 'пока нет оценок'}</dd>
          {(me as any).bonus > 0 && <><dt>Бонусы</dt><dd style={{ color: 'var(--good-fg)' }}>{rub((me as any).bonus)} — спишутся сами со следующей заявки</dd></>}
          {(me as any).personalFee && <><dt>Ваш сбор</dt><dd>{(me as any).feePct}% — персональные условия</dd></>}
        </dl>
      </div>
      <form className="stack" aria-busy={profileWorking} onSubmit={async (e) => {
        e.preventDefault();
        await saveProfile(false);
      }}>
        <Field label="Имя"><input className="field" value={name} disabled={profileWorking} maxLength={100} aria-invalid={nameInvalid} onChange={(e) => setName(e.target.value)} /></Field>
        {nameInvalid&&<span role="alert" className="err">Имя должно содержать от 1 до 100 символов.</span>}
        {companyInvalid&&<span role="alert" className="err">Название компании — до 200 символов.</span>}
        {clearingUnsupported&&<span role="alert" className="err">Удаление реквизитов из этой формы пока недоступно. Обратитесь в поддержку.</span>}
        {!me.owner_id && !me.roles.includes('driver') && (
          <>
            <Field label="Компания · если работаете от юрлица"><input className="field" value={company} maxLength={200} disabled={profileWorking} onChange={(e) => setCompany(e.target.value)} /></Field>
            <Field label="ИНН компании" hint="Для счетов и закрывающих документов по ЭДО"><InnInput value={inn} onChange={setInn} disabled={profileWorking} /></Field>
          </>
        )}
        {profileNotice&&<p role="status" tabIndex={-1} ref={profileStatus}>{profileNotice}</p>}
        {checkStage&&<button ref={profileCheck} type="button" className="btn ghost" disabled={profileWorking} onClick={()=>void saveProfile(true)}>Проверить данные на сервере</button>}
        <button className="btn" disabled={profileWorking||!!checkStage||nameInvalid||companyInvalid||innInvalid||clearingUnsupported||!Object.keys(changes).length}>Сохранить</button>
      </form>
      <div className="card stack">
        <b>Безопасность аккаунта</b>
        <button type="button" className="btn ghost" aria-expanded={passwordOpen} aria-controls="profile-password-panel" onClick={() => {
          setPasswordOpen(value => !value);
          setPasswordError('');
          setPasswordSaved(false);
          setCurrentPassword('');
          setNewPassword('');
          setRepeatPassword('');
        }}>{passwordOpen ? 'Скрыть смену пароля' : 'Сменить пароль'}</button>
        {passwordOpen && <form id="profile-password-panel" className="stack" onSubmit={async (event) => {
          event.preventDefault();
          setPasswordError('');
          setPasswordSaved(false);
          if (newPassword.length < 10 || newPassword.length > 128) {
            setPasswordError('Новый пароль должен содержать от 10 до 128 символов.');
            return;
          }
          if (newPassword !== repeatPassword) {
            setPasswordError('Новый пароль и подтверждение не совпадают.');
            return;
          }
          setPasswordSaving(true);
          try {
            await post('/api/auth/change-password', { currentPassword, newPassword });
            setPasswordSaved(true);
            setPasswordOpen(false);
            setCurrentPassword('');
            setNewPassword('');
            setRepeatPassword('');
          } catch (error) {
            setPasswordError(error instanceof Error ? error.message : 'Не удалось изменить пароль.');
          } finally {
            setPasswordSaving(false);
          }
        }}>
          <label className="stack">Текущий пароль
            <input className="field" type="password" autoComplete="current-password" required maxLength={128}
              value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} />
          </label>
          <label className="stack">Новый пароль
            <input className="field" type="password" autoComplete="new-password" required minLength={10} maxLength={128}
              value={newPassword} onChange={event => setNewPassword(event.target.value)} />
          </label>
          <label className="stack">Повторите новый пароль
            <input className="field" type="password" autoComplete="new-password" required minLength={10} maxLength={128}
              value={repeatPassword} onChange={event => setRepeatPassword(event.target.value)} />
          </label>
          <small className="note">После смены пароля другие активные сеансы будут завершены. Временные ограничения административного доступа эта операция не меняет.</small>
          {passwordError && <p role="alert" className="note">{passwordError}</p>}
          <button type="submit" className="btn" disabled={passwordSaving || !currentPassword || !newPassword || !repeatPassword}>
            {passwordSaving ? 'Сохранение…' : 'Сохранить новый пароль'}
          </button>
        </form>}
        {passwordSaved && <p role="status">Пароль изменён. Другие сеансы завершены.</p>}
      </div>
      <div className="card stack">
        <b>Настройки приложения</b>
        {tourSettings}
        <label className="row">
          <input type="checkbox" checked={trakBotStill} onChange={e=>{setTrakBotStill(e.target.checked);saveTrakBotStill(me.id,e.target.checked);}} />
          <span>ТракБот без анимации</span>
        </label>
        <span className="note">ТракБот останется на месте. Чат и уведомления продолжат работать.</span>
        <label className="row">
          <input type="checkbox" checked={reducedMotion} onChange={e => toggleMotion(e.target.checked)} />
          <span>Уменьшить анимацию</span>
        </label>
        <span className="note">Уменьшает эффекты и движения интерфейса на слабых устройствах.</span>
      </div>
      <div className="stack">
        {isCustomer && mode !== 'client' && <button className="btn ghost" onClick={() => go('as/client')}>Кабинет клиента</button>}
        {isPerformer && mode !== 'performer' && <button className="btn ghost" onClick={() => go('as/performer')}>Кабинет исполнителя</button>}

        {me.roles.includes('service') && mode !== 'service' && <button className="btn ghost" onClick={() => go('as/service')}>Кабинет СТО</button>}
        {me.roles.includes('insurer') && mode !== 'insurer' && <button className="btn ghost" onClick={() => go('as/insurer')}>Кабинет страхового партнёра</button>}
        {me.roles.includes('admin') && mode !== 'admin' && <button className="btn ghost" onClick={() => go('as/admin')}>Кабинет администратора</button>}
        {!me.roles.includes('admin')&&me.roles.includes('moderator')&&mode!=='moderator'&&<button className="btn ghost" onClick={()=>go('as/moderator')}>Кабинет модератора</button>}
        <button className="btn ghost" onClick={() => go('support')}>Поддержка</button>
        <button className="btn ghost" onClick={() => go('help')}>Справка: как всё устроено</button>
        <button className="btn ghost" onClick={() => go('privacy')}>Персональные данные и удаление аккаунта</button>
        <button className="btn ghost" onClick={() => go('reviews')}>Отзывы обо мне</button>
        <button className="btn ghost" onClick={() => go('appeal')}>Оспорить нарушение или блокировку</button>
        <button className="btn bad" onClick={() => {
          if (me.roles.some((r) => ['master','tow'].includes(r)) &&
              !window.confirm('При выходе из аккаунта статус «На линии» отключится. Просто сверните приложение, если хотите продолжать получать заявки. Выйти?')) return;
          void logout();
        }}>Выйти</button>
      </div>
    </main>
  );
}

async function patchMe(body: unknown) {
  const { patch } = await import('../api.ts');
  return patch('/api/me', body);
}

export async function logout() {
  const {logoutSession}=await import('../sessionLogout.ts');
  await logoutSession();
}

const PRIO: [string, string][] = [['recommended','Рекомендуем'],['near', 'Ближе'], ['cheap', 'Дешевле'], ['brand', 'По оценке марки'], ['fast', 'Быстрее приедет']];
/** До вызова: кто сейчас на линии рядом — без контактов; приоритет запоминается и сортирует отклики */
function MastersNearby({ service, geo, brand, verifiedOnly }: { service: string; geo: { lat: number; lng: number } | null; brand?: string; verifiedOnly: boolean }) {
  const [prio, setPrio] = useState<string>(() => { try { return localStorage.getItem('traksos.prio') ?? 'recommended'; } catch { return 'recommended'; } });
  const hasGeo = !!geo && Number.isFinite(geo.lat) && Number.isFinite(geo.lng)
    && Math.abs(geo.lat) <= 90 && Math.abs(geo.lng) <= 180;
  // A saved near/ETA preference is not meaningful without the truck's real GPS point.
  // Never request or mark a sorting mode which the server cannot calculate.
  const effectivePrio = (!PRIO.some(([key]) => key === prio)
    || (!hasGeo && (prio === 'near' || prio === 'fast'))
    || (!brand && prio === 'brand')) ? 'recommended' : prio;
  useEffect(() => {
    if (prio === effectivePrio) return;
    setPrio(effectivePrio);
    try { localStorage.setItem('traksos.prio', effectivePrio); } catch { /* */ }
  }, [prio, effectivePrio]);
  const q = new URLSearchParams({ service, verifiedOnly: verifiedOnly?'1':'0', sort:effectivePrio,
    ...(hasGeo && geo ? { lat: String(geo.lat), lng: String(geo.lng) } : {}),
    ...(brand ? { brand } : {}) });
  const path=`/api/masters-nearby?${q}`;
  const l = usePrivateRead<any>(() => get(path), 'masters-nearby:'+path);
  if(l.loading||!l.data)return <section className="card stack" aria-label="Подбор мастеров">
    <b>Подбор мастеров</b>
    {l.loading?<p className="note" role="status">Проверяем доступность мастеров…</p>:
      <><p className="note" role="alert">Не удалось проверить доступность мастеров. Это не означает, что свободных мастеров нет.</p>
        <button type="button" className="btn ghost small" onClick={()=>void l.reload()}>Повторить поиск мастеров</button></>}
  </section>;
  const d = l.data;
  const nearbyScope=hasGeo&&d.scope==='nearby';
  const choose = (k: string) => {
    if (!PRIO.some(([key]) => key === k) || (!hasGeo && (k === 'near' || k === 'fast'))) return;
    setPrio(k);
    try { localStorage.setItem('traksos.prio', k); } catch { /* */ }
  };
  // Server sorts the FULL eligible pool before slicing eight displayed results.
  const items = d.items;
  return (
    <section className="card" aria-label="Подбор мастеров">
      <div className="between">
        <b>{nearbyScope?'Поиск по указанной точке':'Исполнители в сети TrakSOS'}</b>
        {nearbyScope?<span className="note">до {d.radiusKm} км по прямой от указанной точки</span>:
          <span className="note">География не определена</span>}
      </div>
      {!nearbyScope&&<p className="note">
        Координаты машины не указаны. Показатели ниже относятся ко всей сети TrakSOS, а не к ближайшему городу.
        Для поиска мастеров рядом укажите точку машины или воспользуйтесь добровольной геолокацией.
      </p>}
      <div className="grid3">
        <div className="stack" style={{ gap: 0, alignItems: 'center' }}><b style={{ fontSize: 22 }}>{d.online}</b><span className="note">на линии</span></div>
        <div className="stack" style={{ gap: 0, alignItems: 'center' }}><b style={{ fontSize: 22 }}>{d.free}</b><span className="note" title="Не заняты, не на паузе, не в отпуске и доступны по рабочему графику для этого вида помощи">свободны</span></div>
        <div className="stack" style={{ gap: 0, alignItems: 'center' }}><b style={{ fontSize: 22, color: 'var(--accent)' }}>{d.match}</b><span className="note">подходят вам</span></div>
      </div>
      <div className="row" style={{ gap: 6 }}>
        {PRIO.filter(([k]) => k !== 'brand' || brand).map(([k, n]) => {
          const needsGeo = k === 'near' || k === 'fast';
          const disabled = needsGeo && !hasGeo;
          return <button key={k} type="button" className="chip" aria-pressed={effectivePrio === k}
            disabled={disabled} aria-describedby={disabled ? 'masters-nearby-geo-help' : undefined}
            title={disabled ? 'Укажите GPS-точку машины для сортировки по близости и времени' : undefined}
            onClick={() => choose(k)}>{k === 'brand' && brand ? `По оценке: ${brand}` : n}</button>;
        })}
      </div>
      {!hasGeo && <span className="note" id="masters-nearby-geo-help">
        Для сортировки по близости и времени укажите GPS-точку машины. «Рекомендуем» и «Дешевле» работают без неё.
      </span>}
      {items.length ? items.slice(0, 3).map((m: any, i: number) => {
        const distanceKnown=nearbyScope&&Number.isFinite(m.distanceKm)&&m.distanceKm>=0;
        const etaKnown=distanceKnown&&Number.isFinite(m.etaMin)&&m.etaMin>=0;
        return (
        <div key={i} className="between">
          <span className="stack" style={{ gap: 0 }}>
            <b>{i + 1} · Мастер {m.name} · {TIERS[m.tier as keyof typeof TIERS]?.name ?? ''} {m.verification==='approved'&&<span aria-label="Проверен TrakSOS" title="Проверен TrakSOS" className="pill good">✓ Проверен</span>}</b>
            <small className="note">{distanceKnown ? `${String(m.distanceKm).replace('.', ',')} км по прямой · ${etaKnown ? `расчётно ${m.etaMin} мин` : 'время не рассчитано'}` : 'расстояние уточним'}{m.brandStars===1 || m.brandStars===3 ? ` · ${brand} · самооценка ${'★'.repeat(m.brandStars)}` : m.brandStars===2 ? ` · ${brand} · ★★ (анкета или значение по умолчанию)` : ''}{m.rating ? ` · ★ ${m.rating.toFixed(1)}` : ''}</small>
          </span>
          {m.callOut != null && <span className="pill">{rub(m.callOut)}</span>}
        </div>
      );}) : <span className="note">{nearbyScope
        ?verifiedOnly
          ?'В указанном радиусе сейчас нет свободных проверенных мастеров. Можно снять галочку «Только проверенные», чтобы расширить поиск, либо сохранить ограничение.'
          :'В указанном радиусе пока нет свободных подходящих мастеров. Новые кандидаты могут появиться позже.'
        :verifiedOnly
          ?'По всей сети сейчас нет свободных подходящих проверенных мастеров. Без координат нельзя определить местную доступность; укажите расположение автомобиля.'
          :'В общесетевой выдаче пока нет свободных подходящих мастеров. Это не подтверждает отсутствие исполнителей рядом с автомобилем — укажите его расположение.'}</span>}
      {nearbyScope&&<p className="note">Время рассчитано приблизительно, без дорожного маршрута и пробок; прибытие не подтверждено.</p>}
      <span className="note">{nearbyScope?'Счётчики и список относятся к указанному радиусу по прямой. ':'Без координат нельзя утверждать, что исполнитель находится рядом. '}
        Значок «Проверен» — статус профиля. Звёзды по марке не подтверждают опыт. В режиме «Рекомендуем» проверенные исполнители получают преимущество; в выбранной сортировке по цене, расстоянию или времени главный критерий — именно выбранный. Непроверенные остаются доступными, если фильтр выключен.</span>
    </section>
  );
}

/** Архив задач: одна поломка — одна задача. Консультация, выезды по ней и ремонт в сервисе по совету мастера — вместе. */
// Search text stays only in this document, never in browser history/storage.
const archiveFiltersReturnKey='traksosArchiveFiltersReturn20270101';
let archiveFiltersReturn:{marker:string;account:string;epoch:ReturnType<typeof getSessionEpoch>;filters:ArchiveFilters;opened:boolean}|null=null;
function TaskArchive({ userId,orders,orderError,retryOrders,bookings,bookingError,retryBookings }: { userId:string;orders:any[]|null;orderError:string|null;retryOrders:()=>void;bookings:any[]|null;bookingError:string|null;retryBookings:()=>void }) {
  const [returned]=useState(()=>archiveFiltersReturn&&userId!=='guest'&&archiveFiltersReturn.account===userId&&archiveFiltersReturn.epoch===getSessionEpoch()&&archiveFiltersReturn.marker===history.state?.[archiveFiltersReturnKey]?archiveFiltersReturn:null);
  const [filters,setFilters]=useState<ArchiveFilters>(returned?.filters??noArchiveFilters);
  const filterPanel=useRef<HTMLDetailsElement>(null);
  const queryInput=useRef<HTMLInputElement>(null);
  const grouped=groupClosedCases(orders??[],(bookings??[]).filter(x=>!isOpenBooking(x)));
  const filtering=Boolean(filters.query.trim())||filters.kind!=='all'||filters.status!=='all';
  const complete=!!(orders&&bookings&&!orderError&&!bookingError);
  const list=filtering?grouped.list.filter(g=>g.orders.some(row=>archiveStepMatches(row,'order',filters))||g.bookings.some(row=>archiveStepMatches(row,'booking',filters))):grouped.list;
  const loose=filtering?grouped.loose.filter(row=>archiveStepMatches(row,'booking',filters)):grouped.loose;
  if (!grouped.list.length && !grouped.loose.length && complete && !filtering) return <div className="empty">Здесь появятся прошлые задачи: консультация, выезды и ремонт по одной поломке — вместе.</div>;
  const sum = (o: any) => o.status === 'completed' ? (o.call_out_amount ?? 0) + (o.work_amount ?? 0) : 0;
  const paymentInOrder=(o:any)=>o.status==='completed'&&o.payment_method!=='cash';
  const paymentNote=(o:any)=>o.work_payment_pending===true?'Работа подтверждена · ожидает оплаты':'Статус оплаты в карточке';
  return (
    <div className="stack" onClickCapture={e=>{
      if(userId==='guest'||e.button!==0||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||e.defaultPrevented||!(e.target instanceof Element))return;
      const link=e.target.closest('a[href]');
      if(!link||!/^#\/(?:order|booking)\/[^/?#]+$/.test(link.getAttribute('href')??''))return;
      try{
        // This is an opaque navigation marker, also usable on non-secure local/test HTTP.
        const marker=Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('');
        archiveFiltersReturn={marker,account:userId,epoch:getSessionEpoch(),filters,opened:filterPanel.current?.open??false};
        history.replaceState({...history.state,[archiveFiltersReturnKey]:marker},'');
      }catch{/* Navigation remains available without history metadata. */}
    }}>
      <span className="note">Одна поломка — одна задача: консультация, выезды, эвакуатор и сервис по ней собраны вместе.</span>
      {list.some(g=>g.orders.some(paymentInOrder))&&<span className="note">Сумма по заявке не означает, что оплата поступила.</span>}
      {orderError?<div className="card stack" role="alert"><b>Не удалось загрузить историю заявок.</b><button type="button" className="btn ghost small" onClick={retryOrders}>Повторить загрузку заявок</button></div>:!orders?<Loading/>:null}
      {(!orders||!bookings)&&<span className="note" role="status">История неполная: связи и суммы задач уточнятся после загрузки обеих частей.</span>}
      {bookingError?<div className="card stack" role="alert"><b>Не удалось загрузить историю записей на СТО.</b><button type="button" className="btn ghost small" onClick={retryBookings}>Повторить загрузку записей</button></div>:!bookings?<Loading/>:null}
      {(grouped.list.length>0||grouped.loose.length>0||filtering)&&<details className="card flat" ref={filterPanel} open={returned?.opened||undefined}>
        <summary onFocus={e=>keepQueueControlVisible(e.currentTarget)}>Фильтры истории{filtering?' · применены':''}</summary>
        <div className="stack" style={{marginTop:12}} onFocus={e=>{if(e.target instanceof HTMLElement)keepQueueControlVisible(e.target);}}>
          <label className="stack"><span className="label">Номер, марка или модель</span>
            <input ref={queryInput} className="field" type="search" maxLength={100} autoComplete="off" placeholder="Например, №9501 или Volvo FH"
              value={filters.query} onChange={e=>setFilters({...filters,query:e.target.value})}/></label>
          <label className="stack"><span className="label">Тип работы</span>
            <select className="field" value={filters.kind} onChange={e=>setFilters({...filters,kind:e.target.value as ArchiveFilters['kind']})}>
              <option value="all">Все работы</option><option value="order">Заявка на помощь</option><option value="booking">Запись на СТО</option>
            </select></label>
          <label className="stack"><span className="label">Результат работы</span>
            <select className="field" value={filters.status} onChange={e=>setFilters({...filters,status:e.target.value as ArchiveFilters['status']})}>
              <option value="all">Все результаты</option><option value="finished">Завершено</option><option value="cancelled">Отменено</option><option value="no_performer">Никто не взял заявку</option>
            </select></label>
          <span className="note">Поиск только по загруженной истории. Если совпал один шаг, покажем всю задачу.</span>
          {filtering&&<button type="button" className="btn ghost small" onClick={()=>{setFilters(noArchiveFilters);queryInput.current?.focus();}}>Сбросить фильтры</button>}
        </div>
      </details>}
      {filtering&&<p role="status" className="note">{list.length+loose.length>0
        ?'Задач в загруженной истории: '+(list.length+loose.length)
        :complete?'В загруженной истории совпадений нет.':'Совпадений в доступной части нет. Дождитесь загрузки или повторите её.'}</p>}
      {list.map((g) => {
        const first = g.orders[0];
        const total = g.orders.reduce((a, o) => a + sum(o), 0) + g.bookings.reduce((a, x) => a + (x.status === 'closed' ? x.toPay ?? 0 : 0), 0);
        const steps = g.orders.length + g.bookings.length;
        const title = first.problem ? (SYMPTOMS.find((p) => p.id === first.problem)?.name ?? first.description) : first.description || SERVICES[first.service]?.name;
        if (steps === 1) return (
          <a key={first.id} href={`#/order/${first.id}`} className="list-item">
            <div className="stack" style={{ gap: 2, minWidth: 0 }}><b>{title || `№${first.number}`}</b><span className="note">№{first.number} · {SERVICES[first.service]?.name} · {fmtTime(first.created_at)}{total ? ` · ${paymentInOrder(first)?'По заявке: ':''}${rub(total)}` : ''}</span>
              {paymentInOrder(first)&&<span className="note">{paymentNote(first)}</span>}</div>
            <span className={`pill ${STATUS[first.status]?.tone}`}>{STATUS[first.status]?.name}</span>
          </a>
        );
        return (
          <div key={first.id} className="card">
            <div className="between"><b>{title || 'Задача'}</b>{total > 0 && <span className="pill">{rub(total)}</span>}</div>
            <span className="note">{fmtTime(first.created_at)} · {steps} шага</span>
            <ol className="tl">
              {closedCaseTimeline(g).map(step=>step.kind==='order'?(
                <li key={'order:'+step.row.id}><i className={step.row.status === 'completed' ? 'ok' : 'off'} /><a href={`#/order/${step.row.id}`}><b>{SERVICES[step.row.service]?.name ?? step.row.service}</b></a>
                  <small>{step.day||'Дата не указана'} · №{step.row.number} · {STATUS[step.row.status]?.name}{sum(step.row) ? ` · ${paymentInOrder(step.row)?'По заявке: ':''}${rub(sum(step.row))}` : ''}</small>
                  {paymentInOrder(step.row)&&<small>{paymentNote(step.row)}</small>}</li>
              ):(
                <li key={'booking:'+step.row.id}><i className={step.row.status === 'closed' ? 'ok' : 'off'} /><a href={`#/booking/${step.row.id}`}><b>Ремонт на рембазе «{step.row.center.name}»</b></a>
                  <small>{step.day||'Дата не указана'} · {step.row.number!=null?`№${step.row.number} · `:''}{step.row.statusName}{step.row.toPay ? ` · ${rub(step.row.toPay)}` : ''}</small></li>
              ))}
            </ol>
          </div>
        );
      })}
      {loose.length > 0 && <BookingList rows={loose} />}
    </div>
  );
}

/** Сводка заявок мастера по машинам, включая активные и отменённые. */
function JobsByCar({ orders }: { orders: any[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = new Map<string, any[]>();
  for (const o of orders) {
    const k = o.vehicle_id ?? `brand:${o.brand ?? '—'}:${o.client_name ?? ''}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(o);
  }
  if (!groups.size) return <div className="empty">Здесь появятся машины из ваших заявок.</div>;
  return (
    <div className="stack">
      {[...groups.entries()].map(([k, list]) => {
        const o = list[0];
        const name = [o.v_brand ?? o.brand, o.v_model, o.v_year].filter(Boolean).join(' ') || 'Машина';
        return (
          <div key={k} className="card">
            <button className="between" style={{ background: 'none', border: 0, color: 'inherit', padding: 0, font: 'inherit', textAlign: 'left' }} onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k}>
              <span className="stack" style={{ gap: 0 }}><b>{name}{o.v_plate ? ` · ${o.v_plate}` : ''}</b><small className="note">{o.client_name ?? 'Клиент'} · последняя: {fmtTime(o.created_at)}</small></span>
              <span className="pill">Заявок: {list.length}</span>
            </button>
            {open === k && (
              <ol className="tl">
                {list.map((x) => {
                  const roadsideOutcome = x.status === 'completed' && ['electric','diag','air','hydraulics','autonomy','tyre'].includes(x.service);
                  const recorded = ['solved','cause_found','not_found'].includes(x.result) ? RESULTS[x.result] : null;
                  return <li key={x.id}><i className={x.status === 'completed' ? 'ok' : 'off'} /><a href={`#/order/${x.id}`}><b>{SERVICES[x.service]?.name ?? x.service} · №{x.number}</b></a><small>{fmtTime(x.created_at)}{x.description ? ` · ${x.description}` : ''} · {x.status==='completed'?'Заявка завершена':STATUS[x.status]?.name}</small>
                    {roadsideOutcome && <small>Исход со слов исполнителя: {recorded ?? 'не указан или не распознан'}</small>}
                  </li>;
                })}
              </ol>
            )}
          </div>
        );
      })}
      <span className="note">Нажмите машину — откроются заявки из этой сводки. Количество заявок не равно числу успешных ремонтов; записанный исход не подтверждает полное или временное устранение неисправности.</span>
    </div>
  );
}
