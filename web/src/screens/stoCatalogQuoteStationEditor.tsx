import React,{useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {getToken,post} from '../api.ts';
import {formatStoQuoteMoney,formatStoQuoteQuantity,isStoQuoteFresh,sameStoQuoteScope,
  STO_QUOTE_MAX_AGE_MS,type StoQuoteScope} from './stoCatalogQuoteView.ts';
import {validateStoStationCatalog,previewStoStationQuote,makeStoStationSubmission,StoStationQuoteCoordinator,
  type StoStationCatalog,type StoStationQuoteBasis,type StoStationDraftRow} from './stoCatalogQuoteStationDraft.ts';

export type StoStationQuoteCapability=Readonly<{
  coordinator:StoStationQuoteCoordinator;catalog:StoStationCatalog|null;
  isCurrent:(scope:StoQuoteScope)=>boolean;
}>;
type Props={scope:StoQuoteScope;capability:StoStationQuoteCapability;basis:StoStationQuoteBasis|null;
  isReadCurrent:()=>boolean;invalidateRead:()=>void};
function allowed(p:Props){
  try{return p.scope.side==='station'&&!!getToken()&&navigator.onLine&&document.visibilityState==='visible'&&
    p.isReadCurrent()===true&&p.capability.isCurrent(p.scope)===true;}catch{return false;}
}
export function StoCatalogQuoteStationEditor(p:Props){
  const coordinator=p.capability.coordinator;
  const pending=useSyncExternalStore(coordinator.subscribe,coordinator.snapshot,()=>null);
  const [rows,setRows]=useState<StoStationDraftRow[]>([]);
  const [reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false);
  const latest=useRef(p),mounted=useRef(false),generation=useRef(0);
  function resetDraft(){
    if(mounted.current){setRows([]);setReason('');setConfirmed(false);}
  }
  function invalidate(){generation.current++;resetDraft();}
  useLayoutEffect(()=>{
    const old=latest.current;latest.current=p;
    if(!sameStoQuoteScope(old.scope,p.scope)||old.capability.coordinator!==coordinator||!allowed(p))invalidate();
    else if(old.basis!==p.basis||old.capability.catalog!==p.capability.catalog)resetDraft();
  },[p]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const events=['blur','pagehide','offline','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(e=>window.addEventListener(e,invalidate));document.addEventListener('visibilitychange',invalidate);
    return ()=>{mounted.current=false;invalidate();events.forEach(e=>window.removeEventListener(e,invalidate));
      document.removeEventListener('visibilitychange',invalidate);};
  },[]);
  useLayoutEffect(()=>{
    const catalog=p.capability.catalog;
    if(!catalog||!isStoQuoteFresh(catalog.receivedAt,performance.now()))return;
    const timer=setTimeout(resetDraft,Math.max(0,catalog.receivedAt+STO_QUOTE_MAX_AGE_MS-performance.now()));
    return ()=>clearTimeout(timer);
  },[p.capability.catalog]);
  const current=(scope:StoQuoteScope,bearer:string)=>mounted.current&&getToken()===bearer&&
    sameStoQuoteScope(scope,latest.current.scope)&&coordinator===latest.current.capability.coordinator&&allowed(latest.current);
  async function send(retry:boolean){
    const live=latest.current,bearer=getToken();
    if(!bearer||!allowed(live)||live.capability.coordinator!==coordinator)return;
    const scope={...live.scope};let attempt;
    try{
      if(retry)attempt=coordinator.retry(scope,confirmed);
      else{
        if(!live.basis||!live.capability.catalog||typeof crypto.randomUUID!=='function')return;
        attempt=coordinator.begin(scope,live.basis,live.capability.catalog,performance.now(),rows,reason,confirmed,crypto.randomUUID());
      }
    }catch{return;}
    resetDraft();live.invalidateRead();const g=generation.current;
    try{
      if(!current(scope,bearer)){coordinator.uncertain(attempt.attempt);return;}
      const ack=await post<unknown>('/api/sto-repair-revisions/'+encodeURIComponent(scope.bookingId)+
        '/catalog/station/submit',attempt.body);
      if(generation.current!==g||!current(scope,bearer)){coordinator.uncertain(attempt.attempt);return;}
      coordinator.settle(attempt.attempt,ack,performance.now());
    }catch{coordinator.uncertain(attempt.attempt);}
  }
  if(!allowed(p))return null;
  if(pending&&!sameStoQuoteScope(pending.scope,p.scope))return <span className="note">Сначала разрешите незавершённую отправку сметы.</span>;
  if(pending){
    if(pending.phase==='sending')return <span role="status">Ожидаем подтверждение отправки…</span>;
    if(pending.phase==='uncertain')return <div className="stack">
      <span className="note" role="alert">Результат неизвестен. Повтор той же команды может отправить смету сейчас.</span>
      <span>Версия {pending.body.version}, предварительно {formatStoQuoteMoney(pending.preview.total)}</span>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Подтверждаю повтор той же сметы.</label>
      <button className="btn ghost small" type="button" disabled={!confirmed} onClick={()=>send(true)}>Повторить отправку</button>
    </div>;
    return <div className="stack"><span role="status">Сервер подтвердил отправку. Обновите смету и проверьте состав.</span>
      <button className="btn ghost small" type="button" disabled={!p.basis||!isStoQuoteFresh(p.basis.receivedAt,performance.now())}
        onClick={()=>{if(allowed(p)&&p.basis&&!coordinator.reconcile(p.scope,p.basis,performance.now()))
          setConfirmed(true);}}>Сверить обновлённую смету</button>
      {confirmed&&<span className="note" role="alert">Точное совпадение не подтверждено. Новая отправка заблокирована.</span>}
    </div>;
  }
  if(!p.basis||!p.capability.catalog||!isStoQuoteFresh(p.basis.receivedAt,performance.now()))return null;
  const catalog=p.capability.catalog;let items;
  try{items=validateStoStationCatalog(p.scope,catalog,performance.now());}catch{
    return <span className="note">Обновите каталог услуг и запчастей.</span>;
  }
  let preview=null,canSend=false;
  try{
    preview=previewStoStationQuote(p.scope,catalog,performance.now(),rows);
    if(confirmed)canSend=!!makeStoStationSubmission(p.scope,p.basis,catalog,performance.now(),rows,reason,true,'preview-request-0001');
  }catch{/* Invalid draft is not sendable. */}
  function change(next:StoStationDraftRow[]){setRows(next);setConfirmed(false);}
  return <section className="stack" aria-label="Новая предварительная смета">
    <b>Новая предварительная смета</b>
    <span className="note">Позиции из действующего каталога. Цена проверяется сервером; это не окончательный счёт.</span>
    {rows.map((row,i)=><div className="stack" key={i}>
      <label>Работа или запчасть<select value={row.itemId} onChange={e=>change(rows.map((v,j)=>j===i?{...v,itemId:e.target.value}:v))}>
        <option value="">Выберите позицию</option>
        {items.filter(item=>item.id===row.itemId||!rows.some(r=>r.itemId===item.id)).map(item=><option key={item.id} value={item.id}>
          {item.category==='work'?'Работа':'Запчасть'}: {item.name} · {formatStoQuoteMoney(item.grossUnitKopecks)}/{item.unit}
        </option>)}
      </select></label>
      <label>Количество<input inputMode="decimal" value={row.quantity} onChange={e=>change(rows.map((v,j)=>j===i?{...v,quantity:e.target.value}:v))}/></label>
      <button className="btn ghost small" type="button" onClick={()=>change(rows.filter((_,j)=>j!==i))}>Удалить позицию</button>
    </div>)}
    <button className="btn ghost small" type="button" disabled={rows.length>=Math.min(100,items.length)}
      onClick={()=>change([...rows,{itemId:'',quantity:'1'}])}>Добавить позицию</button>
    <label>Комментарий к новой версии<textarea maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
    {preview&&<>
      {preview.lines.map(l=><span key={l.itemId}>{l.name}: {formatStoQuoteQuantity(l.quantityMilli)} {l.unit} × {formatStoQuoteMoney(l.grossUnitKopecks)} = {formatStoQuoteMoney(l.grossKopecks)}</span>)}
      <span>Работы: {formatStoQuoteMoney(preview.work)}</span><span>Запчасти: {formatStoQuoteMoney(preview.parts)}</span>
      <b>Предварительно: {formatStoQuoteMoney(preview.total)}</b>
      <span className="note">{preview.taxComplete?'Включённый налог: ':'Известная часть налога: '}{formatStoQuoteMoney(preview.knownTax)}{!preview.taxComplete&&'. Разбивка неполная.'}</span>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Подтверждаю состав новой версии и отправку клиенту.</label>
      <button className="btn" type="button" disabled={!canSend} onClick={()=>send(false)}>Отправить смету</button>
    </>}
    {rows.length>0&&!preview&&<span className="note">Проверьте выбранные позиции и количество.</span>}
  </section>;
}
