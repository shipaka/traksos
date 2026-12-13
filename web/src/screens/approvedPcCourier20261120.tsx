import {AddressNavigation} from './AddressNavigation.tsx';
import {addressMapLinks} from './destinationPoint.ts';
/**
 * Approved cinematic courier PC workplace, 20 November 2026.
 * Real delivery records only. Schematic road decoration is NOT a geographic
 * route or an ETA. Actual navigation opens the destination with Yandex Maps.
 * The buyer, not the courier, confirms final receipt after code verification.
 */
import {useRef,useState} from 'react';
import {get,put} from '../api.ts';
import {useAction,useMe} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {useExplicitQueueRetry} from './explicitQueueRetry20261213.ts';
import {useCourierQueueRead} from './courierQueueRead.ts';
import {APPROVED_VISUALS} from '../approvedVisuals.ts';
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
const MILESTONES:Stage[]=['assigned','picked_up','en_route','arrived','received'];
function navigate(address:string|null){
  return addressMapLinks(address)?.routeUrl??null;
}
function Progress({stage}:{stage:Stage}){
  const current=stage==='code_verified'?3:MILESTONES.indexOf(stage);
  return <ol className="courier-pc-progress" aria-label="Состояние доставки">
    {MILESTONES.map((item,i)=><li key={item} className={i<current?'done':i===current?'current':''}
      aria-current={i===current?'step':undefined}><span>{i<current?'✓':i+1}</span>
      <small>{STATUS[item]}</small></li>)}
  </ol>;
}
export function ApprovedPcCourier(){
  const {me,mode}=useMe();
  return <ApprovedPcCourierAccount key={(me?.id??'guest')+':'+mode}/>;
}
function ApprovedPcCourierAccount(){
  const jobs=useCourierQueueRead<Job>('active',1,'');
  const {me}=useMe();
  const tripTitle=useRef<HTMLHeadingElement>(null);
  const manual=useExplicitQueueRetry(me?.id??'',jobs.loading,!!jobs.data,jobs.error,jobs.reload,()=>tripTitle.current);
  const presence=usePrivateRead<{online:boolean}>(async()=>{
    const result=await get<{online:boolean}>('/api/courier/presence');
    if(typeof result?.online!=='boolean')throw Error('Не удалось проверить статус линии');
    return result;
  },'courier-presence:'+(me?.id??'guest'),e=>e.type==='courier_presence_changed'||e.type==='connection_restored');
  const {busy,run}=useAction();
  const [selected,setSelected]=useState<string|null>(null);
  const checking=jobs.pendingData!==null;
  const snapshot=jobs.data??jobs.pendingData;
  const all=snapshot?.items??[];
  const active=all.filter(j=>LIVE.has(j.status));
  const current=active.find(j=>j.id===selected)||active[0]||null;
  const itemCount=snapshot?.totalUnits??null;
  const activeCount=snapshot?.total??null;
  const address=current?.deliveryAddress||null;
  const nav=checking?null:navigate(address);
  const confirmed=!!jobs.data;
  const unknown=jobs.error;
  const idleTitle=unknown?'Не удалось проверить назначения':confirmed?'Пока нет назначенных доставок':'Проверяем назначения';
  const emptyRoute=unknown?'Маршрут не подтверждён':confirmed?'Маршрут ещё не назначен':'Проверяем маршрут';
  const statusNote=unknown?'Повторите загрузку, чтобы узнать, есть ли доставки.':confirmed?'Новые назначения появятся после подтверждения диспетчером.':'Ждём ответ по вашим доставкам.';
  return <main className="approved-pc courier-pc" aria-label="Рабочий кабинет курьера">
    <header className="courier-pc-header">
      <div><small>TRAKSOS · КУРЬЕРСКАЯ ДОСТАВКА</small><h1>Рабочий стол</h1>
        <p>Рейсы, посылки и подтверждение получателя — в одном месте.</p></div>
      <button type="button" role="switch" className={'courier-pc-presence'+(presence.data?.online?' on':'')}
        aria-checked={!!presence.data?.online} disabled={!presence.data||busy}
        onClick={async()=>{if(!presence.data)return;const next=!presence.data.online;
          await run(()=>put('/api/courier/presence',{online:next}),null);
          void presence.reload();}}>
        <span className="courier-pc-light" aria-hidden="true"/>
        {!presence.data?(presence.error?'Статус не подтверждён':'Статус загружается'):presence.data.online?'На линии':'Не на линии'}
        <i aria-hidden="true"/></button>
      {presence.error&&<button type="button" className="btn ghost small" onClick={()=>void presence.reload()}>Повторить проверку статуса линии</button>}
    </header>
    <div className="courier-pc-grid">
      <div className="courier-pc-primary">
        <div className="courier-pc-stats">
          <a className="orange" href="#/courier/jobs"><span>▣</span><small>Активные рейсы</small><strong>{activeCount??'—'}</strong></a>
          <a className="teal" href="#/courier/jobs"><span>⬡</span><small>Посылки</small><strong>{itemCount??'—'}</strong></a>
          <a className="blue" href="#/courier/jobs"><span>⌖</span><small>Остановки</small><strong>{activeCount??'—'}</strong></a>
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
              <strong>{current?'Назначенные адреса':unknown?'Назначения не подтверждены':'Новые назначения'}</strong>
              {(jobs.error||manual.retrying)&&<p role={manual.retrying?'status':'alert'}>
                {manual.retrying?'Повторно загружаем рейсы…':'Не удалось загрузить рейсы.'}{' '}
                <button type="button" aria-disabled={manual.retrying||undefined} onClick={manual.retry}>Повторить</button></p>}
              {!snapshot&&!jobs.error&&!manual.retrying&&<p role="status">Загружаем назначения…</p>}
              {snapshot&&active.length===0&&<p>Пока нет назначенных доставок. Новые появятся после назначения диспетчером.</p>}
              {active.slice(0,5).map((job,i)=><button type="button" key={job.id}
                className={current?.id===job.id?'selected':''} onClick={()=>setSelected(job.id)}>
                <b>{i+1}</b><span><strong>Заказ №{job.orderNumber}</strong>
                <small>{job.deliveryAddress||'Адрес ещё не указан'}</small></span></button>)}
              {(activeCount??0)>5&&<a href="#/courier/jobs">Все активные доставки · {activeCount}</a>}
            </div>
          </div>
          {current?<><Progress stage={current.status}/>
            <div className="courier-pc-trip-actions">
              {checking?<span>Проверяем доставку…</span>:<a className="courier-pc-cta" href={'#/courier/jobs/'+encodeURIComponent(current.id)}>Продолжить доставку</a>}
              {nav&&<AddressNavigation address={address} className="courier-pc-secondary"/>}
            </div></>:<a className="courier-pc-cta" href="#/courier/jobs">Все мои доставки</a>}
        </section>
      </div>
      <aside className="courier-pc-side">
        <section className="courier-pc-route">
          <h2>{current?'Адреса доставок':unknown?'Назначения не подтверждены':confirmed?'Ожидание назначений':'Проверяем назначения'} <small>{current?'По текущим заказам':emptyRoute}</small></h2>
          <div className={"courier-pc-schematic"+(!current?" courier-pc-schematic--empty":"")} aria-label={current?'Список остановок, без автоматической прокладки маршрута':emptyRoute}>
            <span className="courier-pc-schematic-title">{current?'Доставки по заданиям':unknown?'Адреса не удалось проверить':confirmed?'Реальные адреса появятся после назначения':'Адреса уточняются'}</span>
            <div className="courier-pc-route-line">
              {active.length?active.slice(0,4).map((job,i)=><button key={job.id} type="button"
                className={current?.id===job.id?'selected':''} onClick={()=>setSelected(job.id)}
                aria-label={'Выбрать доставку '+job.orderNumber}>{i+1}</button>)
                :<span>{emptyRoute}</span>}
            </div>
            <small>{current?'Схема, не географическая карта. Порядок маршрута не рассчитывается.':statusNote}</small>
          </div>
        </section>
        <section className="courier-pc-order">
          <header><h2>{current?'Заказ №'+current.orderNumber:unknown?'Доставка не подтверждена':confirmed?'Нет текущей доставки':'Проверяем доставки'}</h2>
            {current&&<em>{STATUS[current.status]}</em>}</header>
          {current?<><div className="courier-pc-items"><span className="courier-pc-package">⬡</span>
            <div><strong>{current.items[0]?.name||'Запчасти'}</strong>
              <small>{current.items.reduce((n,it)=>n+(it.qty||0),0)} шт. · Позиций: {current.items.length}</small>
              {current.items.length>1&&<small>Остальное — в карточке доставки</small>}</div></div>
            <p><b>Адрес доставки</b><span>{address||'Не указан'}</span></p>
            <div className="courier-pc-actions">
              {checking?<span>Проверяем доставку…</span>:<a className="courier-pc-cta" href={'#/courier/jobs/'+encodeURIComponent(current.id)}>Открыть доставку</a>}
              {nav&&<AddressNavigation address={address} className="courier-pc-secondary"/>}
            </div>
            <a className="courier-pc-support" href="#/support">Связаться с поддержкой</a>
            <small className="courier-pc-notice">Вручение завершает покупатель после проверки кода — не курьер.</small>
          </>:<p>{confirmed?'Выберите назначенную доставку, когда она появится.':statusNote}</p>}
        </section>
        <a className="courier-pc-bot" href="#/trakbot" aria-label="Открыть TrakBot">
          <div><strong>TrakBot</strong><span>На связи, если нужна помощь!</span></div>
          <img src={APPROVED_VISUALS.trakbotHello} alt="Утверждённый TrakBot-грузовичок"/>
        </a>
      </aside>
    </div>
  </main>;
}
