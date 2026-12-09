import {useEffect,useRef,useState} from 'react';
import {get,post,fmtTime,onEvent,ApiError,getSessionEpoch} from '../api.ts';
import {Back,go,Loading,useMe,useToast} from '../ui.tsx';
import {shopNoticeRoute} from './ledgerShopHistoryPresentation20261209.ts';
import {additionalNoticeDestination,legacyNoticeDestination,noticeReadLabel,mayRetainNotificationSnapshot,allReadResult,type HistoryNotice as Notice} from './notificationReadPresentation20261209.ts';
type NoticePage = {unread:number;items:Notice[];nextBefore?:number|null};
const endpoint='/api/me/notifications';

// The enclosing session is keyed by account; each cursor page is separately
// keyed so old requests cannot update or navigate a different page.
export function NotificationHistory(){
  const [cursors,setCursors]=useState<(number|null)[]>([null]);
  const before=cursors[cursors.length-1];
  return <NotificationPage key={String(before)} before={before} pageNumber={cursors.length}
    older={cursor=>setCursors(previous=>previous.includes(cursor)?previous:[...previous,cursor])}
    newer={()=>setCursors(previous=>previous.length>1?previous.slice(0,-1):previous)}
    newest={()=>setCursors([null])}/>;
}

function NotificationPage({before,pageNumber,older,newer,newest}:{
  before:number|null;pageNumber:number;older:(cursor:number)=>void;newer:()=>void;newest:()=>void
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
      if(!(e instanceof ApiError)||!mayRetainNotificationSnapshot(e.status,e.code))setData(null);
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
    readLock.current=true;setOpeningId(n.id);setReadError('');
    const additional=additionalNoticeDestination(n,me?.roles??[]);
    const courierNotice=n.kind==='shop'&&me?.roles.includes('courier')&&!!n.data?.shopOrderId;
    const destination=additional.path??(courierNotice?null:shopNoticeRoute(n.kind,n.data?.shopOrderId)??legacyNoticeDestination(n));
    const epoch=getSessionEpoch();
    const readFailure='Не удалось отметить уведомление прочитанным. Повторите после восстановления связи.';
    // Navigation must not depend on the latency of this independent write.
    // The global status event and toast are fenced to the original session.
    if(destination){
      if(!n.read_at)void post(endpoint+'/'+n.id+'/read').then(()=>{
        if(getSessionEpoch()===epoch)window.dispatchEvent(new Event('traksos:notifications-read'));
      }).catch(()=>{
        if(getSessionEpoch()===epoch)toast(readFailure);
      });
      navigationLock.current=true;
      go(destination);
      return;
    }
    try{
      if(!n.read_at){
        try{
          await post(endpoint+'/'+n.id+'/read');
          if(!alive.current)return;
          window.dispatchEvent(new Event('traksos:notifications-read'));
          void reload();
        }catch{
          if(alive.current)setReadError(readFailure);
        }
      }
      if(!alive.current)return;
      if(n.kind==='shop'&&me?.roles.includes('courier')&&n.data?.shopOrderId){
        // Old inbox entries contain only a shop order ID. Never treat it as a
        // delivery ID; resolve against the existing courier-scoped read.
        try{
          const explicit=n.data.courierDeliveryId;
          const jobs=explicit?[await get('/api/courier/jobs/'+encodeURIComponent(explicit))]:await get<{id:string;shopOrderId:string}[]>('/api/courier/jobs');
          if(!alive.current)return;
          const job=jobs.find(j=>j.shopOrderId===n.data?.shopOrderId&&typeof j.id==='string'&&j.id);
          if(job)go('courier/jobs/'+encodeURIComponent(job.id));
          else setReadError('Доставка не найдена в доступном списке. Откройте «Мои доставки» и проверьте историю.');
        }catch{if(alive.current)setReadError('Не удалось открыть доставку. Возможно, назначение изменилось или нет связи. Проверьте «Мои доставки».');}
      }
      else if(additional.unavailable)toast(additional.unavailable);
    }finally{
      readLock.current=false;
      if(alive.current)setOpeningId(null);
    }
  };
  const markAll=async()=>{
    if(readLock.current||navigationLock.current||loadingRef.current||busy||error||!data?.unread)return;
    readLock.current=true;setMarkingAll(true);setReadError('');
    try{
      await post(endpoint+'/read');
      if(!alive.current)return;
      window.dispatchEvent(new Event('traksos:notifications-read'));
      await reload();
    }catch{
      if(alive.current){
        const confirmed=await reload();
        if(alive.current){
          if(confirmed)window.dispatchEvent(new Event('traksos:notifications-read'));
          setReadError(allReadResult(confirmed?.unread??null));
        }
      }
    }finally{
      readLock.current=false;
      if(alive.current)setMarkingAll(false);
    }
  };
  return <main>
    <Back to=""/>
    <div className="between notifications-header"><h1>Уведомления</h1>
      <button type="button" className="btn ghost small" disabled={busy||!!error||!data?.unread}
        onClick={()=>void markAll()}>Отметить все непрочитанные{data?.unread? ' · '+data.unread:''}</button>
    </div>
    {readError&&<p className="err" role="alert">{readError}</p>}
    <p className="note">Время уведомлений — местное время устройства. Массовая отметка действует на всю историю вашего аккаунта.</p>
    {loading&&data&&!error&&<p className="note" role="status">Обновляем уведомления… Действия будут доступны после проверки актуальности.</p>}
    {markingAll&&<p className="note" role="status">Отмечаем все уведомления прочитанными…</p>}
    {error&&<div className="stack" role="alert">
      <p>{error}</p>{data&&<p className="note">Показан последний полученный список. Обновите его перед отметкой прочтения.</p>}
      <button type="button" className="btn ghost small" disabled={loading} onClick={()=>void reload()}>Повторить загрузку уведомлений</button>
    </div>}
    {!data?!error&&<Loading/>:!data.items.length?<div className="empty">{pageNumber>1?'Более старых уведомлений не осталось. Вернитесь к более новым.':'Пока ничего'}</div>:<div className="rows">
      {data.items.map(n=><button type="button" key={n.id} className="list-item"
        aria-label={noticeReadLabel(n)}
        aria-busy={openingId===n.id}
        disabled={busy||!!error} style={{width:'100%',background:n.read_at?'transparent':'var(--accent-soft)',border:0,textAlign:'left',color:'inherit'}}
        onClick={()=>void open(n)}>
        <div className="stack" style={{gap:2}}>
          <b style={{fontSize:14}}>{n.title??'TrakSOS'}</b>
          <span style={{fontSize:14}}>{n.body}</span>
          <span className="note">{fmtTime(n.created_at)} · {n.read_at?'Прочитано':'Не прочитано'}</span>
          {openingId===n.id&&<span className="note" role="status">Отмечаем прочитанным…</span>}
        </div>
      </button>)}
    </div>}
    {(pageNumber>1||canOlder)&&<div className="stack">
      <span className="note">Страница {pageNumber}</span>
      {pageNumber>1&&<button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>move(newer)}>Более новые</button>}
      {pageNumber>2&&<button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>move(newest)}>К последним уведомлениям</button>}
      {canOlder&&<button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>move(()=>older(nextBefore!))}>Более старые</button>}
    </div>}
  </main>;
}
