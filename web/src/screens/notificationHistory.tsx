import {useEffect,useRef,useState} from 'react';
import {get,post,fmtTime,onEvent} from '../api.ts';
import {Back,go,Loading,useMe,useToast} from '../ui.tsx';

type Notice = {id:number;title?:string;body:string;kind:string;created_at:string;read_at:string|null;data?:{orderId?:string;ticketId?:string;bookingId?:string;requestId?:string}};
type NoticePage = {unread:number;items:Notice[];nextBefore?:number|null};
const endpoint='/api/me/notifications';
type ReturnState={scope:string;cursors:(number|null)[];noticeId:number;readError:string};
let returnState:ReturnState|null=null;
const safeId=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
export function notificationDestination(n:Notice,roles:string[],mode:string):string|null{
  const d=n.data;
  if(safeId(d?.orderId))return 'order/'+d.orderId;
  if(safeId(d?.ticketId))return 'support/'+d.ticketId;
  if(safeId(d?.bookingId))return 'booking/'+d.bookingId;
  if(safeId(d?.requestId)&&(n.kind==='insurance'||/полис/i.test(n.title??'')))return 'insurance/request/'+d.requestId;
  if(n.kind==='verification'){
    if(roles.includes('service')&&n.title==='Сервис проверен')return 'base/me';
    if(roles.includes('service')&&!roles.some(r=>r==='master'||r==='tow'))return 'base/me';
    if(roles.some(r=>r==='master'||r==='tow')&&(!roles.includes('service')||mode==='performer'))return 'work/docs';
    if(roles.includes('service')&&mode==='service')return 'base/me';
    return null;
  }
  if(n.kind==='balance')return 'work';
  if(n.kind==='pricing')return 'profile';
  return null;
}

// The enclosing session is keyed by account; each cursor page is separately
// keyed so old requests cannot update or navigate a different page.
export function NotificationHistory(){
  const {me,mode}=useMe();
  const scope=(me?.id??'guest')+':'+mode;
  const [initial]=useState(()=>returnState?.scope===scope?returnState:null);
  const [cursors,setCursors]=useState<(number|null)[]>(()=>initial?.cursors??[null]);
  useEffect(()=>{returnState=null;},[scope]);
  const before=cursors[cursors.length-1];
  return <NotificationPage key={scope+':'+String(before)} before={before} pageNumber={cursors.length}
    roles={me?.roles??[]} mode={mode}
    restore={initial&&before===initial.cursors[initial.cursors.length-1]?initial:null}
    remember={(noticeId,readError)=>{returnState={scope,cursors:[...cursors],noticeId,readError};}}
    older={cursor=>setCursors(previous=>previous.includes(cursor)?previous:[...previous,cursor])}
    newer={()=>setCursors(previous=>previous.length>1?previous.slice(0,-1):previous)}
    newest={()=>setCursors([null])}/>;
}

function NotificationPage({before,pageNumber,older,newer,newest,roles,mode,restore,remember}:{
  before:number|null;pageNumber:number;older:(cursor:number)=>void;newer:()=>void;newest:()=>void;
  roles:string[];mode:string;restore:ReturnState|null;remember:(noticeId:number,readError:string)=>void
}){
  const toast=useToast();
  const restored=useRef(false);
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
  const [readError,setReadError]=useState(restore?.readError??'');
  const [markingAll,setMarkingAll]=useState(false);
  const [openingId,setOpeningId]=useState<number|null>(null);
  const reload=async(eventRefresh=false):Promise<void>=>{
    if(!alive.current)return;
    // Business-event bursts need one trailing read, not a series of
    // superseded requests. Explicit retry/write refresh remains a fence.
    if(eventRefresh&&pendingRead.current){refreshQueued.current=true;return;}
    refreshQueued.current=false;pendingRead.current=true;
    const request=++revision.current;
    loadingRef.current=true;setLoading(true);setError(null);
    try{
      const result=await get<NoticePage>(endpoint+(before===null?'':'?before='+before));
      if(!alive.current||request!==revision.current)return;
      setData(result);
    }catch(e){
      if(!alive.current||request!==revision.current)return;
      setData(null);setError(e instanceof Error?e.message:String(e));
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
  useEffect(()=>{
    if(!restore||restored.current||busy||!data)return;
    restored.current=true;
    const target=document.getElementById('notice-'+restore.noticeId);
    if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'center'});}
  },[restore,busy,data]);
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
    let failedRead='';
    try{
      if(!n.read_at){
        try{
          await post(endpoint+'/'+n.id+'/read');
          if(!alive.current)return;
          window.dispatchEvent(new Event('traksos:notifications-read'));
          void reload();
        }catch{
          failedRead='Не удалось отметить уведомление прочитанным. Повторите после восстановления связи.';
          if(alive.current)setReadError(failedRead);
        }
      }
      if(!alive.current)return;
      const destination=notificationDestination(n,roles,mode);
      if(destination){
        remember(n.id,failedRead);
        if(failedRead)toast(failedRead);
        go(destination);
      }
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
      if(alive.current)setReadError('Не удалось отметить уведомления: соединение недоступно');
    }finally{
      readLock.current=false;
      if(alive.current)setMarkingAll(false);
    }
  };
  return <main>
    <Back to=""/>
    <div className="between notifications-header"><h1>Уведомления</h1>
      <button type="button" className="btn ghost small" disabled={busy||!!error||!data?.unread}
        onClick={()=>void markAll()}>Прочитать все</button>
    </div>
    {readError&&<p className="err" role="alert">{readError}</p>}
    {loading&&data&&!error&&<p className="note" role="status">Обновляем уведомления…</p>}
    {(pageNumber>1||canOlder)&&<div className="row" role="group" aria-label="Страницы уведомлений" style={{flexWrap:'wrap'}}>
      <span className="note">Страница {pageNumber}</span>
      {pageNumber>1&&<button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>move(newer)}>Более новые</button>}
      {pageNumber>2&&<button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>move(newest)}>К последним уведомлениям</button>}
      {canOlder&&<button type="button" className="btn ghost small" disabled={busy||!!error}
        onClick={()=>move(()=>older(nextBefore!))}>Более старые</button>}
    </div>}
    {error||!data?<div className="stack">
      <Loading error={error}/>
      {error&&<button type="button" className="btn ghost small" onClick={()=>void reload()}>Повторить загрузку уведомлений</button>}
    </div>:!data.items.length?<div className="empty">Пока ничего</div>:<div className="rows">
      {data.items.map(n=><button type="button" key={n.id} id={'notice-'+n.id} className="list-item"
        aria-label={'Уведомление: '+(n.title??'TrakSOS')+'. '+(n.read_at?'Прочитано':'Не прочитано')}
        disabled={busy} style={{width:'100%',background:n.read_at?'transparent':'var(--accent-soft)',border:0,textAlign:'left',color:'inherit'}}
        onClick={()=>void open(n)}>
        <div className="stack" style={{gap:2}}>
          <b style={{fontSize:14}}>{n.title??'TrakSOS'}</b>
          <span style={{fontSize:14}}>{n.body}</span>
          <span className="note">{fmtTime(n.created_at)}</span>
        </div>
      </button>)}
    </div>}

  </main>;
}
