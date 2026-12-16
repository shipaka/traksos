import {TrakBotMascot} from '../trakbotMascot.tsx';
import {AddressNavigation} from './AddressNavigation.tsx';
import {addressMapLinks} from './destinationPoint.ts';
/**
 * Approved cinematic courier PC workplace, 20 November 2026.
 * Real delivery records only. Schematic road decoration is NOT a geographic
 * route or an ETA. Actual navigation opens the destination with Yandex Maps.
 * The buyer, not the courier, confirms final receipt after code verification.
 */
import {useEffect,useLayoutEffect,useRef,useState,type MouseEvent} from 'react';
import {get,getSessionEpoch,put} from '../api.ts';
import {useAction,useMe} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {useExplicitQueueRetry} from './explicitQueueRetry20261213.ts';
import {useCourierQueueRead} from './courierQueueRead.ts';
import {APPROVED_VISUALS} from '../approvedVisuals.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import './approvedPcCourier20261120.css';

type Stage='assigned'|'picked_up'|'en_route'|'arrived'|'code_verified'|'received'|'cancelled';
type Item={productId:string;name:string;qty:number;article?:string|null};
type Job={id:string;shopOrderId:string;orderNumber:number;status:Stage;
  items:Item[];deliveryAddress:string|null;updatedAt:string;codeVerified:boolean;
  codeAttemptsRemaining:number;receivedAt:string|null};
const LIVE=new Set<Stage>(['assigned','picked_up','en_route','arrived','code_verified']);
const STATUS:Record<Stage,string>={
  assigned:'Назначен',picked_up:'Забран',en_route:'В пути',
  arrived:'На месте',code_verified:'Код проверен',received:'Вручено',cancelled:'Отменено'
};
const MILESTONES:Stage[]=['assigned','picked_up','en_route','arrived','code_verified','received'];
function navigate(address:string|null){
  return addressMapLinks(address)?.routeUrl??null;
}
function Progress({stage}:{stage:Stage}){
  const current=MILESTONES.indexOf(stage);
  return <ol className="courier-pc-progress" aria-label="Состояние доставки">
    {MILESTONES.map((item,i)=><li key={item} className={i<current?'done':i===current?'current':''}
      aria-current={i===current?'step':undefined}><span>{i<current?'✓':i+1}</span>
      <small>{STATUS[item]}</small></li>)}
  </ol>;
}
type DeskReturn={scope:string;from:string;detail:string;jobId:string;entry:'trip'|'panel';keyboard:boolean};
let deskReturn:DeskReturn|null=null;
if(typeof window!=='undefined'){
  window.addEventListener('traksos-auth-session-change',()=>{deskReturn=null;});
  window.addEventListener('hashchange',()=>{
    if(deskReturn&&location.hash!==deskReturn.from&&location.hash!==deskReturn.detail)deskReturn=null;
  });
}
function focusCourierControl(el:HTMLElement|null){
  if(!el)return;
  el.focus({preventScroll:true});
  el.scrollIntoView({block:'nearest',behavior:'instant'});
  keepQueueControlVisible(el);
}
export function ApprovedPcCourier(){
  const {me,mode}=useMe();
  return <ApprovedPcCourierAccount key={(me?.id??'guest')+':'+mode}/>;
}
function ApprovedPcCourierAccount(){
  const jobs=useCourierQueueRead<Job>('active',1,'');
  const {me,mode}=useMe();
  const scope=JSON.stringify([me?.id,mode,getSessionEpoch()]);
  const [returned]=useState(()=>deskReturn?.scope===scope&&deskReturn.from===location.hash?deskReturn:null);
  useEffect(()=>{if(returned&&deskReturn===returned)deskReturn=null;},[returned]);
  const backFocus=useRef(returned?.keyboard?returned.entry:null);
  const recentFocus=useRef<HTMLElement|null>(null);
  const tripAction=useRef<HTMLAnchorElement>(null),panelAction=useRef<HTMLAnchorElement>(null);
  const removedChoice=useRef<HTMLParagraphElement>(null),presenceSwitch=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const track=(e:FocusEvent)=>{
      recentFocus.current=e.target instanceof HTMLElement&&e.target.matches('[data-courier-choice]')?e.target:null;
    };
    document.addEventListener('focusin',track);
    return ()=>document.removeEventListener('focusin',track);
  },[]);
  const tripTitle=useRef<HTMLHeadingElement>(null);
  const manual=useExplicitQueueRetry(me?.id??'',jobs.loading,!!jobs.data,jobs.error,jobs.reload,()=>tripTitle.current);
  const presence=usePrivateRead<{online:boolean}>(async()=>{
    const result=await get<{online:boolean}>('/api/courier/presence');
    if(typeof result?.online!=='boolean')throw Error('Не удалось проверить статус линии');
    return result;
  },'courier-presence:'+(me?.id??'guest'),e=>e.type==='courier_presence_changed'||e.type==='connection_restored');
  const {busy,run}=useAction();
  const presenceManual=useExplicitQueueRetry(scope,presence.loading,!!presence.data,!!presence.error,presence.reload,()=>presenceSwitch.current);
  const [selected,setSelected]=useState<string|null>(returned?.jobId??null);
  const checking=jobs.pendingData!==null;
  const snapshot=jobs.data??jobs.pendingData;
  const all=snapshot?.items??[];
  const active=all.filter(j=>LIVE.has(j.status));
  const current=selected===null?(active[0]??null):(active.find(j=>j.id===selected)??null);
  const selectionMissing=!!jobs.data&&selected!==null&&!current;
  useLayoutEffect(()=>{
    if(!jobs.data)return;
    const back=backFocus.current;
    backFocus.current=null;
    if(document.activeElement!==document.body)return;
    if(selectionMissing&&(back||recentFocus.current&&!recentFocus.current.isConnected)){
      recentFocus.current=null;focusCourierControl(removedChoice.current);
    }else if(back&&current)focusCourierControl(back==='trip'?tripAction.current:panelAction.current);
  },[jobs.data,current,selectionMissing]);
  function remember(e:MouseEvent<HTMLAnchorElement>,entry:DeskReturn['entry']){
    if(!me||!current||e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    deskReturn={scope,from:location.hash,detail:'#/courier/jobs/'+encodeURIComponent(current.id),jobId:current.id,entry,keyboard:e.detail===0};
  }
  const itemCount=snapshot?.totalUnits??null;
  const activeCount=snapshot?.total??null;
  const address=current?.deliveryAddress||null;
  const nav=checking?null:navigate(address);
  const confirmed=!!jobs.data;
  const unknown=jobs.error;
  const idleTitle=selectionMissing?'Выбранная доставка недоступна':unknown?'Не удалось проверить назначения':confirmed?'Пока нет назначенных доставок':'Проверяем назначения';
  const emptyRoute=selectionMissing&&active.length?'Выберите доставку':unknown?'Маршрут не подтверждён':confirmed?'Маршрут ещё не назначен':'Проверяем маршрут';
  const statusNote=selectionMissing?'Выбор не изменён автоматически.':unknown?'Повторите загрузку, чтобы узнать, есть ли доставки.':confirmed?'Новые назначения появятся после подтверждения диспетчером.':'Ждём ответ по вашим доставкам.';
  return <main className="approved-pc courier-pc" aria-label="Рабочий кабинет курьера">
    <header className="courier-pc-header">
      <div><small>TRAKSOS · КУРЬЕРСКАЯ ДОСТАВКА</small><h1>Рабочий стол</h1>
        <p>Рейсы, посылки и подтверждение получателя — в одном месте.</p></div>
      <button ref={presenceSwitch} type="button" role="switch" className={'courier-pc-presence'+(presence.data?.online?' on':'')}
        aria-checked={!!presence.data?.online} disabled={!presence.data||busy}
        onClick={async()=>{if(!presence.data)return;const next=!presence.data.online;
          await run(()=>put('/api/courier/presence',{online:next}),null);
          void presence.reload();}}>
        <span className="courier-pc-light" aria-hidden="true"/>
        {!presence.data?(presence.error?'Статус не подтверждён':'Статус загружается'):presence.data.online?'На линии':'Не на линии'}
        <i aria-hidden="true"/></button>
      {(presence.error||presenceManual.retrying)&&<span role={presenceManual.retrying?'status':'alert'}>
        <button type="button" className="btn ghost small" aria-disabled={presenceManual.retrying||undefined} onClick={presenceManual.retry}>{presenceManual.retrying?'Проверяем статус линии…':'Повторить проверку статуса линии'}</button>
      </span>}
    </header>
    <div className="courier-pc-grid">
      <div className="courier-pc-primary">
        <div className="courier-pc-stats">
          <a className="orange" href="#/courier/jobs"><span>▣</span><small>Активные рейсы</small><strong>{activeCount??'—'}</strong></a>
          <a className="teal" href="#/courier/jobs"><span>⬡</span><small>Посылки</small><strong>{itemCount??'—'}</strong></a>
        </div>
        <section className={"courier-pc-trip"+(jobs.data&&active.length===0?" courier-pc-trip--empty":"")}>
          <header><div><span className="courier-pc-trip-icon">▣</span>
              <div><h2 ref={tripTitle} tabIndex={-1}>{current?'Доставка №'+current.orderNumber:idleTitle}</h2>
                <small>{current?'Назначенная доставка запчастей':statusNote}</small></div></div>
            {current&&<em>{STATUS[current.status]}</em>}</header>
          <div className="courier-pc-trip-hero">
            <div className="courier-pc-vehicle">
              <img src={APPROVED_VISUALS.workspaceTruck} alt="Согласованная иллюстрация грузовика TrakSOS — не транспорт курьера"/>
              <span>Иллюстрация TrakSOS · не фото заказа</span>
            </div>
            <div className="courier-pc-stops">
              {checking&&<p role="status">Проверяем назначения. Действия по доставке доступны после подтверждения.</p>}
              <strong>{current||selectionMissing?'Назначенные адреса':unknown?'Назначения не подтверждены':'Новые назначения'}</strong>
              {selectionMissing&&<p ref={removedChoice} tabIndex={-1} role="status">{active.length?'Выбранная доставка больше недоступна. Выберите другую доставку.':'Выбранная доставка больше недоступна. Активных доставок нет.'}</p>}
              {(jobs.error||manual.retrying)&&<p role={manual.retrying?'status':'alert'}>
                {manual.retrying?'Повторно загружаем рейсы…':'Не удалось загрузить рейсы.'}{' '}
                <button type="button" aria-disabled={manual.retrying||undefined} onClick={manual.retry}>Повторить</button></p>}
              {!snapshot&&!jobs.error&&!manual.retrying&&<p role="status">Загружаем назначения…</p>}
              {snapshot&&active.length===0&&<p>Пока нет назначенных доставок. Новые появятся после назначения диспетчером.</p>}
              {active.slice(0,5).map((job,i)=><button type="button" key={job.id}
                className={current?.id===job.id?'selected':''} aria-pressed={current?.id===job.id} data-courier-choice onClick={()=>setSelected(job.id)}>
                <b>{i+1}</b><span><strong>Заказ №{job.orderNumber}</strong>
                <small>{job.deliveryAddress||'Адрес ещё не указан'}</small></span></button>)}
              {(activeCount??0)>5&&<a href="#/courier/jobs">Все активные доставки · {activeCount}</a>}
            </div>
          </div>
          {current?<><Progress stage={current.status}/>
            <div className="courier-pc-trip-actions">
              {checking?<span>Проверяем доставку…</span>:<a ref={tripAction} className="courier-pc-cta" data-courier-choice onClick={e=>remember(e,'trip')} href={'#/courier/jobs/'+encodeURIComponent(current.id)}>Продолжить доставку</a>}
              {nav&&<AddressNavigation key={current.id} address={address} className="courier-pc-secondary"/>}
            </div></>:<a className="courier-pc-cta" href="#/courier/jobs">Все мои доставки</a>}
        </section>
      </div>
      <aside className="courier-pc-side">
        <section className="courier-pc-route">
          <h2>{current||selectionMissing&&active.length?'Адреса доставок':unknown?'Назначения не подтверждены':confirmed?'Ожидание назначений':'Проверяем назначения'} <small>{current?'По текущим заказам':emptyRoute}</small></h2>
          <div className={"courier-pc-schematic"+(!current?" courier-pc-schematic--empty":"")} aria-label={current?'Схема доставок, без автоматической прокладки маршрута':emptyRoute}>
            <span className="courier-pc-schematic-title">{current||selectionMissing&&active.length?'Доставки по заданиям':unknown?'Адреса не удалось проверить':confirmed?'Реальные адреса появятся после назначения':'Адреса уточняются'}</span>
            <div className="courier-pc-route-line">
              {active.length?active.slice(0,4).map((job,i)=><button key={job.id} type="button"
                className={current?.id===job.id?'selected':''} onClick={()=>setSelected(job.id)}
                aria-label={'Выбрать доставку '+job.orderNumber} aria-pressed={current?.id===job.id} data-courier-choice>{i+1}</button>)
                :<span>{emptyRoute}</span>}
            </div>
            <small>{current||selectionMissing&&active.length?'Схема, не географическая карта. Порядок маршрута не рассчитывается.':statusNote}</small>
          </div>
        </section>
        <section className="courier-pc-order">
          <header><h2>{current?'Заказ №'+current.orderNumber:selectionMissing?'Выберите доставку':unknown?'Доставка не подтверждена':confirmed?'Нет текущей доставки':'Проверяем доставки'}</h2>
            {current&&<em>{STATUS[current.status]}</em>}</header>
          {current?<><div className="courier-pc-items"><span className="courier-pc-package">⬡</span>
            <div><strong>{current.items[0]?.name||'Запчасти'}</strong>
              <small>{current.items.reduce((n,it)=>n+(it.qty||0),0)} шт. · Позиций: {current.items.length}</small>
              {current.items.length>1&&<small>Остальное — в карточке доставки</small>}</div></div>
            <p><b>Адрес доставки</b><span>{address||'Не указан'}</span></p>
            <div className="courier-pc-actions">
              {checking?<span>Проверяем доставку…</span>:<a ref={panelAction} className="courier-pc-cta" data-courier-choice onClick={e=>remember(e,'panel')} href={'#/courier/jobs/'+encodeURIComponent(current.id)}>Открыть доставку</a>}
              {nav&&<AddressNavigation key={current.id} address={address} className="courier-pc-secondary"/>}
            </div>
            <a className="courier-pc-support"
              href={jobs.data&&!checking&&!jobs.error?'#/support/new?delivery='+encodeURIComponent(current.id):'#/support'}>
              {jobs.data&&!checking&&!jobs.error?'Поддержка по этой доставке':'Связаться с поддержкой'}
            </a>
            <small className="courier-pc-notice">Вручение завершает покупатель после проверки кода — не курьер.</small>
          </>:<p>{selectionMissing&&active.length?'Выберите доступную доставку в списке.':confirmed?'Выберите назначенную доставку, когда она появится.':statusNote}</p>}
        </section>
        <a className="courier-pc-bot" href="#/trakbot" aria-label="Открыть TrakBot">
          <div><strong>TrakBot</strong><span>На связи, если нужна помощь!</span></div>
          <TrakBotMascot reaction="hello" size="large" ambient />
        </a>
      </aside>
    </div>
  </main>;
}
