import { useEffect,useRef,useState } from 'react';
import { api,getToken } from '../api.ts';
import { SERVICES } from '../dict.ts';
import { plannedId,parsePlannedList,parsePlannedIntent,plannedStatus,plannedSpanLabel,type PlannedList,type PlannedIntentView } from '../plannedIntentView.ts';
import { PlannedContactPreferencePanel } from './plannedContactPreferencePanel.tsx';

type Props={enabled:boolean;contactEnabled:boolean;accountId:string;from:string;to:string};
const date=/^\d{4}-\d{2}-\d{2}$/;
/** Mount in the existing client calendar only after feature rollout.
 * No global route or extra menu item. Unconfirmed items never enter its booking grid. */
export function PlannedIntentCalendarPanel(props:Props){
 if(props.enabled!==true||!plannedId.test(props.accountId)||!date.test(props.from)||!date.test(props.to)||!getToken())return null;
 return <Panel key={props.accountId+':'+props.from+':'+props.to} {...props}/>;
}
function Panel({accountId,from,to,contactEnabled}:Props){
 const token=useRef(getToken()),generation=useRef(0);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
 const [list,setList]=useState<PlannedList|null>(null),[detail,setDetail]=useState<PlannedIntentView|null>(null);
 const [error,setError]=useState('');
 const current=(g:number)=>generation.current===g&&token.current!==null&&getToken()===token.current&&!document.hidden;
 function clear(){
  generation.current++;setList(null);setDetail(null);setError('');setBusy(false);
 }
 async function refresh(){
  if(!token.current||getToken()!==token.current||document.hidden)return;
  const g=++generation.current;setBusy(true);setError('');setList(null);setDetail(null);
  try{
   const value=await api<unknown>('GET','/api/planned-intents?'+new URLSearchParams({from,to}));
   const parsed=parsePlannedList(value,from,to);
   if(!parsed)throw new Error('invalid planned list');
   if(current(g))setList(parsed);
  }catch{if(current(g))setError('Не удалось получить плановые обращения. Обновите данные.');}
  finally{if(current(g))setBusy(false);}
 }
 async function select(id:string){
  if(!plannedId.test(id)||!token.current||getToken()!==token.current||document.hidden)return;
  const g=++generation.current;setBusy(true);setDetail(null);setError('');
  try{
   const value=await api<unknown>('GET','/api/planned-intents/'+id);
   const parsed=parsePlannedIntent(value);
   if(!parsed||parsed.id!==id)throw new Error('invalid planned detail');
   if(current(g))setDetail(parsed);
  }catch{if(current(g)){setList(null);setError('Обращение недоступно или изменилось. Обновите список.');}}
  finally{if(current(g))setBusy(false);}
 }
 useEffect(()=>{
  const auth=()=>clear();
  const visibility=()=>{clear();if(!document.hidden&&open)void refresh();};
  window.addEventListener('traksos-auth-external-change',auth);
  window.addEventListener('traksos-auth-expired',auth);
  document.addEventListener('visibilitychange',visibility);
  if(open)void refresh();
  return ()=>{
   generation.current++;
   window.removeEventListener('traksos-auth-external-change',auth);
   window.removeEventListener('traksos-auth-expired',auth);
   document.removeEventListener('visibilitychange',visibility);
  };
 },[open,from,to]);
 if(getToken()!==token.current)return null;
 return <section className="card">
  <button className="btn ghost" aria-expanded={open} onClick={()=>{clear();setOpen(!open);}}>Плановые обращения</button>
  {open&&<>
   <p>Пожелания и предложения времени. Это ещё не подтверждённые записи, оплата не требуется.</p>
   <button className="btn ghost" disabled={busy} onClick={()=>void refresh()}>Обновить список</button>
   {busy&&<p role="status">Загрузка…</p>}
   {error&&<p role="alert">{error}</p>}
   {list&&<>
    {list.truncated&&<p role="status">Показана только часть обращений. Выберите более короткий период календаря.</p>}
    {!list.items.length&&!list.truncated&&<p>В этом периоде плановых обращений нет.</p>}
    {list.items.map(item=><article key={item.id} className="card">
     <strong>{SERVICES[item.service]?.name??item.service} · {[item.vehicle.brand,item.vehicle.model].filter(Boolean).join(' ')}</strong>
     <p>{plannedStatus(item)}</p>
     <p>Желаемое время: {plannedSpanLabel(item.requested)}</p>
     {item.proposal&&item.proposal.status!=='cancelled'&&<p>Предложение: {plannedSpanLabel(item.proposal)}</p>}
     <button className="btn ghost" disabled={busy} onClick={()=>void select(item.id)}>Открыть обращение</button>
    </article>)}
   </>}
   {detail&&<article className="card" key={detail.id}>
    <h3>Плановое обращение</h3>
    <p>{SERVICES[detail.service]?.name??detail.service} · {[detail.vehicle.brand,detail.vehicle.model].filter(Boolean).join(' ')}</p>
    <p>{plannedStatus(detail)}</p>
    <p>Желаемый выезд: {plannedSpanLabel(detail.requested)}</p>
    {detail.proposal&&<p>{detail.proposal.status==='cancelled'?'Отменённое предложение':'Предложение исполнителя'}: {plannedSpanLabel(detail.proposal)}</p>}
    <p>Запись не подтверждена. Согласие владельца на обращение не означает согласие на оплату.</p>
    <PlannedContactPreferencePanel enabled={contactEnabled} intentId={detail.id} accountId={accountId}/>
    <button className="btn ghost" onClick={()=>setDetail(null)}>Закрыть карточку</button>
   </article>}
  </>}
 </section>;
}
