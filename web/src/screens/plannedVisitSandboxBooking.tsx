import {useEffect,useRef,useState} from 'react';
import {get,getSessionEpoch,post} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import type {Side} from './plannedVisitNegotiationValidation.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
import type {Price} from './plannedVisitPriceValidation.ts';

const id=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const statuses:Record<string,string>={scheduled:'Запланирован',accepted:'Выезд назначен',en_route:'Мастер в пути',arrived:'Мастер на месте',working:'В работе',awaiting_confirmation:'Ждёт подтверждения',completed:'Завершён',cancelled:'Отменён'};
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
type Booking={orderId:string;status:string;startsAt:string;endsAt:string};
type Draft={draftId:string;expiresAt:string;version:number;priceId:string};
const invalid=()=>new Error('Сервер не подтвердил результат. Проверьте статус записи.');
function validateRead(raw:any,reservationId:string):Booking|null{
  if(raw?.kind!=='sandbox_planned_booking_readback'||raw.reservationId!==reservationId)throw invalid();
  return raw.booking===null?null:validateBooking(raw.booking);
}
function validateBooking(b:any):Booking{
  if(!b||typeof b.orderId!=='string'||!id.test(b.orderId)||typeof b.status!=='string'||!Object.prototype.hasOwnProperty.call(statuses,b.status)||
    typeof b.startsAt!=='string'||typeof b.endsAt!=='string'||!Number.isFinite(Date.parse(b.startsAt))||
    !Number.isFinite(Date.parse(b.endsAt))||Date.parse(b.startsAt)>=Date.parse(b.endsAt))throw invalid();
  return {orderId:b.orderId,status:b.status,startsAt:b.startsAt,endsAt:b.endsAt};
}
export function isPlannedVisitSandbox(){
  try{return sessionStorage.getItem('traksos.sandboxMode')==='1';}catch{return false;}
}
const root='/api/planned-visits/negotiations';
type Entry=Booking&{reservationId:string};
function checkPage(value:any,page:number){
  if(value?.kind!=='sandbox_planned_bookings'||value.page!==page||typeof value.hasMore!=='boolean'||!Array.isArray(value.items)||
     value.items.length>30||(value.hasMore&&value.items.length!==30))throw invalid();
  const ids=new Set<string>(),orders=new Set<string>();
  const items:Entry[]=value.items.map((item:any)=>{
    const booking=validateBooking(item);
    const reservationId=item.reservationId;
    if(typeof reservationId!=='string'||!id.test(reservationId)||ids.has(reservationId)||orders.has(booking.orderId))throw invalid();
    ids.add(reservationId);orders.add(booking.orderId);
    return {...booking,reservationId};
  });
  return {items,hasMore:value.hasMore as boolean};
}
export function PlannedVisitSandboxList(props:{userId:string;side:Side;revision?:number}){
  const [active,setActive]=useState(true);
  useEffect(()=>{
    const reset=()=>setActive(false);
    window.addEventListener('traksos-auth-session-change',reset);
    return()=>window.removeEventListener('traksos-auth-session-change',reset);
  },[]);
  return active?<SandboxList {...props}/>:null;
}
function SandboxList({userId,side,revision=0}:{userId:string;side:Side;revision?:number}){
  const [page,setPage]=useState(1);
  const state=usePrivateRead(async()=>checkPage(await get(root+'/sandbox-bookings?side='+side+'&page='+page),page),
    'planned-sandbox-bookings:'+userId+':'+side+':'+page+':'+revision,e=>e?.type==='reservation');
  return <section className="card stack" aria-label="Записи на плановые выезды">
    <h3>Записи на плановые выезды</h3>
    <p className="note">Тестовый стенд. Здесь видны уже созданные заявки, отдельно от переговоров.</p>
    <button className="btn ghost small" type="button" disabled={state.loading} onClick={()=>void state.reload()}>Обновить записи</button>
    {state.loading?<p role="status">Загружаем записи…</p>:state.error?<p role="alert">{state.error}</p>:state.data&&<>
      {!state.data.items.length&&<p className="empty">Нет записей на этой странице</p>}
      {state.data.items.map(entry=><SandboxBookingCard key={entry.reservationId+':'+entry.status} reservationId={entry.reservationId}
        initialBooking={entry} canCancel={side==='owner'} disabled={false}/>)}
      {(page>1||state.data.hasMore)&&<div className="row">
        <button className="btn ghost small" type="button" disabled={page===1} onClick={()=>setPage(x=>x-1)}>Предыдущая</button>
        <span>Страница {page}</span>
        <button className="btn ghost small" type="button" disabled={page>=10000||!state.data.hasMore} onClick={()=>setPage(x=>x+1)}>Следующая</button>
      </div>}
    </>}
  </section>;
}
export function PlannedVisitSandboxBooking({row,price,disabled}:{row:Negotiation;price:Price;disabled:boolean}){
  return <SandboxBookingCard reservationId={row.id} proposal={{version:row.version,priceId:price.priceId}} canCancel disabled={disabled}/>;
}
function SandboxBookingCard({reservationId,proposal,initialBooking,canCancel,disabled}:{reservationId:string;
  proposal?:{version:number;priceId:string};initialBooking?:Booking;canCancel:boolean;disabled:boolean}){
  const path=root+'/'+encodeURIComponent(reservationId);
  const [draft,setDraft]=useState<Draft|null>(null),[booking,setBooking]=useState<Booking|null>(initialBooking??null);
  const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState<'confirm'|'cancel'|'read'|null>(null),[error,setError]=useState('');
  const [offerRetry,setOfferRetry]=useState(false);
  const [online,setOnline]=useState(()=>navigator.onLine);
  useEffect(()=>{
    const sync=()=>setOnline(navigator.onLine);
    window.addEventListener('online',sync);window.addEventListener('offline',sync);sync();
    return()=>{window.removeEventListener('online',sync);window.removeEventListener('offline',sync);};
  },[]);
  const draftMatches=(value:Draft|null)=>!!value&&value.version===proposal?.version&&value.priceId===proposal?.priceId&&Date.parse(value.expiresAt)>Date.now();
  const [cancelReason,setCancelReason]=useState('');
  const key=useRef<string|null>(null),lock=useRef(false),active=useRef(true);
  useEffect(()=>{
    active.current=true;
    const reset=()=>{active.current=false;key.current=null;setDraft(null);setBooking(null);setCancelReason('');setUncertain(null);setOfferRetry(false);};
    window.addEventListener('traksos-auth-session-change',reset);
    return()=>{active.current=false;window.removeEventListener('traksos-auth-session-change',reset);};
  },[]);
  async function run(action:'prepare'|'confirm'|'cancel'|'read'){
    if(lock.current||!active.current||!navigator.onLine||(action!=='read'&&uncertain)||((action==='prepare'||action==='confirm')&&disabled))return;
    if((action==='prepare'||action==='confirm')&&!proposal)return;
    if(action==='cancel'&&(!canCancel||!booking||booking.status!=='scheduled'||cancelReason.trim().length<5))return;
    if(action==='confirm'&&!draftMatches(draft)){
      setDraft(null);key.current=null;setOfferRetry(false);setError('Черновик истёк или условия изменились. Подготовьте запись заново.');return;
    }
    const epoch=getSessionEpoch(),current=()=>active.current&&epoch===getSessionEpoch();
    const read=async()=>validateRead(await get(path+'/sandbox-booking'),reservationId);
    lock.current=true;setBusy(true);setError('');
    try{
      if(action==='prepare'){
        key.current??='sandbox-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
        const value=await post<any>(path+'/sandbox-checkout-draft',{version:proposal!.version,priceId:proposal!.priceId,requestKey:key.current});
        if(value?.kind!=='planned_checkout_draft'||value.reservationId!==reservationId||value.version!==proposal!.version||
          value.priceId!==proposal!.priceId||value.bookingConfirmed!==false||value.orderCreated!==false||
          typeof value.draftId!=='string'||!id.test(value.draftId)||typeof value.expiresAt!=='string'||
          !Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now())throw invalid();
        if(current())setDraft({draftId:value.draftId,expiresAt:value.expiresAt,version:value.version,priceId:value.priceId});
        return;
      }
      if(action==='confirm'){
        try{
          setOfferRetry(false);
          await post(path+'/sandbox-confirm',{version:draft!.version,draftId:draft!.draftId});
        }catch{
          // The server might already have committed; never replay silently.
          if(current())setUncertain('confirm');
        }
      }
      if(action==='cancel'){
        try{await post(path+'/sandbox-cancel',{orderId:booking!.orderId,reason:cancelReason.trim()});}
        catch{if(current())setUncertain('cancel');}
      }
      if(!current())return;
      const result=await read();
      if(!current())return;
      const known=booking??initialBooking;
      if(known&&(!result||result.orderId!==known.orderId||result.startsAt!==known.startsAt||result.endsAt!==known.endsAt))throw invalid();
      setBooking(result);
      if(result){
        setUncertain(action==='cancel'&&result.status==='scheduled'?'cancel':null);setDraft(null);key.current=null;setOfferRetry(false);
        if(action==='cancel'&&result.status==='scheduled')setError('Отмена не подтверждена. Проверьте статус записи.');
        if(result.status==='cancelled')setCancelReason('');
      }
      else if(action==='read'&&uncertain==='confirm'){
        // A valid manual read found no booking for this same reservation. A
        // late commit still uses the same server-side draft/version identity.
        setUncertain(null);
        if(draftMatches(draft)){
          setOfferRetry(true);
          setError('Запись не найдена. Можно явно повторить подтверждение того же черновика.');
        }else{
          setDraft(null);key.current=null;setOfferRetry(false);
          setError('Запись не найдена, а черновик истёк или условия изменились. Подготовьте запись заново.');
        }
      }
      else if(action==='confirm'||uncertain){
        if(action==='confirm')setUncertain('confirm');
        setError('Подтверждённая запись пока не найдена. Проверьте статус без повторной отправки.');
      }
    }catch(e){
      if(current()){
        if(action==='confirm'||action==='cancel')setUncertain(action);
        else if(action==='read'&&booking&&!uncertain)setUncertain('read');
        setError(e instanceof Error?e.message:'Результат не подтверждён');
      }
    }finally{lock.current=false;if(current())setBusy(false);}
  }
  return <section className="card stack" aria-label={proposal?'Учебное подтверждение выезда':'Плановый выезд'}>
    {proposal&&<><h3>Подтверждение на тестовом стенде</h3>
    <p className="note">Занимает время в учебном календаре. Деньги не списываются, уведомления о выезде не отправляются.</p></>}
    {booking?<>{uncertain==='read'&&<p className="note" role="status">Последнее подтверждённое состояние. Текущее состояние не проверено.</p>}<p role="status">{statuses[booking.status]} · {fmt.format(new Date(booking.startsAt))} — {fmt.format(new Date(booking.endsAt))} МСК</p>
      <a href={'#/order/'+encodeURIComponent(booking.orderId)}>Открыть подтверждённую заявку</a>
      {canCancel&&booking.status==='scheduled'&&!uncertain&&<>
        <label className="stack">Причина отмены<input className="field" value={cancelReason} maxLength={300} disabled={busy} onChange={e=>setCancelReason(e.currentTarget.value)}/></label>
        <button className="btn ghost small" type="button" disabled={busy||!online||cancelReason.trim().length<5} onClick={()=>void run('cancel')}>Отменить тестовый выезд</button>
      </>}</>:
      proposal&&!uncertain&&(draft?<button className="btn" type="button" disabled={busy||!online||disabled} onClick={()=>void run('confirm')}>{offerRetry?'Повторить подтверждение тестового выезда':'Подтвердить тестовый выезд'}</button>:
        <button className="btn ghost" type="button" disabled={busy||!online||disabled} onClick={()=>void run('prepare')}>Подготовить тестовый выезд</button>)}
    <button className="btn ghost small" type="button" disabled={busy||!online} onClick={()=>void run('read')}>Проверить статус записи</button>
    {!online&&<p role="status">Нет сети. Для проверки записи и отправки действий требуется подключение.</p>}
    {busy&&<p role="status">Проверяем запись…</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
