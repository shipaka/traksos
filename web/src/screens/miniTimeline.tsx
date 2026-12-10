import {useState} from 'react';
import {get,fmtTime} from '../api.ts';
import {useMe} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {miniHistoryHref} from './miniJournalRecovery20261209.ts';

export type DiagnosticTimelineItem={id:string,kind:'diagnostic'|'received'|'coupled'|'uncoupled'|'repair'|'parts'|'booking',at:string,title:string,subtitle:string|null};
export function DiagnosticTimelineContent({item,href}:{item:DiagnosticTimelineItem,href:string}){
 const diagnosis=item.kind==='diagnostic'||item.kind==='received';
 return <div className="stack" style={{gap:3}}>
  <b>{item.kind==='diagnostic'?'Личная диагностика':item.kind==='received'?'Диагностика от мастера':item.title}</b>
  <small>{fmtTime(item.at)}{diagnosis?' · '+item.title:''}{item.subtitle?' · '+item.subtitle:''}</small>
  {item.kind==='parts'&&<a className="btn ghost small" href={href.replace('#/mini-diagnostic/','#/shop/history/')}>История покупок</a>}
  {item.kind==='booking'&&<a className="btn ghost small" href={'#/booking/'+encodeURIComponent(item.id)}>Открыть запись на СТО</a>}
  {item.kind==='repair'&&<a className="btn ghost small" href={'#/order/'+encodeURIComponent(item.id)}>Открыть заявку</a>}
  {diagnosis&&<><small>{item.kind==='received'?'Дата передачи отчёта':'Дата разбора записи'} · не подтверждённое сканирование</small><a className="btn ghost small" href={miniHistoryHref(decodeURIComponent(href.replace('#/mini-diagnostic/','')),{kind:item.kind==='received'?'received':'diagnostic',id:item.id})}>Открыть отчёт диагностики</a></>}
 </div>;
}
export function TrailerTimeline({id}:{id:string}){
 const {me}=useMe();const [open,setOpen]=useState(false);
 const data=usePrivateRead<{items:DiagnosticTimelineItem[]}>(()=>open?get('/api/me/mini-trailers/'+encodeURIComponent(id)+'/timeline'):Promise.resolve({items:[]}),
 'mini-trailer-timeline:'+(me?.id??'guest')+':'+id+':'+open);
 return <div className="stack"><button type="button" className="linkrow" aria-expanded={open} onClick={()=>setOpen(!open)}><b>История обслуживания и сцепок</b><span>{open?'˄':'˅'}</span></button>
 {open&&<><p className="note">Диагностики, сцепки, покупки запчастей, записи на СТО и явно привязанные заявки. Ремонты тягача не приписываются прицепу автоматически.</p>
 <button type="button" className="btn ghost small" disabled={data.loading} onClick={()=>void data.reload()}>Обновить</button>
 {data.error&&<p role="alert">История недоступна.</p>}{data.loading&&<p>Загрузка…</p>}
 {data.data?.items.length===0&&<p>История пока пустая.</p>}
 <ol className="tl">{data.data?.items.map(i=><li key={i.kind+':'+i.id}><i className="ok"/><DiagnosticTimelineContent item={i} href={'#/mini-diagnostic/trailer-'+encodeURIComponent(id)}/></li>)}</ol>
 <p className="note">До 100 последних событий.</p></>}
 </div>;
}
