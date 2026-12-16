import {useEffect,useRef,useState} from 'react';
import {get,post} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
import type {Shared} from './plannedVisitScopeValidation.ts';
import {checkPrice,checkPriceProposal,checkPriceReview,type Buffers,type Price} from './plannedVisitPriceValidation.ts';
import {isPlannedVisitSandbox,PlannedVisitSandboxBooking} from './plannedVisitSandboxBooking.tsx';
import {checkReadiness,readinessMessage} from './plannedVisitCheckoutValidation.ts';
const root='/api/planned-visits/negotiations';
const rub=(v:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(v/100);
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const time=(s:string)=>fmt.format(new Date(s));
type Action={kind:'propose';callOut:number;buffers:Buffers}|{kind:'review';prior:Price};
function CheckoutReadiness({row,price,userId}:{row:Negotiation;price:Price;userId:string}){
  const [open,setOpen]=useState(false);
  return open?<CheckoutReadinessDetails row={row} price={price} userId={userId}/>:
    <button type="button" className="btn ghost small" onClick={()=>setOpen(true)}>Проверить готовность оформления</button>;
}
function CheckoutReadinessDetails({row,price,userId}:{row:Negotiation;price:Price;userId:string}){
  const path=root+'/'+encodeURIComponent(row.id)+'/checkout-readiness?version='+row.version+'&priceId='+encodeURIComponent(price.priceId);
  const read=usePrivateRead(async()=>checkReadiness(await get(path),{reservationId:row.id,version:row.version,priceId:price.priceId}),
    'planned-checkout:'+userId+':'+row.id+':'+row.version+':'+price.priceId,e=>e?.type==='reservation'||e?.type==='offer');
  return <section className="stack card" aria-label="Готовность оформления">
    <h3>Оформление пока недоступно</h3>
    <p className="note">Это проверка условий на текущий момент. Она не оформляет заказ, не резервирует время и не списывает деньги.</p>
    {read.loading&&<p role="status">Проверяем условия…</p>}{read.error&&<p role="alert">{read.error}</p>}
    {read.data&&<>
      {read.data.blockers.map(b=><p key={b} className="note">{readinessMessage(b)}</p>)}
      {read.data.driverOrigin&&<p className="note">Обращение водителя. Проверка лимитов относится к цене выезда, а не полной стоимости ремонта.{read.data.approvalReason?' Причина дополнительного согласования: '+read.data.approvalReason+'.':''}</p>}
    </>}
    <button type="button" className="btn ghost small" disabled={read.loading} onClick={()=>void read.reload()}>Повторить проверку</button>
  </section>;
}
export function PlannedVisitPricePanel({row,scope,userId,disabled}:{row:Negotiation;scope:Shared;userId:string;disabled:boolean}){
  const path=root+'/'+encodeURIComponent(row.id)+'/price';
  const read=usePrivateRead(async()=>checkPrice(await get(path+'?version='+row.version),row,scope),'planned-price:'+userId+':'+row.id+':'+row.version+':'+scope.scopeId+':'+row.side,e=>e?.type==='reservation');
  const [amount,setAmount]=useState(''),[prep,setPrep]=useState(''),[travel,setTravel]=useState(''),[after,setAfter]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[pending,setPending]=useState<Action|null>(null);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const startsAt=Date.parse(row.startsAt),endsAt=Date.parse(row.endsAt);
  const [,refreshClock]=useState(0);
  const now=Date.now();
  const expired=!Number.isFinite(startsAt)||startsAt<=now;
  const departureFor=(v:Buffers)=>startsAt-(v.prepMinutes+v.travelMinutes)*60_000;
  const cutoff=(action:Action)=>action.kind==='propose'?departureFor(action.buffers):startsAt;
  async function send(action:Action){
    if(lock.current||disabled||!navigator.onLine)return;
    const deadline=cutoff(action);
    // Browser timers may be throttled while hidden; check again at the write boundary.
    if(!Number.isFinite(deadline)||deadline<=Date.now()){
      refreshClock(n=>n+1);
      return;
    }
    lock.current=true;setBusy(true);setError('');setPending(action);
    try{
      if(action.kind==='propose'){
        const data=await post(path,{version:row.version,scopeId:scope.scopeId,callOut:action.callOut,buffers:action.buffers});
        checkPriceProposal(data,row,scope,action.callOut,action.buffers);
      }else{
        checkPriceReview(await post(path+'/review',{version:row.version,priceId:action.prior.priceId}),row,scope,action.prior);
      }
      if(alive.current){setPending(null);await read.reload();}
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Результат не подтверждён');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  const empty=read.data?.kind==='planned_price_empty'?read.data:null,price=read.data?.kind==='planned_price'?read.data:null;
  const callOut=/^\d+(?:[.,]\d{1,2})?$/.test(amount)?Math.round(Number(amount.replace(',','.'))*100):NaN;
  const mins=[prep,travel,after].map(s=>/^\d+$/.test(s)?Number(s):NaN);
  const buffers={prepMinutes:mins[0],travelMinutes:mins[1],afterMinutes:mins[2]};
  const departureAt=departureFor(buffers);
  const retryCutoff=pending?cutoff(pending):NaN;
  useEffect(()=>{
    let timer:number|undefined;
    const schedule=()=>{
      window.clearTimeout(timer);
      const current=Date.now();
      const next=Math.min(...[startsAt,departureAt,retryCutoff].filter(t=>Number.isFinite(t)&&t>current));
      if(Number.isFinite(next))timer=window.setTimeout(update,Math.min(2_147_483_647,Math.max(1,next-current)));
    };
    const update=()=>{refreshClock(n=>n+1);schedule();};
    schedule();
    window.addEventListener('focus',update);
    document.addEventListener('visibilitychange',update);
    return()=>{
      window.clearTimeout(timer);
      window.removeEventListener('focus',update);
      document.removeEventListener('visibilitychange',update);
    };
  },[startsAt,departureAt,retryCutoff]);
  const departureExpired=!!empty&&row.side==='performer'&&Number.isFinite(departureAt)&&departureAt<=now;
  const retryExpired=!!pending&&(!Number.isFinite(retryCutoff)||retryCutoff<=now);
  const valid=!!empty&&Number.isSafeInteger(callOut)&&callOut>=empty.limits.floor&&callOut<=empty.limits.ceil&&
    mins.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1440)&&buffers.prepMinutes>=empty.minPrep&&buffers.travelMinutes>=1&&buffers.afterMinutes>=1&&
    departureAt>now&&endsAt-startsAt+mins.reduce((a,b)=>a+b,0)*60000<=48*3600000;
  const blocked=busy||disabled||expired||!!pending;
  const sandboxBooking=isPlannedVisitSandbox();
  return <section className="card stack" aria-label="Цена и интервал с буферами">
    <h3>Цена мастера и интервал с запасом</h3>
    <p className="note">Предложение стоимости выезда и почасовой ставки. Фактические работы, ожидание и запчасти оплачиваются отдельно по будущим согласованным условиям. Само предложение не создаёт заказ и не бронирует время.</p>
    {read.loading&&<p role="status">Проверяем предложение…</p>}{read.error&&<p role="alert">{read.error}</p>}{error&&<p role="alert">{error}</p>}
    {expired?<p role="status">Время предложения прошло. Согласуйте новое время выезда.</p>:retryExpired?<p role="status">Окно выезда для прежнего предложения прошло. Можно проверить цену без повторной отправки.</p>:departureExpired?<p role="status">На сборы и дорогу уже не хватает времени. Проверьте буферы или согласуйте новый интервал.</p>:null}
    {pending&&!busy&&<div className="stack"><button type="button" className="btn ghost" disabled={disabled||retryExpired} onClick={()=>void send(pending)}>Повторить предложение или решение</button><button type="button" className="btn ghost small" onClick={()=>{setPending(null);setError('');void read.reload();}}>Проверить цену без повтора</button></div>}
    <button type="button" className="btn ghost small" disabled={busy||!!pending} onClick={()=>void read.reload()}>Обновить цену</button>
    {empty&&(row.side==='performer'?<>
      <p>Допустимая цена выезда: {rub(empty.limits.floor)} — {rub(empty.limits.ceil)}. Обычная: {rub(empty.limits.usual)}.</p>
      {empty.hour!==null&&<p>Почасовая ставка по профилю или тарифу: {rub(empty.hour)}</p>}
      <label className="stack">Цена выезда, ₽<input className="field" inputMode="decimal" value={amount} disabled={blocked} onChange={e=>setAmount(e.currentTarget.value)}/></label>
      <label className="stack">Сборы, минут (не менее {empty.minPrep})<input className="field" inputMode="numeric" value={prep} disabled={blocked} onChange={e=>setPrep(e.currentTarget.value)}/></label>
      <label className="stack">Дорога до машины, минут<input className="field" inputMode="numeric" value={travel} disabled={blocked} onChange={e=>setTravel(e.currentTarget.value)}/></label>
      <label className="stack">Запас после работ, минут<input className="field" inputMode="numeric" value={after} disabled={blocked} onChange={e=>setAfter(e.currentTarget.value)}/></label>
      <p className="note">Укажите реальные ожидаемые затраты времени. Внешние работы и маршрут системой не подтверждены. Весь интервал — не более 48 часов, включая буферы.</p>
      <button className="btn" type="button" disabled={blocked||!valid} onClick={()=>void send({kind:'propose',callOut,buffers})}>Предложить цену и интервал</button>
    </>:<p className="note">Мастер ещё не предложил стоимость и запас времени.</p>)}
    {price&&<>
      <b>Выезд со сбором клиента: {rub(price.proposal.amount.callOutWithFee)}</b>
      <span>Выезд: {rub(price.proposal.amount.callOut)} · сбор: {rub(price.proposal.amount.clientFee)}</span>
      {price.proposal.amount.hour!==null&&<span>Ставка за час (без включения в выезд): {rub(price.proposal.amount.hour)}</span>}
      <span>Предложенный интервал с буферами: {time(price.proposal.interval.startsAt)} — {time(price.proposal.interval.endsAt)} МСК</span>
      <span>Сборы: {price.proposal.interval.prepMinutes} мин · дорога: {price.proposal.interval.travelMinutes} мин · запас после работ: {price.proposal.interval.afterMinutes} мин</span>
      {price.capacity.overlap||price.capacity.activeJob?<p role="status" className="banner warn">Известный конфликт занятости. Требуется повторное согласование.</p>:<p className="note">Известных конфликтов сейчас нет. Это не гарантия и не резервирование.</p>}
      {price.reviewed?<p role="status">Владелец ознакомился с ценой и интервалом. {sandboxBooking?'Подтверждение записи выполняется отдельной кнопкой.':'Брони, заказа и оплаты нет.'}</p>:row.side==='owner'&&<button type="button" className="btn" disabled={blocked||price.capacity.overlap||price.capacity.activeJob} onClick={()=>void send({kind:'review',prior:price})}>Ознакомился с ценой и интервалом</button>}
      {price.reviewed&&row.side==='owner'&&(sandboxBooking?
        <PlannedVisitSandboxBooking key={userId+':'+row.id+':'+price.priceId} row={row} price={price} disabled={blocked||price.capacity.overlap||price.capacity.activeJob}/>: 
        <CheckoutReadiness key={price.priceId} row={row} price={price} userId={userId}/>)}
      <p className="note">Изменения требуют новой версии предложения времени.</p>
    </>}
  </section>;
}
