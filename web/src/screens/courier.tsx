import {COURIER_PICKUP_REASONS,canReportCourierPickupIssue,courierPickupHelpHref} from './courierPickupSupport20261216.ts';
import {normalizeHandoffCode} from './warrantyCourierQa20261210.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {useExplicitQueueRetry} from './explicitQueueRetry20261213.ts';
import {useDetailRetryFocus} from './detailRetryFocus20261212.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {keepPartnerSearchVisible} from './partnerQueueSearchFocus20261211.ts';
import {AddressNavigation} from './AddressNavigation.tsx';
import {addressMapLinks} from './destinationPoint.ts';
/* Real courier role: approved 20 Nov twin Android screens. Never fake stops,
 * codes, locations, contact numbers, payments or customer receipt.
 */
import {useEffect,useLayoutEffect,useRef,useState,type MouseEvent,type RefObject} from 'react';
import {get,put,post,onEvent,ApiError} from '../api.ts';
import {useCourierQueueRead,type CourierQueueView} from './courierQueueRead.ts';
import {useReturnedQueueFocus,type QueueReturnFocus} from './partnerQueueNavigation20261210.tsx';
import {rememberCourierQueueReturn,takeCourierQueueReturn} from '../courierQueueReturn20261213.ts';
import {useAction,useLoad,useMe} from '../ui.tsx';
import './courierApproved20261120.css';

type CourierStatus='assigned'|'picked_up'|'en_route'|'arrived'|'code_verified'|'received'|'cancelled';
type PackageItem={productId:string;name:string;qty:number;article?:string|null};
type CourierJob={
  id:string;shopOrderId:string;orderNumber:number;status:CourierStatus;
  items:PackageItem[];deliveryAddress:string|null;vehicle?:any;
  codeVerified:boolean;receivedAt:string|null;updatedAt:string;
  codeAttemptsRemaining:number;
};
const CURRENT=new Set(['assigned','picked_up','en_route','arrived','code_verified']);
const STATUS:Record<CourierStatus,string>={
  assigned:'Назначен',picked_up:'Забрал',en_route:'В пути',
  arrived:'На месте',code_verified:'Код проверен',received:'Вручено',cancelled:'Отменено'
};
const NEXT:Partial<Record<CourierStatus,{status:CourierStatus;label:string}>>={
  assigned:{status:'picked_up',label:'Забрал отправление'},
  picked_up:{status:'en_route',label:'В пути'},
  en_route:{status:'arrived',label:'Я на месте'}
};
function directions(address:string|null){
  return addressMapLinks(address)?.routeUrl??null;
}
/** Carton with visible folded flaps and sealing tape, not the old empty ▣
 * glyph. One consistent small vector for the approved courier workspace. */
function CourierParcelGlyph(){
  return <svg className="courier-parcel-glyph" viewBox="0 0 100 96"
    role="img" aria-label="Посылка" xmlns="http://www.w3.org/2000/svg">
    <path d="M10 29 50 10 90 29 50 49Z" fill="#ffb15c" stroke="#fbd0a0" strokeWidth="2.5" strokeLinejoin="round"/>
    <path d="M10 29 50 49v36L10 65Z" fill="#c75d21" stroke="#ffa15b" strokeWidth="2.5" strokeLinejoin="round"/>
    <path d="M50 49 90 29v36L50 85Z" fill="#f18a35" stroke="#ffc083" strokeWidth="2.5" strokeLinejoin="round"/>
    <path d="M35 17 74 37v14l-11 6V43L25 23Z" fill="#ffdfb0" opacity=".96"/>
    <path d="M50 49v36" stroke="#7f3919" strokeWidth="2" opacity=".55"/>
    <path d="M19 57 30 62M19 62l8 4" stroke="#ffe4ba" strokeWidth="2" strokeLinecap="round" opacity=".9"/>
  </svg>;
}
function CourierProgress({status}:{status:CourierStatus}){
  if(status==='cancelled')return <ol className="courier-progress courier-progress--terminal" aria-label="Этапы доставки"><li className="current" aria-current="step"><span aria-hidden="true">—</span><small>Отменено</small></li></ol>;
  const stages:CourierStatus[]=['assigned','picked_up','en_route','arrived','code_verified','received'];
  const index=stages.indexOf(status);
  return <ol className="courier-progress" aria-label="Этапы доставки">
    {stages.map((step,i)=><li key={step}
      className={i<index?'passed':i===index?'current':''}
      aria-current={i===index?'step':undefined}>
      <span aria-hidden="true">{i<index?'✓':i+1}</span><small>{STATUS[step]}</small>
    </li>)}
  </ol>;
}
function CourierStatusSwitch(){
  const {me,mode}=useMe();
  const scope='courier-availability:'+JSON.stringify([me?.id,mode]);
  const p=usePrivateRead(async()=>{
    const result=await get<{online:boolean}>('/api/courier/presence');
    if(typeof result?.online!=='boolean')throw Error('Не удалось проверить статус линии');
    return result;
  },scope,e=>e.type==='courier_presence_changed'||e.type==='connection_restored');
  const toggle=useRef<HTMLButtonElement>(null);
  const manual=useExplicitQueueRetry(scope,p.loading,!!p.data,!!p.error,p.reload,()=>toggle.current);
  const {busy,run}=useAction();
  const [reconciling,setReconciling]=useState(false);
  const writeLock=useRef(false);
  // A failed presence GET must not impersonate "offline" indefinitely.
  // Let the courier recover without leaving the workspace.
  if(p.error||manual.retrying&&!p.data)return <span className="courier-presence-error" role={manual.retrying?'status':'alert'}>
      {manual.retrying?'Проверяем статус линии…':'Не удалось проверить статус линии'}
      <button type="button" className="courier-switch" aria-disabled={manual.retrying||undefined} onClick={manual.retry}>
        {manual.retrying?'Проверяем…':'Повторить'}
      </button>
    </span>;
  return <button ref={toggle} type="button" role="switch" className={'courier-switch'+(p.data?.online?' is-on':'')}
    aria-label="Доступность курьера для новых доставок"
    aria-checked={!!p.data?.online} disabled={busy||reconciling||!p.data}
    onClick={async()=>{
      if(writeLock.current||!p.data||p.error)return;
      writeLock.current=true;setReconciling(true);
      try{
        await run(()=>put('/api/courier/presence',{online:!p.data?.online}),
          p.data.online?'Вы не на линии':'Вы на линии');
        // Even a lost PUT response may have changed the server state.
        await p.reload();
      }finally{writeLock.current=false;setReconciling(false);}
    }}>
    <span aria-hidden="true" className="courier-presence-dot"/>
    {reconciling?'Сверяем статус…':p.data?(p.data.online?'На линии':'Не на линии'):'Проверяем статус…'} <span aria-hidden="true" className="courier-switch-track"/>
  </button>;
}
function CourierJobLink({job,focus=false,onOpen}:{job:CourierJob;focus?:boolean;onOpen?:(event:MouseEvent<HTMLAnchorElement>)=>void}){
  const itemCount=job.items.reduce((n,i)=>n+(i.qty||0),0);
  const url='#/courier/jobs/'+encodeURIComponent(job.id);
  return <article className={'courier-trip'+(focus?' focus':'')}>
    <div className="courier-trip-title">
      <strong>Доставка №{job.orderNumber}</strong><span className="courier-trip-state">{STATUS[job.status]}</span>
    </div>
    <div className="courier-trip-content">
      <span className="courier-trip-illustration"><CourierParcelGlyph/></span>
      <div><b>{itemCount} ед. · Позиций: {job.items.length}</b>
        <small>{job.items.map(i=>i.name).slice(0,2).join(', ')||'Содержимое в карточке заказа'}</small></div>
    </div>
    <div className="courier-trip-address"><b>⌖</b><span>{job.deliveryAddress||'Адрес в заявке ещё не указан'}</span></div>
    <CourierProgress status={job.status}/>
    <a className={"courier-primary"+(focus?" courier-home-open":"")} href={url} onClick={onOpen} data-courier-home-result={focus||undefined}
      onFocus={e=>{if(focus)keepQueueControlVisible(e.currentTarget);}}>Открыть доставку <span aria-hidden="true">›</span></a>
  </article>;
}
type QueueView=CourierQueueView;
type CourierQueueFocus={key:string;origin:HTMLElement};
const courierQueueKey=(view:QueueView,page:number,number:string)=>JSON.stringify([view,page,number]);
function CourierQueue({scope}:{scope:string}){
  const [view,setView]=useState<QueueView>('active');
  const [page,setPage]=useState(1);
  const [draft,setDraft]=useState('');
  const [number,setNumber]=useState('');
  const [initialized,setInitialized]=useState(false);
  const [returnFocus,setReturnFocus]=useState<QueueReturnFocus|null>(null);
  const queueHost=useRef<HTMLElement>(null);
  useEffect(()=>{
    const saved=takeCourierQueueReturn(scope);
    if(saved){
      setView(saved.view);setPage(saved.page);setDraft(saved.number);setNumber(saved.number);
      setReturnFocus({key:courierQueueKey(saved.view,saved.page,saved.number),href:'#/courier/jobs/'+encodeURIComponent(saved.id)});
    }
    setInitialized(true);
  },[scope]);
  const input=useRef<HTMLInputElement>(null);
  const queueFocus=useRef<CourierQueueFocus|null>(null);
  const select=(next:QueueView)=>{setView(next);setNumber(draft);setPage(1);};
  return <main ref={queueHost} className="courier-android" aria-label="Рабочий кабинет курьера TrakSOS">
    <div className="courier-role"><b>Курьер TrakSOS</b><CourierStatusSwitch/></div>
    <h1 tabIndex={-1} data-queue-return-heading>Мои доставки</h1>
    <div className="row partner-queue-filters" role="group" aria-label="Разделы доставок">
      <button type="button" className="chip" aria-pressed={view==='active'} onClick={()=>select('active')}>Активные</button>
      <button type="button" className="chip" aria-pressed={view==='history'} onClick={()=>select('history')}>История</button>
    </div>
    <form className="stack" onSubmit={e=>{e.preventDefault();setNumber(draft);setPage(1);}}>
      <label className="stack">Номер заказа<input ref={input} onFocus={e=>keepPartnerSearchVisible(e.currentTarget)} className="field" type="search" inputMode="numeric"
        maxLength={10} value={draft} onChange={e=>setDraft(e.target.value.replace(/\D/g,'').slice(0,10))}/></label>
      <div className="row"><button type="submit" className="btn ghost small">Найти</button>
        {(draft||number)&&<button type="button" className="btn ghost small" onClick={()=>{input.current?.focus();setDraft('');setNumber('');setPage(1);}}>Сбросить</button>}</div>
    </form>
    {draft!==number&&<p className="note" role="status">Поиск изменён; сейчас показан {number?'номер '+number:'весь список'}. Нажмите «Найти» или выберите раздел.</p>}
    {initialized&&<CourierQueuePage key={courierQueueKey(view,page,number)} view={view} page={page}
      number={number} move={setPage} focus={queueFocus} host={queueHost} returned={returnFocus}
      clearReturn={()=>setReturnFocus(null)} onOpen={(event,id)=>rememberCourierQueueReturn(event,{scope,id,view,page,number})}/>}
  </main>;
}
function CourierQueuePage({view,page,number,move,focus,host,returned,clearReturn,onOpen}:{
  view:QueueView;page:number;number:string;move:(page:number)=>void;focus:RefObject<CourierQueueFocus|null>;
  host:RefObject<HTMLElement|null>;returned:QueueReturnFocus|null;clearReturn:()=>void;
  onOpen:(event:MouseEvent<HTMLAnchorElement>,id:string)=>void;
}){
  const current=useCourierQueueRead<CourierJob>(view,page,number);
  const status=useRef<HTMLParagraphElement>(null),retry=useRef<HTMLButtonElement>(null);
  const key=courierQueueKey(view,page,number);
  useReturnedQueueFocus(host,returned,key,!!current.data,clearReturn);
  const keyboardTarget=(e:MouseEvent<HTMLButtonElement>,targetPage:number)=>{
    focus.current=e.detail===0?{key:courierQueueKey(view,targetPage,number),origin:e.currentTarget}:null;
  };
  const go=(e:MouseEvent<HTMLButtonElement>,target:number)=>{keyboardTarget(e,target);move(target);};
  useLayoutEffect(()=>{
    const f=focus.current;
    if(!f||f.key!==key||(!current.data&&!current.error))return;
    focus.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==f.origin)return;
    const target=current.error?retry.current:status.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
  },[key,current.data,current.error,focus]);
  const data=current.data;
  const pages=data?Math.max(1,Math.ceil(data.total/data.pageSize)):null;
  const outOfRange=pages!==null&&page>pages;
  return <>
    {current.error?<section className="courier-trip" role="alert">
      Не удалось загрузить доставки
      <button ref={retry} className="courier-primary" type="button" onClick={e=>{keyboardTarget(e,page);current.reload();}}>Повторить</button>
    </section>:!data?<section className="courier-trip" role="status">Загружаем доставки…</section>:<>
      <p ref={status} className="note" role="status" tabIndex={-1}>
        {outOfRange?`Найдено: ${data.total} · Страница ${page} больше недоступна. Последняя доступная: ${pages}.`:`Найдено: ${data.total} · страница ${page} из ${pages}`}
      </p>
      {!outOfRange&&(data.items.length?data.items.map(j=><CourierJobLink job={j} key={j.id} onOpen={event=>onOpen(event,j.id)}/>):
        <section className="courier-trip">В этом разделе доставок не найдено.</section>)}
    </>}
    {(page>1||data)&&<nav className="row" aria-label="Страницы доставок">
      <button type="button" className="btn ghost small" disabled={page===1}
        onClick={e=>go(e,outOfRange?pages!:page-1)}>{outOfRange?'К последней доступной странице':'Предыдущая страница'}</button>
      <button type="button" className="btn ghost small" disabled={pages===null||page>=pages} onClick={e=>go(e,page+1)}>Следующая страница</button>
    </nav>}
  </>;
}
export function CourierDesk({section='home'}:{section?:'home'|'jobs'|'chat'}={}){
  const {me}=useMe();
  return section==='jobs'?<CourierQueue key={me?.id??'guest'} scope={me?.id??''}/>:
    <CourierDeskHome key={(me?.id??'guest')+':'+section} section={section}/>;
}
function CourierDeskHome({section}:{section:'home'|'chat'}){

  const tasks=useCourierQueueRead<CourierJob>('active',1,'');
  const results=useRef<HTMLElement>(null);
  const statusHeading=useRef<HTMLHeadingElement>(null);
  const manual=useExplicitQueueRetry(section,tasks.loading,!!tasks.data,tasks.error,tasks.reload,
    ()=>results.current?.querySelector<HTMLElement>('[data-courier-home-result]')??statusHeading.current);
  const unresolved=tasks.error||manual.retrying&&!tasks.data;
  const retryMessage=unresolved?<section className="courier-trip" role={manual.retrying?'status':'alert'}>
    {manual.retrying?'Повторно загружаем доставки…':'Не удалось загрузить доставки'}
    <button className="courier-primary" type="button" aria-disabled={manual.retrying||undefined} onClick={manual.retry}
      onFocus={e=>keepQueueControlVisible(e.currentTarget)}>Повторить</button>
  </section>:null;
  // A failed refresh must not present previous delivery addresses as current.
  const list=tasks.error?[]:tasks.data?.items??[];
  const active=list.filter(j=>CURRENT.has(j.status));
  const current=active[0];
  const packages=tasks.data?.totalUnits??null;
  const activeCount=tasks.data?.total??null;
  return <main ref={results} className="courier-android" aria-label="Рабочий кабинет курьера TrakSOS">
    <div className="courier-role"><b><span className="courier-role-parcel" aria-hidden="true"><CourierParcelGlyph/></span> Курьер TrakSOS</b><CourierStatusSwitch/></div>
    <h1 ref={statusHeading} tabIndex={-1}>{section==='chat'?'Связь по доставкам':'Рабочий стол'}</h1>
    {section==='chat'?<>
      <p className="courier-muted">Сообщения с получателем пока не подключены. Вопросы по доставке решает поддержка TrakSOS — без раскрытия личных телефонов.</p>
      <a href="#/support" className="courier-primary">Открыть обращения в поддержку</a>
      {retryMessage??(!tasks.data?<p role="status">Загружаем доставки…</p>:active.length===0?<p>Назначенных доставок нет.</p>:null)}
      {active.map(j=><a className="courier-list-row" href={'#/courier/jobs/'+encodeURIComponent(j.id)} key={j.id}
        data-courier-home-result onFocus={e=>keepQueueControlVisible(e.currentTarget)}>
        Доставка №{j.orderNumber} · {STATUS[j.status]} <span aria-hidden="true">›</span></a>)}
      {!tasks.error&&tasks.data&&(activeCount??0)>active.length&&<a href="#/courier/jobs" className="courier-list-row">Все активные доставки · {activeCount}</a>}
    </>:<>
      {section==='home'&&<div className="courier-overview">
        <a href="#/courier/jobs"><small>Мои доставки</small><strong>{activeCount??'—'}</strong></a>
        <a href="#/courier/jobs"><small>Посылки</small><strong>{packages??'—'}</strong></a>
      </div>}
      {retryMessage??(!tasks.data?<section className="courier-trip" role="status"><b>Загружаем текущие доставки…</b></section>:
        current
          ? <><CourierJobLink job={current} focus/>
             {(activeCount??0)>1&&<a className="courier-list-row" href="#/courier/jobs">
               Другие доставки · {(activeCount??0)-1} <span aria-hidden="true">›</span></a>}</>
          : <section className="courier-trip"><b>Назначенных доставок нет</b>
              <p>Новые доставки появятся здесь после назначения диспетчером. Нет выдуманных маршрутов без назначенной доставки.</p></section>)}
      {current&&section==='home'&&directions(current.deliveryAddress)&&
        <div className="courier-main-actions">
          <AddressNavigation key={current.id} address={current.deliveryAddress} className="courier-navigation"/>
        </div>}
    </>}
  </main>;
}
export function CourierDelivery({id}:{id:string}){
  const {me}=useMe();
  // A route/account switch must drop the prior order's 6-digit input
  // and any late async GET response for that order.
  return <CourierDeliveryForJob key={(me?.id??'guest')+':'+id} id={id}/>;
}
type CourierDeliveryRead={kind:'found';job:CourierJob}|{kind:'unavailable'};
function CourierDeliveryForJob({id}:{id:string}){
  const d=useLoad<CourierDeliveryRead>(async()=>{
    try{return {kind:'found',job:await get<CourierJob>('/api/courier/jobs/'+encodeURIComponent(id))};}
    catch(e){
      if(e instanceof ApiError&&(e.status===403||e.status===404))return {kind:'unavailable'};
      throw e;
    }
  },[id]);
  const {busy,run}=useAction();
  const [code,setCode]=useState('');
  const verifyingCode=useRef(false);
  const [stale,setStale]=useState(()=>!navigator.onLine);
  const staleRef=useRef(!navigator.onLine);
  const [refreshing,setRefreshing]=useState(false);
  const refreshLock=useRef(false),refreshQueued=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;refreshQueued.current=false;};},[]);
  const refresh=async(background=false)=>{
    if(!alive.current)return;
    if(refreshLock.current){if(background)refreshQueued.current=true;return;}
    refreshLock.current=true;setRefreshing(true);
    try{do{refreshQueued.current=false;await d.reload();}while(alive.current&&refreshQueued.current);}
    finally{refreshLock.current=false;if(alive.current)setRefreshing(false);}
  };
  const shopOrderId=d.data?.kind==='found'?d.data.job.shopOrderId:undefined;
  useEffect(()=>onEvent(e=>{
    // A shop event identifies the order, not the courier delivery. A new
    // assignment on the same route must not lock this order's handoff form.
    // The first socket open is not a reconnection. This card already starts
    // its initial GET; queuing a duplicate can outrun an explicit retry.
    if((e.type==='connection_restored'&&e.reconnected!==false)||(e.type==='shop'&&
      (!shopOrderId||e.shopOrderId==null||e.shopOrderId===shopOrderId)))void refresh(true);
  }),[d.reload,shopOrderId]);
  useEffect(()=>{
    const offline=()=>{staleRef.current=true;setStale(true);};
    const online=()=>{if(staleRef.current)void refresh(true);};
    let httpWasOffline=false;
    const connection=(e:Event)=>{
      const onlineSignal=(e as CustomEvent).detail?.online;
      if(onlineSignal===false){httpWasOffline=true;offline();return;}
      if(onlineSignal!==true||!httpWasOffline)return;
      // Consume the transition even during a held read. Later HTTP responses
      // from unrelated screens are not a second restore, even after a 503.
      httpWasOffline=false;
      if(navigator.onLine&&!refreshLock.current)online();
    };
    window.addEventListener('offline',offline);window.addEventListener('online',online);
    window.addEventListener('traksos-connection',connection);
    return ()=>{window.removeEventListener('offline',offline);window.removeEventListener('online',online);window.removeEventListener('traksos-connection',connection);};
  },[d.reload]);
  useEffect(()=>{if(d.data?.kind==='found'&&!d.error&&navigator.onLine){staleRef.current=false;setStale(false);}},[d.data,d.error]);
  const job=!d.error&&d.data?.kind==='found'?d.data.job:null;
  const unavailable=!d.error&&d.data?.kind==='unavailable';
  const caseRetry=useDetailRetryFocus(id,refreshing,!!job||unavailable,!!d.error);
  const next=job&&NEXT[job.status];
  const codeAttemptsExhausted=job?.codeAttemptsRemaining===0;
  const codeControlsLocked=busy||stale||refreshing||codeAttemptsExhausted;
  const nav=job&&!stale&&!refreshing&&CURRENT.has(job.status)&&directions(job.deliveryAddress);
  const advance=async(status:CourierStatus)=>{
    if(!job||stale||refreshing)return;
    await run(()=>post('/api/courier/jobs/'+encodeURIComponent(id)+'/stage',{status}),
      'Этап доставки обновлён');
    // A transport failure is not proof that the stage was not saved.
    // Fence further writes until a fresh GET succeeds; never auto-repeat POST.
    staleRef.current=true;setStale(true);
    await refresh(true);
  };
  return <main className="courier-android courier-detail" aria-label="Карточка курьерской доставки">
    <a className="courier-back" href="#/courier/jobs">← К моим доставкам</a>
    {unavailable?<section className="courier-trip" aria-labelledby="courier-unavailable-title">
      <h1 id="courier-unavailable-title" ref={caseRetry.title} tabIndex={-1}>Доставка больше недоступна</h1>
      <p>Проверьте актуальные задания в своём списке доставок.</p>
      <a className="courier-primary" href="#/courier/jobs">Открыть мои доставки</a>
    </section>:!job?<section className="courier-trip" role={d.error?'alert':'status'}>
      <b>{d.error?'Не удалось обновить назначенную доставку':'Загружаем назначенную доставку…'}</b>
      {d.error&&<><button className="courier-primary" type="button" aria-disabled={refreshing} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>{
        if(refreshLock.current)return;
        caseRetry.remember(e.currentTarget);void refresh();
      }}>Повторить загрузку</button>{refreshing&&<span role="status"> Повторно загружаем доставку…</span>}</>}
    </section>:<>
      <h1 ref={caseRetry.title} tabIndex={-1}>Доставка №{job.orderNumber}</h1>
      <span className="courier-trip-state">{STATUS[job.status]}</span>
      {(stale||refreshing)&&<div className="banner warn" role="status">Связь или актуальность доставки не подтверждена. Адрес и статус на момент последней загрузки.
        <button type="button" className="btn ghost small" disabled={refreshing} onClick={()=>void refresh()}>Проверить актуальность</button></div>}
      {job.status==='arrived'&&<section className="courier-trip courier-code">
        <strong className="courier-section-title">Код вручения</strong>
        <p>Попросите получателя открыть магазин TrakSOS → История покупок → Код вручения. Введите его шесть цифр.</p>
        <input type="text" className="courier-code-input" inputMode="numeric" pattern="[0-9]*"
          autoComplete="one-time-code" aria-label="Шестизначный код вручения"
          placeholder="• • • • • •" value={code} disabled={codeControlsLocked}
          aria-describedby={codeAttemptsExhausted?'courier-code-exhausted':undefined}
          onFocus={e=>keepQueueControlVisible(e.currentTarget)}
          onChange={e=>setCode(normalizeHandoffCode(e.target.value))}/>
        <button className="courier-primary courier-wide" type="button" disabled={codeControlsLocked||code.length!==6}
          onClick={async()=>{
            if(codeControlsLocked||staleRef.current||refreshLock.current||verifyingCode.current||code.length!==6)return;
            verifyingCode.current=true;
            try{
              await run(()=>post('/api/courier/jobs/'+encodeURIComponent(id)+'/verify',{code}),
                'Код проверен — ожидаем подтверждение получателя');
            }finally{
              try{
                if(alive.current){setCode('');staleRef.current=true;setStale(true);await refresh(true);}
              }finally{verifyingCode.current=false;}
            }
          }}>Проверить код вручения</button>
        {codeAttemptsExhausted
          ? <small id="courier-code-exhausted" role="status">Попытки исчерпаны. Обратитесь в поддержку по этой доставке.</small>
          : <small>Осталось попыток: {job.codeAttemptsRemaining}. Код не закрывает заказ автоматически.</small>}
      </section>}
      {job.status==='code_verified'&&<section className="courier-trip courier-waiting">
        <strong>Код проверен</strong>
        <p>Ожидаем отдельное подтверждение фактического получения от покупателя. Курьер не может завершить заказ самостоятельно.</p>
        <button type="button" className="courier-navigation" disabled={busy||refreshing} onClick={()=>void refresh()}>{refreshing?'Проверяем статус…':'Обновить статус'}</button>
      </section>}
      <section className="courier-trip">
        <strong className="courier-section-title">Содержимое отправления</strong>
        {job.items.map(i=><div className="courier-item" key={i.productId}>
          <span className="courier-item-icon" aria-hidden="true">▤</span>
          <div><b>{i.name}</b><small>{i.article?'Артикул: '+i.article+' · ':''}Количество: {i.qty}</small></div>
        </div>)}
        <div className="courier-trip-address"><b>⌖</b>
          <span><small>Пункт доставки</small>{job.deliveryAddress||'Уточните адрес у диспетчера'}</span></div>
        <CourierProgress status={job.status}/>
      </section>
      {next&&<button className="courier-primary courier-wide" type="button" disabled={busy||stale||refreshing}
        onClick={()=>advance(next.status)}>{next.label}</button>}
      {canReportCourierPickupIssue(job.status,!stale&&!refreshing)&&<details className="courier-trip">
        <summary>Не удалось забрать отправление</summary>
        <p>Выберите причину. Откроется черновик обращения в поддержку по этой доставке. Пока отправление у склада, не отмечайте, что забрали его.</p>
        <div className="row">{COURIER_PICKUP_REASONS.map(reason=><a key={reason.id} className="btn ghost small" href={courierPickupHelpHref(job.id,reason.id)}>{reason.label}</a>)}</div>
      </details>}
      {nav&&<AddressNavigation key={job.id} address={job.deliveryAddress} className="courier-navigation"/>}
      {job.status==='received'&&<section className="courier-trip courier-waiting">
        <strong>Вручение подтверждено покупателем</strong>
        <p>Доставка закрыта. Подтверждение сохранено в истории заказа.</p>
        {job.receivedAt&&Number.isFinite(Date.parse(job.receivedAt))&&<p>Получено: {new Date(job.receivedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})} МСК</p>}
      </section>}
      {job.status==='cancelled'&&<section className="courier-trip courier-waiting"><strong>Доставка отменена</strong><p>Дальнейшие действия по доставке недоступны.</p></section>}
      <a href={job.status==='received'||job.status==='cancelled'?'#/support':'#/support/new?delivery='+encodeURIComponent(job.id)} className="courier-support">Связаться с поддержкой по доставке</a>
    </>}
  </main>;
}
