import {useEffect,useRef,useState} from 'react';
import {get,post,fmtTime,onEvent,getToken} from '../api.ts';
import {Back,go,Loading} from '../ui.tsx';

import {decodeNotificationPage,type Notice,type NoticePage} from '../notificationPage.ts';
const endpoint='/api/me/notifications';

// The enclosing session is keyed by account; each cursor page is separately
// keyed so old requests cannot update or navigate a different page.
export function NotificationHistory(){
  const [epoch,setEpoch]=useState(0);
  useEffect(()=>{
    const retire=()=>setEpoch(v=>v+1);
    window.addEventListener('traksos-auth-session-change',retire);
    return ()=>window.removeEventListener('traksos-auth-session-change',retire);
  },[]);
  return <NotificationHistorySession key={epoch}/>;
}
function NotificationHistorySession(){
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
  const alive=useRef(false);
  const token=useRef(getToken());
  const current=()=>alive.current&&token.current!==null&&getToken()===token.current;
  const revision=useRef(0);
  const readLock=useRef(false);
  const loadingRef=useRef(true);
  const navigationLock=useRef(false);
  const [data,setData]=useState<NoticePage|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const [readError,setReadError]=useState('');
  const [markingAll,setMarkingAll]=useState(false);
  const [openingId,setOpeningId]=useState<number|null>(null);
  const reload=async()=>{
    if(!current())return;
    const request=++revision.current;
    loadingRef.current=true;setLoading(true);setError(null);
    try{
      const result=await get<unknown>(endpoint+(before===null?'':'?before='+before));
      if(!current()||request!==revision.current)return;
      setData(decodeNotificationPage(result,before));
    }catch(e){
      if(!current()||request!==revision.current)return;
      setData(null);setError(e instanceof Error?e.message:String(e));
    }finally{
      if(current()&&request===revision.current){loadingRef.current=false;setLoading(false);}
    }
  };
  useEffect(()=>{
    alive.current=true;
    const retire=()=>{alive.current=false;revision.current++;setData(null);setLoading(true);};
    window.addEventListener('traksos-auth-session-change',retire);
    void reload();
    // Notifier uses the original business event type (support, announcement,
    // order status, etc.). Coalesce a burst without dropping its final refresh.
    let timer:number|undefined;
    const schedule=()=>{
      if(timer!==undefined)return;
      timer=window.setTimeout(()=>{
        timer=undefined;
        void reload();
      },250);
    };
    const off=onEvent(schedule);
    window.addEventListener('online',schedule);
    window.addEventListener('focus',schedule);
    return ()=>{
      alive.current=false;revision.current++;off();
      window.removeEventListener('traksos-auth-session-change',retire);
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
    if(!current()||readLock.current||navigationLock.current||loadingRef.current||busy)return;
    navigationLock.current=true;fn();
  };
  const open=async(n:Notice)=>{
    if(!current()||readLock.current||navigationLock.current||loadingRef.current||busy||error)return;
    readLock.current=true;setOpeningId(n.id);setReadError('');
    try{
      if(!n.read_at){
        try{
          await post(endpoint+'/'+n.id+'/read');
          if(!current())return;
          window.dispatchEvent(new Event('traksos:notifications-read'));
          void reload();
        }catch{
          if(current())setReadError('Не удалось отметить уведомление прочитанным. Повторите после восстановления связи.');
        }
      }
      if(!current())return;
      if(n.data?.orderId)go('order/'+n.data.orderId);
      else if(n.data?.ticketId)go('support/'+n.data.ticketId);
      else if(n.kind==='verification')go('work/docs');
      else if(n.kind==='balance')go('work');
      else if(n.kind==='pricing')go('profile');
    }finally{
      readLock.current=false;
      if(current())setOpeningId(null);
    }
  };
  const markAll=async()=>{
    if(!current()||readLock.current||navigationLock.current||loadingRef.current||busy||error||!data?.unread)return;
    readLock.current=true;setMarkingAll(true);setReadError('');
    try{
      await post(endpoint+'/read');
      if(!current())return;
      window.dispatchEvent(new Event('traksos:notifications-read'));
      await reload();
    }catch{
      if(current())setReadError('Не удалось отметить уведомления: соединение недоступно');
    }finally{
      readLock.current=false;
      if(current())setMarkingAll(false);
    }
  };
  return <main>
    <Back to=""/>
    <div className="between notifications-header"><h1>Уведомления</h1>
      <button type="button" className="btn ghost small" disabled={busy||!!error||!data?.unread}
        onClick={()=>void markAll()}>Прочитать все</button>
    </div>
    {readError&&<p className="err" role="alert">{readError}</p>}
    {loading||error||!data?<div className="stack">
      <Loading error={error}/>
      {error&&<button type="button" className="btn ghost small" onClick={()=>void reload()}>Повторить загрузку уведомлений</button>}
    </div>:!data.items.length?<div className="empty">Пока ничего</div>:<div className="rows">
      {data.items.map(n=><button type="button" key={n.id} className="list-item"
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
