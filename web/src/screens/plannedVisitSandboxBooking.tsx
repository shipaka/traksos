import {useEffect,useRef,useState} from 'react';
import {get,getSessionEpoch,post} from '../api.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
import type {Price} from './plannedVisitPriceValidation.ts';

const id=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const statuses:Record<string,string>={scheduled:'Запланирован',accepted:'Выезд назначен',en_route:'Мастер в пути',arrived:'Мастер на месте',working:'В работе',awaiting_confirmation:'Ждёт подтверждения',completed:'Завершён',cancelled:'Отменён'};
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
type Booking={orderId:string;status:string;startsAt:string;endsAt:string};
type Draft={draftId:string;expiresAt:string};
const invalid=()=>new Error('Сервер не подтвердил результат. Проверьте статус записи.');
function validateRead(raw:any,reservationId:string):Booking|null{
  if(raw?.kind!=='sandbox_planned_booking_readback'||raw.reservationId!==reservationId)throw invalid();
  const b=raw.booking;
  if(b===null)return null;
  if(!b||typeof b.orderId!=='string'||!id.test(b.orderId)||typeof b.status!=='string'||!Object.prototype.hasOwnProperty.call(statuses,b.status)||
    typeof b.startsAt!=='string'||typeof b.endsAt!=='string'||!Number.isFinite(Date.parse(b.startsAt))||
    !Number.isFinite(Date.parse(b.endsAt))||Date.parse(b.startsAt)>=Date.parse(b.endsAt))throw invalid();
  return {orderId:b.orderId,status:b.status,startsAt:b.startsAt,endsAt:b.endsAt};
}
export function isPlannedVisitSandbox(){
  try{return sessionStorage.getItem('traksos.sandboxMode')==='1';}catch{return false;}
}
export function PlannedVisitSandboxBooking({row,price,disabled}:{row:Negotiation;price:Price;disabled:boolean}){
  const path='/api/planned-visits/negotiations/'+encodeURIComponent(row.id);
  const [draft,setDraft]=useState<Draft|null>(null),[booking,setBooking]=useState<Booking|null>(null);
  const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState('');
  const [cancelReason,setCancelReason]=useState('');
  const key=useRef<string|null>(null),lock=useRef(false),active=useRef(true);
  useEffect(()=>{
    active.current=true;
    const reset=()=>{active.current=false;key.current=null;setDraft(null);setBooking(null);setCancelReason('');};
    window.addEventListener('traksos-auth-session-change',reset);
    return()=>{active.current=false;window.removeEventListener('traksos-auth-session-change',reset);};
  },[]);
  async function run(action:'prepare'|'confirm'|'cancel'|'read'){
    if(lock.current||!active.current||!navigator.onLine||(action!=='read'&&uncertain)||((action==='prepare'||action==='confirm')&&disabled))return;
    if(action==='cancel'&&(!booking||booking.status!=='scheduled'||cancelReason.trim().length<5))return;
    if(action==='confirm'&&(!draft||Date.parse(draft.expiresAt)<=Date.now())){
      setDraft(null);key.current=null;setError('Время подтверждения истекло. Подготовьте запись заново.');return;
    }
    const epoch=getSessionEpoch(),current=()=>active.current&&epoch===getSessionEpoch();
    const read=async()=>validateRead(await get(path+'/sandbox-booking'),row.id);
    lock.current=true;setBusy(true);setError('');
    try{
      if(action==='prepare'){
        key.current??='sandbox-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
        const value=await post<any>(path+'/sandbox-checkout-draft',{version:row.version,priceId:price.priceId,requestKey:key.current});
        if(value?.kind!=='planned_checkout_draft'||value.reservationId!==row.id||value.version!==row.version||
          value.priceId!==price.priceId||value.bookingConfirmed!==false||value.orderCreated!==false||
          typeof value.draftId!=='string'||!id.test(value.draftId)||typeof value.expiresAt!=='string'||
          !Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now())throw invalid();
        if(current())setDraft({draftId:value.draftId,expiresAt:value.expiresAt});
        return;
      }
      if(action==='confirm'){
        try{
          await post(path+'/sandbox-confirm',{version:row.version,draftId:draft!.draftId});
        }catch{
          // The server might already have committed; never replay silently.
          if(current())setUncertain(true);
        }
      }
      if(action==='cancel'){
        try{await post(path+'/sandbox-cancel',{orderId:booking!.orderId,reason:cancelReason.trim()});}
        catch{if(current())setUncertain(true);}
      }
      if(!current())return;
      const result=await read();
      if(!current())return;
      setBooking(result);
      if(result){
        setUncertain(action==='cancel'&&result.status==='scheduled');setDraft(null);key.current=null;
        if(action==='cancel'&&result.status==='scheduled')setError('Отмена не подтверждена. Проверьте статус записи.');
        if(result.status==='cancelled')setCancelReason('');
      }
      else if(action==='confirm'||uncertain){
        setUncertain(true);setError('Подтверждённая запись пока не найдена. Проверьте статус без повторной отправки.');
      }
    }catch(e){
      if(current()){
        if(action==='confirm'||action==='cancel')setUncertain(true);
        setError(e instanceof Error?e.message:'Результат не подтверждён');
      }
    }finally{lock.current=false;if(current())setBusy(false);}
  }
  return <section className="card stack" aria-label="Учебное подтверждение выезда">
    <h3>Подтверждение на тестовом стенде</h3>
    <p className="note">Занимает время в учебном календаре. Деньги не списываются, уведомления о выезде не отправляются.</p>
    {booking?<><p role="status">{statuses[booking.status]} · {fmt.format(new Date(booking.startsAt))} — {fmt.format(new Date(booking.endsAt))} МСК</p>
      <a href={'#/order/'+encodeURIComponent(booking.orderId)}>Открыть подтверждённую заявку</a>
      {booking.status==='scheduled'&&!uncertain&&<>
        <label className="stack">Причина отмены<input className="field" value={cancelReason} maxLength={300} disabled={busy} onChange={e=>setCancelReason(e.currentTarget.value)}/></label>
        <button className="btn ghost small" type="button" disabled={busy||cancelReason.trim().length<5} onClick={()=>void run('cancel')}>Отменить тестовый выезд</button>
      </>}</>:
      !uncertain&&(draft?<button className="btn" type="button" disabled={busy||disabled} onClick={()=>void run('confirm')}>Подтвердить тестовый выезд</button>:
        <button className="btn ghost" type="button" disabled={busy||disabled} onClick={()=>void run('prepare')}>Подготовить тестовый выезд</button>)}
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void run('read')}>Проверить статус записи</button>
    {busy&&<p role="status">Проверяем запись…</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
