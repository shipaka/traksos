import './stoNightAgreement20261213.css';
import {useEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeNight,sameAcceptedNightRevision,nightActions,nightDraft,nightReceiptMatches,sameNightVersion,type NightView} from './stoNightAgreementView.ts';
type Party='station'|'customer';
type Kind='propose'|'accept'|'withdraw';
const labels={pending:'Ожидает подтверждения',confirmed:'Согласовано обеими сторонами',expired:'Срок подтверждения истёк',withdrawn:'Соглашение отозвано',stale:'Требуется пересогласование',elapsed:'Интервал завершился'};
const fmt=(ms:number)=>new Date(ms).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
const hm=(m:number)=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const partyLabel=(p:Party)=>p==='station'?'СТО':'Клиент';
const interval=(a:{startMs:number;endMs:number})=>fmt(a.startMs)+' — '+fmt(a.endMs)+' МСК';
export function StoNightAgreementPanel({bookingId,party,status}:{bookingId:string;party:Party;status:string}){
  const {me}=useMe();
  if(!me||!getToken()||(party==='station'?!me.roles.includes('service'):!me.roles.some(r=>r==='client'||r==='driver')))return null;
  return <Body key={me.id+':'+bookingId+':'+party+':'+status} bookingId={bookingId} party={party}/>;
}
function Body({bookingId,party}:{bookingId:string;party:Party}){
  const [data,setData]=useState<NightView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
  const [notice,setNotice]=useState(''),[stale,setStale]=useState(false),[reconcile,setReconcile]=useState(false);
  const [start,setStart]=useState(''),[end,setEnd]=useState(''),[expiry,setExpiry]=useState('');
  const epoch=useRef(0),working=useRef(false),reading=useRef(false),statusRef=useRef<HTMLSpanElement>(null),focusAfter=useRef(false),token=getToken();
  const sectionRef=useRef<HTMLElement>(null),progressRef=useRef<HTMLSpanElement>(null),refreshRef=useRef<HTMLButtonElement>(null);
  const lastSnapshot=useRef<NightView|null>(null),hasDraft=useRef(false),writeStarted=useRef(false);
  hasDraft.current=!!(start||end||expiry);
  function keepFocus(){
    const active=document.activeElement;
    if(active&&sectionRef.current?.contains(active))progressRef.current?.focus();
  }
  useEffect(()=>{
    if(!loading&&!busy&&error&&document.activeElement===progressRef.current)refreshRef.current?.focus();
  },[loading,busy,error]);
  const path='/api/bookings/'+encodeURIComponent(bookingId)+'/night-agreement';
  const valid=(n:number)=>n===epoch.current&&!!token&&token===getToken()&&!document.hidden;
  async function read(){return decodeNight(await get<unknown>(path),bookingId,party);}
  function apply(x:NightView){lastSnapshot.current=x;setData(x);setStale(false);}
  async function refresh(){
    if(working.current||reading.current||document.hidden||!token||token!==getToken())return;
    reading.current=true;setLoading(true);setError('');setStale(true);
    const n=++epoch.current;
    try{
      const x=await read();if(!valid(n))return;
      const previous=lastSnapshot.current;
      if(hasDraft.current&&previous&&!sameNightVersion(previous,x)){
        setReconcile(true);setNotice('Условия изменились. Введённый интервал сохранён; сначала сверьте новое соглашение.');
      }
      apply(x);
    }
    catch{if(valid(n)){setData(null);setError('Согласование недоступно. Повторите чтение.');}}
    finally{if(valid(n)){reading.current=false;setLoading(false);}}
  }
  useEffect(()=>{
    function reset(){
      ++epoch.current;setData(null);setError('');setNotice('');setBusy(false);setLoading(false);setStale(false);setReconcile(false);
      working.current=false;reading.current=false;focusAfter.current=false;writeStarted.current=false;lastSnapshot.current=null;
      setStart('');setEnd('');setExpiry('');
      if(!document.hidden&&token===getToken())void refresh();
    }
    function onVisibility(){
      if(document.hidden){
        ++epoch.current;setData(null);setLoading(false);setBusy(false);setStale(true);
        if(writeStarted.current){setReconcile(true);setNotice('Проверьте итог действия после возвращения.');}
        working.current=false;reading.current=false;focusAfter.current=false;writeStarted.current=false;
      }else if(token===getToken())void refresh();
    }
    reset();document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('traksos-auth-external-change',reset);window.addEventListener('traksos-auth-expired',reset);window.addEventListener('traksos-auth-session-change',reset);
    return ()=>{++epoch.current;document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('traksos-auth-external-change',reset);window.removeEventListener('traksos-auth-expired',reset);window.removeEventListener('traksos-auth-session-change',reset);};
  },[bookingId,party,token]);
  useEffect(()=>{
    if(!data||data.state!=='pending'||!data.agreement)return;
    const remaining=Math.max(0,data.agreement.expiresMs-data.observedAtMs);
    // Browser timing can only mark a snapshot stale, never decide agreement state.
    if(remaining>2147483647)return;
    const timer=window.setTimeout(()=>{setStale(true);void refresh();},remaining);
    return ()=>window.clearTimeout(timer);
  },[data]);
  useEffect(()=>{if(focusAfter.current&&!busy&&data){focusAfter.current=false;if(document.activeElement===progressRef.current)statusRef.current?.focus();}},[data,busy]);
  async function action(kind:Kind){
    if(!data||stale||loading||reconcile||working.current||reading.current||!nightActions(data)[kind]||token!==getToken()||document.hidden)return;
    const selected=data, draft=nightDraft(selected,start,end,expiry);
    if(kind==='propose'&&!draft.valid){setError('Проверьте выделенные поля.');return;}
    if(kind==='withdraw'&&selected.agreement&&!window.confirm('Отозвать интервал '+interval(selected.agreement)+'? Это не отменяет заявку.'))return;
    if(kind==='propose'&&selected.state==='pending'&&selected.agreement&&draft.a!==null&&draft.b!==null&&
      !window.confirm('Заменить '+interval(selected.agreement)+' на '+interval({startMs:draft.a,endMs:draft.b})+'? Старое предложение перестанет действовать.'))return;
    keepFocus();working.current=true;setBusy(true);setError('');setNotice('');const n=++epoch.current;
    let postStarted=false,receipt=false;
    try{
      // Always re-read before a decision; an old confirmation must not apply to a new interval.
      if(kind==='accept'){
        const fresh=await read();if(!valid(n))return;
        apply(fresh);
        if(!sameNightVersion(selected,fresh)||!nightActions(fresh).accept){
          setNotice('Согласование изменилось. Проверьте актуальные условия.');return;
        }
      }
      const binding={expectedRevision:selected.latestRevision,expectedBookingRevision:selected.binding.bookingRevision,expectedScheduleRevision:selected.binding.scheduleRevision};
      const body=kind==='propose'?{...binding,kind,startLocal:start,endLocal:end,expiresMs:draft.e}:{...binding,kind};
      if(!valid(n))return;
      postStarted=true;writeStarted.current=true;
      const raw=await post<unknown>(path,body);if(!valid(n))return;
      receipt=nightReceiptMatches(raw,selected,kind,draft);
      if(receipt){setStart('');setEnd('');setExpiry('');setNotice('Запись подтверждена сервером.');focusAfter.current=true;}
      else {setReconcile(true);setNotice('Исход действия не подтверждён. Сначала сверьте соглашение.');}
    }catch{
      if(!valid(n))return;
      if(!postStarted){setData(null);setError('Не удалось перечитать соглашение. Действие не отправлено.');return;}
      setReconcile(true);setNotice('Исход действия не установлен. Проверьте соглашение перед повтором.');
    }finally{
      if(valid(n)){
        if(postStarted){
          try{
            const fresh=await read();
            if(valid(n)){
              apply(fresh);
              if(!receipt&&kind==='accept'&&sameAcceptedNightRevision(selected,fresh)){
                receipt=true;setReconcile(false);setStart('');setEnd('');setExpiry('');
                setNotice('Подтверждение сверено с сервером.');focusAfter.current=true;
              }else if(receipt&&(fresh.latestRevision!==selected.latestRevision+1||fresh.binding.bookingRevision!==selected.binding.bookingRevision||fresh.binding.scheduleRevision!==selected.binding.scheduleRevision)){
                setReconcile(true);setNotice('Запись подтверждена, но состояние изменилось. Сверьте актуальные условия.');
              }
            }
          }
          catch{if(valid(n)){setData(null);setStale(true);setError(receipt?'Запись подтверждена. Не удалось прочитать итоговое состояние; нажмите «Обновить», не повторяйте действие.':'Не удалось прочитать актуальное соглашение.');}}
        }
        if(valid(n)){working.current=false;writeStarted.current=false;setBusy(false);}
      }
    }
  }
  if(!token||token!==getToken()||document.hidden)return null;
  const actions=data?nightActions(data):null,locked=busy||loading||stale||reconcile;
  const draft=data?nightDraft(data,start,end,expiry):null;
  return <section ref={sectionRef} className="card stack sto-night-agreement" aria-label="Ночной приём по согласованию">
    <b>Ночной приём по согласованию</b>
    <button ref={refreshRef} className="btn ghost small" aria-disabled={busy||loading} onClick={()=>{if(!busy&&!loading){keepFocus();void refresh();}}}>{loading?'Обновляем…':'Обновить'}</button>
    <span ref={progressRef} tabIndex={-1} className="note sto-night-progress" role="status">{notice||(busy?'Проверяем соглашение…':loading?'Загружаем актуальное соглашение…':'Ночное соглашение')}</span>
    {error&&<span className="note" role="alert">{error}</span>}
    {data&&<>
      <span ref={statusRef} tabIndex={-1} role="status">{data.state?labels[data.state]:'Предложений пока нет'}{stale?' — требуется обновление':''}</span>
      {data.state==='pending'&&data.agreement&&<span className="note">{data.agreement.proposedBy===party?'Ждём ответ '+(party==='station'?'клиента':'СТО'):'Требуется ваше решение'}. До {fmt(data.agreement.expiresMs)} МСК.</span>}
      {data.state==='stale'&&<span className="note">Запись или график изменились. Старый интервал больше не действует; предложите новый, если согласование доступно.</span>}
      {!data.canNegotiate&&<span className="note">Для текущего состояния согласование недоступно.</span>}
      {data.agreement&&<dl className="kv">
        <dt>Интервал (МСК)</dt><dd>{interval(data.agreement)}</dd>
        <dt>Предложил</dt><dd>{partyLabel(data.agreement.proposedBy)}</dd>
        <dt>Подтвердить до</dt><dd>{fmt(data.agreement.expiresMs)} МСК</dd>
        {data.agreement.acceptedAtMs!==null&&<><dt>Подтверждено</dt><dd>{fmt(data.agreement.acceptedAtMs)} МСК</dd></>}
        {data.agreement.withdrawnAtMs!==null&&data.agreement.withdrawnBy!==null&&<><dt>Отозвано</dt><dd>{fmt(data.agreement.withdrawnAtMs)} МСК · {partyLabel(data.agreement.withdrawnBy)}</dd></>}
      </dl>}
      <span className="note">Согласование не резервирует пост или мастера, не меняет график СТО, стоимость и статус записи.</span>
      {reconcile&&<button className="btn ghost" disabled={busy||loading||stale} onClick={()=>{keepFocus();setReconcile(false);setNotice('Условия сверены пользователем.');}}>Я проверил актуальные условия</button>}
      {actions?.accept&&<><span className="note">Подтверждаемый интервал: {data.agreement&&interval(data.agreement)}. Это не резервирование поста.</span><button className="btn sto-night-confirm" disabled={locked} onClick={()=>action('accept')}>Подтвердить предложенный интервал</button></>}
      {actions?.withdraw&&<button className="btn ghost" disabled={locked} onClick={()=>action('withdraw')}>Отозвать согласование (не отменяет заявку)</button>}
      {actions?.propose&&draft&&<div className="stack">
        <span className="note">Допустимое ночное окно {hm(data.policy.startMinute)}–{hm(data.policy.endMinute)} МСК, до {data.policy.maxDurationMinutes} мин. на интервал.</span>
        <label>Начало (МСК)<input className="field" type="datetime-local" value={start} disabled={locked} aria-invalid={!!draft.startError} onChange={e=>setStart(e.target.value)}/>{draft.startError&&<span className="note">{draft.startError}</span>}</label>
        <label>Окончание (МСК)<input className="field" type="datetime-local" value={end} disabled={locked} aria-invalid={!!draft.endError} onChange={e=>setEnd(e.target.value)}/>{draft.endError&&<span className="note">{draft.endError}</span>}</label>
        {draft.duration!==null&&<span className="note">Длительность: {draft.duration} мин. (максимум {data.policy.maxDurationMinutes}).</span>}
        <label>Подтвердить до (МСК)<input className="field" type="datetime-local" value={expiry} disabled={locked} aria-invalid={!!draft.expiryError} onChange={e=>setExpiry(e.target.value)}/>{draft.expiryError&&<span className="note">{draft.expiryError}</span>}</label>
        <button className="btn" disabled={locked||!draft.valid} onClick={()=>action('propose')}>{data.state==='pending'?'Предложить другой интервал':'Предложить интервал'}</button>
      </div>}
    </>}
  </section>;
}
