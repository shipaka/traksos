import {useEffect,useRef,useState} from 'react';
import {get,post,fmtTime,onEvent,ApiError,getSessionEpoch} from '../api.ts';
import {Back,go,Loading,useMe,useToast} from '../ui.tsx';
import {flagNoticeReadFailure,markNoticeTarget,noticeReadFailureEvent,noticeReturnScope,readNoticeReturn,saveNoticeReturn} from './notificationHistoryReturn20261213.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {fleetMaintenanceNoticeRoute} from './fleetMaintenanceNoticeRoute.ts';
import {shopNoticeRoute} from './ledgerShopHistoryPresentation20261209.ts';

type Notice = {id:number;title?:string;body:string;kind:string;created_at:string;read_at:string|null;data?:{orderId?:string;ticketId?:string;bookingId?:string;requestId?:string;claimId?:string;caseId?:string;handoffId?:string;shopOrderId?:string;courierDeliveryId?:string;serviceVerification?:unknown;vehicleId?:string}};
type NoticePage = {unread:number;items:Notice[];nextBefore?:number|null};
const endpoint='/api/me/notifications';
const exactId=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const recordId=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
const serviceBookingTitles=new Set(['Новый запрос в сервис','Клиент ответил','Клиент отменил запись',
  'Клиент подтвердил работы','Клиент не согласен с работами','Выплата отправлена']);
function noticeDestination(n:Notice,roles:readonly string[],ownerId?:string|null):{path?:string;courier?:true;unavailable?:string}{
  const d=n.data;
  if(n.kind==='fleet_maintenance_due')return fleetMaintenanceNoticeRoute(d?.vehicleId,roles,ownerId);
  if(n.kind==='verification'){
    const ownsService=roles.includes('service');
    const performer=roles.includes('master')||roles.includes('tow');
    const verdict=d?.serviceVerification;
    const legacyApproved=n.title==='Сервис проверен'&&n.body==='СТО одобрена для работы. Публичная карта требует отдельной проверки адреса и вашего согласия.';
    const legacyRejected=n.title==='Проверка не пройдена'&&n.body==='Напишите в поддержку';
    if(verdict==='approved'||verdict==='rejected'||(verdict===undefined&&(legacyApproved||(legacyRejected&&ownsService&&!performer))))
      return ownsService?{path:'base/me'}:{unavailable:'Карточка проверки СТО недоступна в вашем кабинете.'};
    if(verdict!==undefined||(legacyRejected&&ownsService&&performer))
      return {unavailable:'Не удалось определить вид проверки. Откройте карточку СТО или документы исполнителя в соответствующем кабинете.'};
  }
  if(d?.caseId){
    if(exactId(d.caseId)&&(roles.includes('admin')||roles.includes('moderator')))return {path:'admin/case/'+d.caseId};
    return {unavailable:'Дело модерации недоступно в вашем кабинете.'};
  }
  if(d?.handoffId)return exactId(d.handoffId)?{path:'ecu-handoff/'+d.handoffId}:
    {unavailable:'Не удалось определить передачу ЭБУ. Откройте её из списка в кабинете.'};
  if(exactId(d?.claimId))return {path:'warranty/'+d.claimId};
  if(n.kind==='shop'&&roles.includes('courier')&&d?.shopOrderId)return {courier:true};
  const shop=shopNoticeRoute(n.kind,d?.shopOrderId);
  if(shop)return {path:shop};
  if(d?.bookingId){
    if(!recordId(d.bookingId))return {unavailable:'Не удалось определить точную запись СТО. Проверьте её в кабинете.'};
    // A provider notification with a known producer opens the provider card.
    // The common booking route resolves ownership itself for older events.
    return {path:(roles.includes('service')&&serviceBookingTitles.has(n.title??'')?'base/car/':'booking/')+d.bookingId};
  }
  if(n.kind==='normal'&&n.title==='Готовый страховой полис'){
    if(recordId(d?.requestId))return {path:'insurance/request/'+d.requestId};
    return {unavailable:'Не удалось определить страховое дело. Проверьте его в истории автомобиля.'};
  }
  if(exactId(d?.orderId))return {path:'order/'+d.orderId};
  if(exactId(d?.ticketId))return {path:'support/'+d.ticketId};
  if(n.kind==='verification')return {path:'work/docs'};
  if(n.kind==='balance')return {path:'work'};
  if(n.kind==='pricing')return {path:'profile'};
  return {};
}
const transient=(error:unknown)=>error instanceof ApiError&&(
  (error.status===0&&error.code==='network')||error.status===429||
  (error.status>=500&&error.status<=599)
);

// The enclosing session is keyed by account; each cursor page is separately
// keyed so old requests cannot update or navigate a different page.
export function NotificationHistory(){
  const {me}=useMe();
  const scope=noticeReturnScope(me?.id??'guest',getSessionEpoch());
  const [saved]=useState(()=>readNoticeReturn(scope));
  const [cursors,setCursors]=useState<(number|null)[]>(saved?.cursors??[null]);
  const returning=useRef(saved?.noticeId??null);
  const before=cursors[cursors.length-1];
  const resetFocus=()=>{returning.current=null;};
  return <NotificationPage key={String(before)} before={before} pageNumber={cursors.length}
    scope={scope} cursors={cursors} returning={returning} returnKey={saved?.key}
    older={cursor=>{resetFocus();setCursors(previous=>previous.includes(cursor)?previous:[...previous,cursor]);}}
    newer={()=>{resetFocus();setCursors(previous=>previous.length>1?previous.slice(0,-1):previous);}}
    newest={()=>{resetFocus();setCursors([null]);}}/>;
}

function NotificationPage({before,pageNumber,scope,cursors,returning,returnKey,older,newer,newest}:{
  before:number|null;pageNumber:number;scope:string;cursors:(number|null)[];
  returning:{current:number|null};returnKey?:string;older:(cursor:number)=>void;newer:()=>void;newest:()=>void
}){
  const {me}=useMe();
  const toast=useToast();
  const alive=useRef(false);
  const revision=useRef(0);
  const readLock=useRef(false);
  const loadingRef=useRef(true);
  const pendingRead=useRef(false);
  const refreshQueued=useRef(false);
  const navigationLock=useRef(false);
  const [data,setData]=useState<NoticePage|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [readError,setReadError]=useState('');
  const [returnReadFailed,setReturnReadFailed]=useState(()=>!!returnKey&&!!readNoticeReturn(scope)?.readFailed);
  const [returnMissing,setReturnMissing]=useState(false);
  const pageHeading=useRef<HTMLHeadingElement>(null);
  const rows=useRef<HTMLDivElement>(null);
  const [bulkResult,setBulkResult]=useState('');
  const [markingAll,setMarkingAll]=useState(false);
  const [openingId,setOpeningId]=useState<number|null>(null);
  const reload=async(eventRefresh=false):Promise<NoticePage|null>=>{
    if(!alive.current)return null;
    // Business-event bursts need one trailing read, not a series of
    // superseded requests. Explicit retry/write refresh remains a fence.
    if(eventRefresh&&pendingRead.current){refreshQueued.current=true;return null;}
    refreshQueued.current=false;pendingRead.current=true;
    const request=++revision.current;
    loadingRef.current=true;setLoading(true);setError(null);
    try{
      const result=await get<NoticePage>(endpoint+(before===null?'':'?before='+before));
      if(!alive.current||request!==revision.current)return null;
      setData(result);return result;
    }catch(e){
      if(!alive.current||request!==revision.current)return null;
      if(!transient(e))setData(null);
      setError(e instanceof Error?e.message:String(e));return null;
    }finally{
      if(alive.current&&request===revision.current){
        pendingRead.current=false;loadingRef.current=false;setLoading(false);
        if(refreshQueued.current)void reload(true);
      }
    }
  };
  useEffect(()=>{
    alive.current=true;
    void reload();
    // Notifier uses the original business event type (support, announcement,
    // order status, etc.). Coalesce a burst without dropping its final refresh.
    let timer:number|undefined;
    const schedule=()=>{
      if(timer!==undefined)return;
      timer=window.setTimeout(()=>{
        timer=undefined;
        void reload(true);
      },250);
    };
    const off=onEvent(schedule);
    window.addEventListener('online',schedule);
    window.addEventListener('focus',schedule);
    return ()=>{
      alive.current=false;revision.current++;pendingRead.current=false;refreshQueued.current=false;off();
      if(timer!==undefined)window.clearTimeout(timer);
      window.removeEventListener('online',schedule);
      window.removeEventListener('focus',schedule);
    };
  },[before]);
  useEffect(()=>{
    if(!returnKey)return;
    const fail=(event:Event)=>{
      if((event as CustomEvent).detail===returnKey&&readNoticeReturn(scope)?.key===returnKey)setReturnReadFailed(true);
    };
    window.addEventListener(noticeReadFailureEvent,fail);
    return ()=>window.removeEventListener(noticeReadFailureEvent,fail);
  },[returnKey,scope]);
  useEffect(()=>{
    if(returning.current===null)return;
    const stop=()=>{returning.current=null;};
    document.addEventListener('focusin',stop,true);
    document.addEventListener('pointerdown',stop,true);
    return ()=>{
      document.removeEventListener('focusin',stop,true);
      document.removeEventListener('pointerdown',stop,true);
    };
  },[returning]);
  useEffect(()=>{
    const id=returning.current;
    if(loading||error||!data||id===null)return;
    returning.current=null;
    const row=rows.current?.querySelector<HTMLButtonElement>('[data-notice-id="'+id+'"]');
    if(!row)setReturnMissing(true);
    if(document.activeElement!==document.body)return;
    const target=row??pageHeading.current;
    if(target){
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'center',behavior:'instant'});
      keepQueueControlVisible(target);
    }
  },[returning,loading,error,data]);
  const busy=loading||markingAll||openingId!==null;
  const nextBefore=data?.nextBefore;
  const canOlder=typeof nextBefore==='number'&&Number.isSafeInteger(nextBefore)&&nextBefore>0
    &&(before===null||nextBefore<before);
  const move=(fn:()=>void)=>{
    if(readLock.current||navigationLock.current||loadingRef.current||busy)return;
    navigationLock.current=true;fn();
  };
  const open=async(n:Notice)=>{
    if(readLock.current||navigationLock.current||loadingRef.current||busy||error)return;
    const target=noticeDestination(n,me?.roles??[],me?.owner_id);
    setReadError('');setBulkResult('');
    if(target.unavailable){setReadError(target.unavailable);return;}
    readLock.current=true;
    if(target.path){
      navigationLock.current=true;
      const session=getSessionEpoch();
      const checkpoint=saveNoticeReturn(scope,cursors,n.id);
      // This write is independent of opening the exact, access-checked page.
      if(!n.read_at)void post(endpoint+'/'+n.id+'/read').then(()=>{
        if(getSessionEpoch()===session)window.dispatchEvent(new Event('traksos:notifications-read'));
      }).catch(e=>{
        if(getSessionEpoch()===session&&(!(e instanceof ApiError)||e.code!=='session_changed')){
          flagNoticeReadFailure(checkpoint);
          toast('Не удалось отметить уведомление прочитанным. Его можно открыть снова из истории.');
        }
      });
      go(target.path);
      markNoticeTarget(checkpoint,'#/'+target.path);
      return;
    }
    setOpeningId(n.id);
    try{
      if(!n.read_at){
        try{
          await post(endpoint+'/'+n.id+'/read');
          if(!alive.current)return;
          window.dispatchEvent(new Event('traksos:notifications-read'));
          void reload();
        }catch{
          if(alive.current)setReadError('Не удалось отметить уведомление прочитанным. Повторите после восстановления связи.');
        }
      }
      if(!alive.current)return;
      if(target.courier){
        // Old inbox entries contain only a shop order ID. Never treat it as a
        // delivery ID; resolve against the existing courier-scoped read.
        try{
          const explicit=n.data?.courierDeliveryId;
          const jobs=explicit?[await get('/api/courier/jobs/'+encodeURIComponent(explicit))]:await get<{id:string;shopOrderId:string}[]>('/api/courier/jobs');
          if(!alive.current)return;
          const job=jobs.find(j=>j.shopOrderId===n.data?.shopOrderId&&typeof j.id==='string'&&j.id);
          if(job){
            saveNoticeReturn(scope,cursors,n.id);
            go('courier/jobs/'+encodeURIComponent(job.id));
          }
          else setReadError('Доставка не найдена в доступном списке. Откройте «Мои доставки» и проверьте историю.');
        }catch{if(alive.current)setReadError('Не удалось открыть доставку. Возможно, назначение изменилось или нет связи. Проверьте «Мои доставки».');}
      }
    }finally{
      readLock.current=false;
      if(alive.current)setOpeningId(null);
    }
  };
  const markAll=async()=>{
    if(readLock.current||navigationLock.current||loadingRef.current||busy||error||!data?.unread)return;
    readLock.current=true;setMarkingAll(true);setReadError('');setBulkResult('');
    try{
      await post(endpoint+'/read');
      if(!alive.current)return;
      window.dispatchEvent(new Event('traksos:notifications-read'));
      await reload();
    }catch(reason){
      if(!alive.current)return;
      if(reason instanceof ApiError&&(reason.status===401||reason.status===403||reason.code==='session_changed')){
        setData(null);setError('Список больше недоступен. Повторите проверку.');
        return;
      }
      // A lost response cannot tell us whether the intent was applied.
      // Read once, never replay the write automatically.
      const current=await reload();
      if(!alive.current)return;
      if(current){
        window.dispatchEvent(new Event('traksos:notifications-read'));
        setBulkResult(current.unread===0?'Повторная проверка: непрочитанных нет.':
          'Повторная проверка: непрочитанных во всей истории — '+current.unread+'.');
      }else setReadError('Не удалось подтвердить отметку. Обновите список перед повтором.');
    }finally{
      readLock.current=false;
      if(alive.current)setMarkingAll(false);
    }
  };
  return <main>
    <Back to=""/>
    <div className="between notifications-header"><h1 ref={pageHeading} tabIndex={-1}>Уведомления</h1>
      <button type="button" className="btn ghost small" disabled={busy||!!error||!data?.unread}
        aria-describedby="notification-bulk-scope"
        onClick={()=>void markAll()}>Прочитать все{data?.unread?' · '+data.unread:''}</button>
    </div>
    <p className="note" id="notification-bulk-scope">Отметка действует на всю историю. Время местное, по настройкам устройства.</p>
    {readError&&<p className="err" role="alert">{readError}</p>}
    {returnReadFailed&&<p className="note" role="status">Предыдущую отметку прочтения не удалось подтвердить. Повторно отметка не отправлялась.</p>}
    {returnMissing&&<p className="note" role="status">Ранее открытого уведомления больше нет на этой странице.</p>}
    {bulkResult&&<p className="note" role="status">{bulkResult}</p>}
    {markingAll&&<p className="note" role="status">Отмечаем все уведомления…</p>}
    {loading&&data&&!error&&<p className="note" role="status">Обновляем уведомления… Действия станут доступны после проверки.</p>}
    {error&&<div className="stack" role="alert">
      <b>Не удалось обновить уведомления</b>
      <p>{error}</p>
      {data&&<p className="note">Последний полученный список, сейчас только для просмотра.</p>}
      <button type="button" className="btn ghost small" onClick={()=>void reload()}>Повторить загрузку уведомлений</button>
    </div>}
    {!data?(!error&&<Loading/>):!data.items.length?<div className="empty">{pageNumber>1?
      'Более старых уведомлений нет. Вернитесь к более новым.':'Пока ничего'}</div>:<div className="rows" ref={rows}>
      {data.items.map(n=><button type="button" key={n.id} data-notice-id={n.id} className="list-item"
        aria-label={'Уведомление: '+(n.title??'TrakSOS')+'. '+(n.read_at?'Прочитано':'Не прочитано')+
          (typeof n.body==='string'&&n.body.trim()?'. '+n.body.trim():'')}
        aria-busy={openingId===n.id}
        disabled={busy||!!error} style={{width:'100%',background:n.read_at?'transparent':'var(--accent-soft)',border:0,textAlign:'left',color:'inherit',opacity:error?1:undefined}}
        onClick={()=>void open(n)}>
        <div className="stack" style={{gap:2}}>
          <b style={{fontSize:14}}>{n.title??'TrakSOS'}</b>
          <span style={{fontSize:14}}>{n.body}</span>
          <span className="note"><time dateTime={n.created_at}>{fmtTime(n.created_at)}</time> · {n.read_at?'Прочитано':'Не прочитано'}</span>
          {openingId===n.id&&!n.read_at&&<span className="note" role="status">Отмечаем прочитанным…</span>}
        </div>
      </button>)}
    </div>}
    {(pageNumber>1||canOlder)&&<div className="stack">
      <span className="note">Страница {pageNumber}</span>
      {pageNumber>1&&<button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>move(newer)}>Более новые</button>}
      {pageNumber>2&&<button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>move(newest)}>К последним уведомлениям</button>}
      {canOlder&&<button type="button" className="btn ghost small" disabled={busy||!!error}
        onClick={()=>move(()=>older(nextBefore!))}>Более старые</button>}
    </div>}
  </main>;
}
