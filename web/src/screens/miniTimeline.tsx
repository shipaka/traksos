import {useLayoutEffect,useRef,useState} from 'react';
import {api,fmtTime} from '../api.ts';
import {useMe} from '../ui.tsx';

export type DiagnosticTimelineItem={id:string,kind:'diagnostic'|'received'|'coupled'|'uncoupled'|'repair'|'parts'|'booking',at:string,title:string,subtitle:string|null};
export function DiagnosticTimelineContent({item,href}:{item:DiagnosticTimelineItem,href:string}){
 const diagnosis=item.kind==='diagnostic'||item.kind==='received';
 return <div className="stack" style={{gap:3}}>
  <b>{item.kind==='diagnostic'?'Личная диагностика':item.kind==='received'?'Диагностика от мастера':item.title}</b>
  <small>{fmtTime(item.at)}{diagnosis?' · '+item.title:''}{item.subtitle?' · '+item.subtitle:''}</small>
  {item.kind==='parts'&&<a className="btn ghost small" href={href.replace('#/mini-diagnostic/','#/shop/history/')}>История покупок</a>}
  {item.kind==='booking'&&<a className="btn ghost small" href={'#/booking/'+encodeURIComponent(item.id)}>Открыть запись на СТО</a>}
  {item.kind==='repair'&&<a className="btn ghost small" href={'#/order/'+encodeURIComponent(item.id)}>Открыть заявку</a>}
  {diagnosis&&<><small>{item.kind==='received'?'Дата передачи отчёта':'Дата разбора записи'} · не подтверждённое сканирование</small><a className="btn ghost small" href={href}>История диагностик</a></>}
 </div>;
}
export function TrailerTimeline({id}:{id:string}){
 const {me}=useMe();
 if(!me?.id)return null;
 return <ScopedTrailerTimeline key={JSON.stringify([me.id,id])} id={id}/>;
}
function ScopedTrailerTimeline({id}:{id:string}){
 const [open,setOpen]=useState(false),[ended,setEnded]=useState(false);
 useLayoutEffect(()=>{
  const invalidate=()=>{setOpen(false);setEnded(true);};
  window.addEventListener('traksos-auth-session-change',invalidate);
  return ()=>window.removeEventListener('traksos-auth-session-change',invalidate);
 },[]);
 if(ended)return null;
 return <div className="stack"><button type="button" className="linkrow" aria-expanded={open} onClick={()=>setOpen(!open)}><b>История обслуживания и сцепок</b><span aria-hidden="true">{open?'˄':'˅'}</span></button>
 {open&&<TrailerTimelineRead id={id}/>}
 </div>;
}
const timelineKinds=new Set(['diagnostic','received','coupled','uncoupled','repair','parts','booking']);
function validItems(value:unknown):value is {items:DiagnosticTimelineItem[]}{
 if(!value||typeof value!=='object')return false;
 const items=(value as {items?:unknown}).items;
 if(!Array.isArray(items)||items.length>100)return false;
 return items.every(i=>i&&typeof i==='object'&&typeof i.id==='string'&&i.id.length>0&&
  timelineKinds.has(i.kind)&&typeof i.at==='string'&&Number.isFinite(Date.parse(i.at))&&
  typeof i.title==='string'&&(i.subtitle===null||typeof i.subtitle==='string'))&&
  new Set(items.map(i=>JSON.stringify([i.kind,i.id]))).size===items.length;
}
function TrailerTimelineRead({id}:{id:string}){
 const active=useRef(false),pending=useRef<AbortController|null>(null);
 const [items,setItems]=useState<DiagnosticTimelineItem[]|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(false);
 const load=async()=>{
  if(!active.current||pending.current)return;
  const controller=new AbortController();pending.current=controller;
  setItems(null);setLoading(true);setError(false);
  const current=()=>active.current&&pending.current===controller&&!controller.signal.aborted;
  try{
   const result=await api<unknown>('GET','/api/me/mini-trailers/'+encodeURIComponent(id)+'/timeline',undefined,{signal:controller.signal});
   if(!current())return;
   if(!validItems(result))throw Error('invalid_trailer_timeline');
   setItems(result.items);
  }catch{if(current())setError(true);}
  finally{if(current()){pending.current=null;setLoading(false);}}
 };
 useLayoutEffect(()=>{
  active.current=true;
  const invalidate=()=>{active.current=false;pending.current?.abort();pending.current=null;setItems(null);setLoading(false);setError(false);};
  window.addEventListener('traksos-auth-session-change',invalidate);
  void load();
  return ()=>{active.current=false;pending.current?.abort();pending.current=null;window.removeEventListener('traksos-auth-session-change',invalidate);};
 },[id]);
 return <><p className="note">Диагностики, сцепки, покупки запчастей, записи на СТО и явно привязанные заявки. Ремонты тягача не приписываются прицепу автоматически.</p>
 <button type="button" className="btn ghost small" disabled={loading} onClick={()=>void load()}>{error?'Повторить загрузку':'Обновить'}</button>
 {error&&<p role="alert">История недоступна.</p>}{loading&&<p role="status">Загрузка…</p>}
 {items?.length===0&&<p>История пока пустая.</p>}
 {items&&<ol className="tl">{items.map(i=><li key={JSON.stringify([i.kind,i.id])}><i className="ok"/><DiagnosticTimelineContent item={i} href={'#/mini-diagnostic/trailer-'+encodeURIComponent(id)}/></li>)}</ol>}
 <p className="note">До 100 последних событий.</p></>;
}
