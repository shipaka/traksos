import {useState,useEffect,useLayoutEffect,useRef} from 'react';
import {api,ApiError} from '../api.ts';
import {ShareMiniReport,ReceivedMiniReports} from './miniReportSharing.tsx';
import {miniFilterState,mergeMiniPage,miniHistoryStatus} from './miniJournalRecovery20261209.ts';
import {MiniReportPagination} from './miniReportPagination.tsx';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {miniKeyIsVisible} from './miniShareRecovery20261211.ts';
import {miniAdapterLabel,miniFormatLabel,miniOutcomeLabel,miniRouteLabel,miniVehicleLabel} from './miniReportLabels20261212.ts';
type Sub={accountId:string,expiresAt:number,active:boolean,hasKey:boolean}|null;
type Point={lat:number,lon:number,capturedAt:number,accuracyM:number};
type GarageVehicle={id:string,brand:string,model:string|null,plate:string|null};
type Trailer=GarageVehicle&{archived_at:string|null};
const garageLabel=(vehicle:GarageVehicle)=>[vehicle.brand,vehicle.model,vehicle.plate].filter(Boolean).join(' · ');
const trailerLabel=(trailer:Trailer)=>'Прицеп · '+garageLabel(trailer)+(trailer.archived_at?' (архив)':'');
type Report={id:string,observed_at:string,received_at:string,garage_vehicle_id:string|null,garage_trailer_id:string|null,diagnostic_order_id:string|null,shared:boolean,payload:{observedAt:number,kind:string,vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,route:string,origin:string,outcome:string,details:string[],diagnosticEvidence?:unknown,apkVersion:number,location:Point|null}};
type GarageStatus='loading'|'ready'|'error';
type GaragePage={items:GarageVehicle[];nextOffset?:number|null};
const garageUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function garagePageOffset(page:GaragePage,offset:number){
  if(page.nextOffset==null)return null;
  if(page.nextOffset!==offset+100)throw new Error('Invalid Mini garage cursor');
  return page.nextOffset;
}
type Cursor={beforeAt:string,beforeId:string};
const miniReadTemporary=(error:unknown)=>error instanceof ApiError&&(
  (error.status===0&&error.code==='network')||error.status===408||error.status===429||
  (error.status>=500&&error.status<600));
type RetryKind='subscription'|'vehicles'|'trailers'|'history'|'garage-more';
type RetryIntent={source:HTMLButtonElement;handoff:boolean};
function useMiniReadRetry(){
  const attempts=useRef(new Map<RetryKind,RetryIntent>());
  useEffect(()=>{
    const onFocus=(e:FocusEvent)=>{
      for(const attempt of attempts.current.values())if(e.target!==attempt.source)attempt.handoff=false;
    };
    const onPointer=(e:PointerEvent)=>{
      for(const attempt of attempts.current.values())
        if(e.target instanceof Node&&!attempt.source.contains(e.target))attempt.handoff=false;
    };
    document.addEventListener('focusin',onFocus);
    document.addEventListener('pointerdown',onPointer,true);
    return ()=>{
      document.removeEventListener('focusin',onFocus);
      document.removeEventListener('pointerdown',onPointer,true);
    };
  },[]);
  return {
    active:(kind:RetryKind)=>attempts.current.has(kind),
    cancel:(kind:RetryKind)=>attempts.current.delete(kind),
    run(kind:RetryKind,source:HTMLButtonElement,reload:()=>void){
      if(attempts.current.has(kind))return;
      attempts.current.set(kind,{source,handoff:document.activeElement===source});
      reload();
    },
    settle(kind:RetryKind,pending:boolean,failed:boolean,target:HTMLElement|null){
      const attempt=attempts.current.get(kind);
      if(!attempt||pending)return;
      attempts.current.delete(kind);
      if(!attempt.handoff)return;
      const focus=document.activeElement;
      if(failed){
        if(focus===attempt.source)attempt.source.scrollIntoView({block:'center',behavior:'instant'});
        return;
      }
      if(focus!==document.body&&focus!==attempt.source)return;
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'center',behavior:'instant'});
    },
  };
}
const time=(x:string|number)=>new Date(x).toLocaleString('ru-RU');
export function MiniCabinet({initialVehicleId=''}:{initialVehicleId?:string}){
  const [sub,setSub]=useState<Sub>(null),[subLoaded,setSubLoaded]=useState(false),[subBusy,setSubBusy]=useState(true),[subError,setSubError]=useState('');
  const [token,setToken]=useState(''),[rows,setRows]=useState<Report[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const [vehicles,setVehicles]=useState<GarageVehicle[]>([]),[vehicleId,setVehicleId]=useState(initialVehicleId);
  const [trailers,setTrailers]=useState<Trailer[]>([]);
  const [vehicleStatus,setVehicleStatus]=useState<GarageStatus>('loading'),[trailerStatus,setTrailerStatus]=useState<GarageStatus>('loading');
  const garageBusy=vehicleStatus==='loading'||trailerStatus==='loading';
  const [garageNext,setGarageNext]=useState<number|null>(null);
  const [garageMoreBusy,setGarageMoreBusy]=useState(false),[garageMoreError,setGarageMoreError]=useState('');
  const garageMoreLock=useRef(false);
  const garageRetryButton=useRef<HTMLButtonElement>(null);
  const [historyRefresh,setHistoryRefresh]=useState({pending:false,revision:0});
  const fullRefreshLock=useRef(false);
  const [historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState(''),[historyLoaded,setHistoryLoaded]=useState(false),[failedCursor,setFailedCursor]=useState<Cursor|null>(null);
  const [lastPage,setLastPage]=useState(false);
  const [uncertainDelete,setUncertainDelete]=useState<string|null>(null);
  const historyHeading=useRef<HTMLHeadingElement>(null);
  const subscriptionHeading=useRef<HTMLHeadingElement>(null);
  const garageFilter=useRef<HTMLSelectElement>(null);
  const retryFocus=useMiniReadRetry();
  const filterRef=useRef(vehicleId),historySeq=useRef(0),vehicleSeq=useRef(0),trailerSeq=useRef(0),subSeq=useRef(0),alive=useRef(true),mutation=useRef(false);
  filterRef.current=vehicleId;
  const scope=miniFilterState(vehicleId,vehicles,trailers,(vehicleId.startsWith('trailer-')?trailerStatus:vehicleStatus)==='ready');
  const allowed=scope==='all'||scope==='confirmed';
  const selectedTrailer=scope==='confirmed'?trailers.find(t=>'trailer-'+t.id===vehicleId):undefined;
  const selectedVehicle=scope==='confirmed'&&!selectedTrailer?vehicles.find(v=>v.id===vehicleId):undefined;
  const selectedLabel=selectedTrailer?trailerLabel(selectedTrailer):selectedVehicle?garageLabel(selectedVehicle):'';
  async function run(fn:()=>Promise<void>){if(mutation.current)return;mutation.current=true;setBusy(true);setMsg('');try{await fn();}catch{setMsg('Не удалось подтвердить результат операции.');}finally{mutation.current=false;if(alive.current)setBusy(false);}}
  async function refreshSub(){const n=++subSeq.current;setSubBusy(true);setSubError('');setSubLoaded(false);try{
    const value=await api<Sub>('GET','/api/me/mini-subscription');
    if(alive.current&&n===subSeq.current){setSub(value);if(!value?.active||!value.hasKey)setToken('');setSubLoaded(true);}
  }catch(error){if(alive.current&&n===subSeq.current){if(error instanceof ApiError&&[401,403,404].includes(error.status)){setToken('');setSub(null);}setSubError('Не удалось загрузить подписку');}}
  finally{if(alive.current&&n===subSeq.current)setSubBusy(false);}}
  async function refreshGarage(kind:'vehicle'|'trailer'){
    const isTrailer=kind==='trailer';
    const seq=isTrailer?trailerSeq:vehicleSeq;
    const setStatus=isTrailer?setTrailerStatus:setVehicleStatus;
    const n=++seq.current;
    setStatus('loading');
    if(!isTrailer){setGarageNext(null);setGarageMoreError('');}
    try{
      if(isTrailer){
        const data=await api<{items:Trailer[]}>('GET','/api/me/mini-trailers');
        if(!Array.isArray(data?.items))throw new Error('Invalid Mini trailer response');
        if(alive.current&&n===seq.current){setTrailers(data.items);setStatus('ready');}
        return;
      }
      const page=await api<GaragePage>('GET','/api/me/mini-garage');
      if(!Array.isArray(page?.items))throw new Error('Invalid Mini garage response');
      const nextOffset=garagePageOffset(page,0);
      let items=page.items;
      const selected=filterRef.current;
      if(nextOffset!==null&&garageUuid.test(selected)&&!items.some(v=>v.id===selected)){
        try{
          const exact=await api<GaragePage>('GET','/api/me/mini-garage?vehicleId='+encodeURIComponent(selected));
          if(!Array.isArray(exact?.items)||exact.items.length!==1||exact.items[0]?.id!==selected)
            throw new Error('Invalid exact Mini garage response');
          items=[...items,exact.items[0]];
        }catch(error){
          if(!(error instanceof ApiError&&error.status===404))throw error;
        }
      }
      if(alive.current&&n===seq.current){
        setVehicles(items);setGarageNext(nextOffset);setStatus('ready');
      }
    }catch{
      if(alive.current&&n===seq.current){
        if(isTrailer)setTrailers([]);else setVehicles([]);
        setStatus('error');
      }
    }
  }
  async function moreGarage(){
    if(garageNext===null||vehicleStatus!=='ready'||garageMoreLock.current)return;
    const seq=vehicleSeq.current,offset=garageNext;
    garageMoreLock.current=true;setGarageMoreBusy(true);setGarageMoreError('');
    try{
      const page=await api<GaragePage>('GET','/api/me/mini-garage?offset='+offset);
      if(!Array.isArray(page?.items))throw new Error('Invalid Mini garage page');
      const nextOffset=garagePageOffset(page,offset);
      if(alive.current&&seq===vehicleSeq.current){
        setVehicles(old=>[...new Map([...old,...page.items].map(v=>[v.id,v])).values()]);
        setGarageNext(nextOffset);
      }
    }catch(error){
      if(alive.current&&seq===vehicleSeq.current){
        const temporary=miniReadTemporary(error);
        if(temporary)setGarageMoreError('Не удалось загрузить следующую страницу гаража.');
        else{
          // An authorization or malformed response cannot leave previous vehicle data active.
          setVehicles([]);setGarageNext(null);setVehicleStatus('error');
        }
      }
    }finally{
      garageMoreLock.current=false;
      if(alive.current)setGarageMoreBusy(false);
    }
  }
  function refreshAllGarage(){return Promise.all([refreshGarage('vehicle'),refreshGarage('trailer')]);}
  function refreshSubscriptionAndHistory(){
    if(fullRefreshLock.current)return;
    fullRefreshLock.current=true;
    setHistoryRefresh(old=>({...old,pending:true}));
    void refreshSub();
    // Only the explicit combined refresh waits for both garage reads.
    // Individual section retries still belong to their own section.
    void refreshAllGarage().finally(()=>{
      fullRefreshLock.current=false;
      if(alive.current)setHistoryRefresh(old=>({pending:false,revision:old.revision+1}));
    });
  }
  async function load(cursor?:Cursor,filter=filterRef.current){
    if(filter!==filterRef.current)return;
    const n=++historySeq.current;setHistoryBusy(true);setHistoryError('');setFailedCursor(null);
    if(!cursor){setNext(null);setHistoryLoaded(false);setLastPage(false);}
    try{
      const params=new URLSearchParams();if(cursor){params.set('beforeAt',cursor.beforeAt);params.set('beforeId',cursor.beforeId);}if(filter)params.set(filter.startsWith('trailer-')?'trailerId':'vehicleId',filter.startsWith('trailer-')?filter.slice(8):filter);
      const r=await api<{items:Report[],next:Cursor|null}>('GET','/api/me/mini-reports?'+params);
      if(!r||!Array.isArray(r.items)||!r.items.every(x=>x&&typeof x.id==='string'&&x.payload&&Array.isArray(x.payload.details)&&x.payload.details.every(d=>typeof d==='string'))||!(r.next===null||(r.next&&typeof r.next.beforeAt==='string'&&typeof r.next.beforeId==='string')))throw new Error('Invalid private report page');
      if(alive.current&&n===historySeq.current&&filter===filterRef.current){setRows(old=>mergeMiniPage(old,r.items,!!cursor));setNext(r.next);setHistoryLoaded(true);setLastPage(!!cursor&&!r.next);}
    }catch(error){
      if(alive.current&&n===historySeq.current&&filter===filterRef.current){
        const temporary=cursor?miniReadTemporary(error):error instanceof ApiError&&error.status>=500&&error.status<600;
        // An authorization, missing resource or malformed response must not
        // keep private report details from the previous successful read.
        if(!temporary){setRows([]);setNext(null);setHistoryLoaded(false);setLastPage(false);}
        setHistoryError('Не удалось загрузить историю диагностик');
        setFailedCursor(temporary?cursor??null:null);
      }
      throw error;
    }
    finally{if(alive.current&&n===historySeq.current)setHistoryBusy(false);}
  }
  const retryHistory=()=>{void load(failedCursor??undefined).catch(()=>{});};
  function changeFilter(v:string){if(v===vehicleId)return;retryFocus.cancel('history');historySeq.current++;filterRef.current=v;setVehicleId(v);setRows([]);setNext(null);setLastPage(false);setHistoryLoaded(false);setHistoryBusy(false);setHistoryError('');setFailedCursor(null);}
  useEffect(()=>{alive.current=true;void refreshSub();void refreshAllGarage();return()=>{alive.current=false;subSeq.current++;vehicleSeq.current++;trailerSeq.current++;historySeq.current++;};},[]);
  useEffect(()=>{
    if(!allowed){historySeq.current++;setRows([]);setNext(null);setLastPage(false);setHistoryLoaded(false);setHistoryBusy(false);setHistoryError('');return;}
    if(!historyRefresh.pending&&!fullRefreshLock.current)void load(undefined,vehicleId).catch(()=>{});
  },[vehicleId,allowed,historyRefresh.pending,historyRefresh.revision]);
  const historyStatus=miniHistoryStatus(historyBusy,historyError,historyLoaded,rows.length);
  const subscriptionRetry=subBusy&&retryFocus.active('subscription');
  const vehicleRetry=vehicleStatus==='loading'&&retryFocus.active('vehicles');
  const trailerRetry=trailerStatus==='loading'&&retryFocus.active('trailers');
  const historyRetry=historyBusy&&retryFocus.active('history');
  useLayoutEffect(()=>{
    const filter=garageFilter.current?.disabled?historyHeading.current:garageFilter.current;
    retryFocus.settle('subscription',subBusy,!!subError,subscriptionHeading.current);
    retryFocus.settle('vehicles',vehicleStatus==='loading',vehicleStatus==='error',filter);
    retryFocus.settle('trailers',trailerStatus==='loading',trailerStatus==='error',filter);
    retryFocus.settle('garage-more',garageMoreBusy,!!garageMoreError,
      vehicleStatus==='error'?garageRetryButton.current:garageNext===null?filter:null);
    retryFocus.settle('history',historyBusy,!!historyError||!allowed,historyHeading.current);
  });
  async function removeReport(id:string){
    if(uncertainDelete||!confirm('Удалить этот отчёт из личного кабинета? Переданная сводка также будет отозвана.'))return;
    await run(async()=>{let deleted=false;try{await api('DELETE','/api/me/mini-reports/'+id);deleted=true;}
      catch(error){if(error instanceof ApiError&&error.status===403){setMsg('Сервер отклонил удаление отчёта. Проверьте доступ к кабинету.');return;}setUncertainDelete(id);setMsg('Результат удаления не подтверждён. Перечитываем историю; повтор не отправляется автоматически.');}
      try{await load();if(deleted){setMsg('Отчёт удалён.');historyHeading.current?.focus();}}catch{setMsg(deleted?'Сервер подтвердил удаление, но не удалось обновить историю. Повторите только чтение.':'Не удалось сверить историю. Повторите только чтение.');}
    });
  }
  return <main><h1>Mini Diagnostic — мои диагностики</h1>
    <nav aria-label="Диагностика" style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:12}}>
      <a className="btn ghost" href="#/garage">Моя техника</a>
      {selectedLabel&&<a className="btn ghost" href={'#/garage/'+encodeURIComponent(vehicleId)}>К карточке техники</a>}
      <button className="btn ghost" type="button" onClick={()=>{historyHeading.current?.focus();historyHeading.current?.scrollIntoView({block:'center'});}}>К истории</button>
    </nav>
    <button className="btn ghost" disabled={busy||subBusy||garageBusy||garageMoreBusy||historyBusy||historyRefresh.pending} onClick={refreshSubscriptionAndHistory}>Обновить подписку и мои диагностики</button><p className="note">Полученные сводки мастеров обновляются отдельно в своём разделе.</p>
    {(vehicleStatus==='error'||vehicleRetry)&&<div role={vehicleRetry?'status':'alert'} className="banner warn stack">
      {vehicleRetry?'Перечитываем список машин…':'Не удалось загрузить машины.'}
      <button ref={garageRetryButton} type="button" className="btn ghost small" aria-disabled={vehicleRetry}
        onClick={e=>retryFocus.run('vehicles',e.currentTarget,()=>void refreshGarage('vehicle'))}>Повторить загрузку машин</button></div>}
    {(trailerStatus==='error'||trailerRetry)&&<div role={trailerRetry?'status':'alert'} className="banner warn stack">
      {trailerRetry?'Перечитываем список прицепов…':'Не удалось загрузить прицепы.'}
      <button type="button" className="btn ghost small" aria-disabled={trailerRetry}
        onClick={e=>retryFocus.run('trailers',e.currentTarget,()=>void refreshGarage('trailer'))}>Повторить загрузку прицепов</button></div>}
    <div className="card"><h2 ref={subscriptionHeading} tabIndex={-1}>Подписка</h2>{subscriptionRetry||subError?
      <div role={subscriptionRetry?'status':'alert'} className="stack">{subscriptionRetry?'Перечитываем подписку…':subError}
        <button type="button" className="btn ghost small" aria-disabled={subscriptionRetry}
          onClick={e=>retryFocus.run('subscription',e.currentTarget,()=>void refreshSub())}>Повторить загрузку подписки</button>
      </div>:subBusy?<p role="status">Загружаем подписку…</p>:subLoaded&& (sub?<><p>{sub.active?'Действует':'Неактивна'} · до {time(sub.expiresAt)}</p>
      {!sub.active&&<p>Для нового ключа сначала восстановите подписку.</p>}{sub.active&&<button type="button" className="btn ghost mini-key-action" disabled={busy} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={()=>{if(!sub.hasKey||confirm('Новый ключ отключит предыдущий. Продолжить?'))void run(async()=>{
        try{const result=await api<{token:string}>('POST','/api/me/mini-subscription/key',{});setToken(result.token);setSub({...sub,hasKey:true});}catch(error){if(error instanceof ApiError&&error.status===403){await refreshSub();setMsg('Сервер отклонил выдачу ключа. Проверьте состояние подписки и права доступа.');return;}throw error;}
      });}}> {sub.hasKey?'Перевыпустить ключ':'Получить ключ'}</button>}</>:<p>Подписка ещё не оформлена. Обратитесь в TrakSOS.</p>)}
      {miniKeyIsVisible(sub,subLoaded,subBusy,!!subError)&&token&&<p>Ключ показывается один раз. Введите его в Mini Diagnostic: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}</div>
    <section aria-labelledby="mini-private-history"><h2 id="mini-private-history" ref={historyHeading} tabIndex={-1}>История диагностик</h2><p>Даты в часовом поясе устройства. Опросы с телефона и разборы записей отмечены отдельно. Отсутствие ответа блока не означает отсутствие ошибок.</p>
    {garageBusy&&<p role="status">Проверяем технику из гаража…</p>}
    {scope==='unavailable'&&<p role="alert">Эта техника недоступна. Выберите другую технику или явно откройте всю историю.</p>}
    <label className="stack" style={{minWidth:0}}>Техника из гаража <select ref={garageFilter} className="field" style={{minWidth:0,maxWidth:"100%",width:"100%",boxSizing:"border-box",minHeight:44}} value={vehicleId} disabled={busy||historyBusy||vehicleStatus==='loading'} onChange={e=>changeFilter(e.target.value)}><option value="">Все диагностики</option>{vehicleId&&scope!=='confirmed'&&<option value={vehicleId} disabled>Выбранная техника не подтверждена</option>}{vehicles.map(v=><option key={v.id} value={v.id}>{garageLabel(v)}</option>)}{trailers.map(t=><option key={'trailer-'+t.id} value={'trailer-'+t.id}>{trailerLabel(t)}</option>)}</select></label>
    {garageMoreError&&<p role="alert">{garageMoreError}</p>}
    {garageNext!==null&&<button type="button" className="btn ghost" aria-disabled={garageMoreBusy}
      onClick={e=>retryFocus.run('garage-more',e.currentTarget,()=>void moreGarage())}>{garageMoreBusy?'Загружаем технику…':garageMoreError?'Повторить загрузку техники':'Показать ещё технику'}</button>}
    {selectedLabel&&<p className="note mini-garage-selection" style={{margin:0,overflowWrap:'anywhere'}}>Выбрано: {selectedLabel}</p>}
    {allowed&&historyStatus==='loading'&&!historyRetry&&<p role="status">Загружаем историю диагностик…</p>}
    {allowed&&(historyError||historyRetry)&&<div role={historyRetry?'status':'alert'} className="stack">
      {historyRetry?'Перечитываем историю диагностик…':historyError}
      {!failedCursor&&<button type="button" className="btn ghost small" aria-disabled={historyRetry}
        onClick={e=>retryFocus.run('history',e.currentTarget,retryHistory)}>Повторить загрузку истории</button>}</div>}
    {uncertainDelete&&<div role="alert"><p>Удаление не подтверждено. Проверьте перечитанный список; отсутствие записи на первой странице не доказывает удаление.</p><button disabled={historyBusy||!historyLoaded||!!historyError} onClick={()=>setUncertainDelete(null)}>Снять блокировку после сверки</button></div>}
    {allowed&&historyError&&rows.length>0&&<p className="note">Последний полученный список. Актуальность не подтверждена.</p>}
    {allowed&&rows.map(r=><details key={r.id} className="card" style={{overflowWrap:"anywhere"}}><summary>{time(r.observed_at)} · {r.payload.blockLabel||'Неизвестный блок'} · {[r.payload.maker,r.payload.model].filter(Boolean).join(' ')||'Техника не выбрана'}</summary>
      {r.payload.kind==='LIVE_READ'?<p>Опрос с телефона · {miniVehicleLabel(r.payload.vehicle)} · Autocom</p>:<>
      <p>Артикул: {r.payload.part||'неизвестен'} · {miniVehicleLabel(r.payload.vehicle)}</p>
      <p>Подключение: {miniRouteLabel(r.payload.route)}. Формат: <span title={r.payload.format}>{miniFormatLabel(r.payload.format)}</span>. Источник: {miniAdapterLabel(r.payload.origin)}.</p></>}
      {r.garage_vehicle_id&&<p>Привязано к гаражу при загрузке.{vehicles.some(v=>v.id===r.garage_vehicle_id)&&<> <a href={'#/garage/'+encodeURIComponent(r.garage_vehicle_id)}>Карточка машины</a></>}</p>}
      {r.garage_trailer_id&&<p>Привязано к отдельной карточке прицепа. {trailers.some(t=>t.id===r.garage_trailer_id&&!t.archived_at)?<a href={'#/garage/trailer-'+encodeURIComponent(r.garage_trailer_id)}>Карточка прицепа</a>:trailers.some(t=>t.id===r.garage_trailer_id&&t.archived_at)?'Прицеп в архиве.':'Карточка не подтверждена.'}</p>}
      {r.diagnostic_order_id&&<p>Связано с заявкой при загрузке. <a href={'#/order/'+encodeURIComponent(r.diagnostic_order_id)}>Открыть заявку</a> (если доступна)</p>}
      <p>{r.payload.kind==='LIVE_READ'?(r.payload.outcome==='DECODED'?'Списки получены':r.payload.outcome==='PARTIAL'?'Неполный опрос':'Нет подтверждённого списка'):'Результат офлайн-разбора: '+miniOutcomeLabel(r.payload.outcome)} · APK {r.payload.apkVersion} · получено сервером {time(r.received_at)}</p>
      {r.payload.location&&<p>Место: {r.payload.location.lat.toFixed(5)}, {r.payload.location.lon.toFixed(5)} · точность около {Math.round(r.payload.location.accuracyM)} м · {time(r.payload.location.capturedAt)} <button onClick={()=>{if(confirm('Открыть карту? Координаты будут переданы сервису карт.'))window.open('https://yandex.ru/maps/?pt='+r.payload.location!.lon+','+r.payload.location!.lat+'&z=14&l=map','_blank','noopener,noreferrer');}}>Открыть карту</button></p>}
      {r.payload.details.map((d,i)=><p key={i} style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{d}</p>)}
      {r.diagnostic_order_id&&<ShareMiniReport key={r.id} id={r.id} payload={r.payload} shared={r.shared} hasFaults={!!r.payload.diagnosticEvidence} suspended={historyBusy||!!historyError||busy} onChanged={()=>load(undefined,vehicleId)}/> }
      <button type="button" className="mini-history-action mini-history-danger" disabled={busy||historyBusy||!!historyError||!!uncertainDelete} onClick={()=>void removeReport(r.id)}>Удалить отчёт</button>
    </details>)}
    {allowed&&historyStatus==='empty'&&<p>Пока нет синхронизированных записей.</p>}
    {allowed&&(next||failedCursor||lastPage)&&<MiniReportPagination key={vehicleId} busy={busy||historyBusy} done={lastPage}
      label="Ещё мои диагностики" retryLabel="Повторить загрузку моих диагностик" doneLabel="Все мои диагностики загружены."
      retry={!!failedCursor} onLoad={()=>void load(failedCursor??next??undefined).catch(()=>{})}/>}
    </section>
    {allowed&&<ReceivedMiniReports key={vehicleId} vehicleId={vehicleId}/>}
    {msg&&<p role="status">{msg}</p>}
  </main>;
}
export function MiniSubscriptionAdmin({id}:{id:string}){
  const [sub,setSub]=useState<Sub>(null),[days,setDays]=useState('365'),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const endpoint='/api/admin/mini-subscriptions/'+encodeURIComponent(id);
  async function run(fn:()=>Promise<void>){setBusy(true);setMsg('');try{await fn();}catch{setMsg('Операция не выполнена');}finally{setBusy(false);}}
  return <div className="card"><h2>Подписка Mini Diagnostic</h2>
    <button disabled={busy} onClick={()=>void run(async()=>setSub(await api<Sub>('GET',endpoint)))}>Проверить подписку</button>
    {sub&&<p>{sub.active?'Действует':'Неактивна'} · до {time(sub.expiresAt)}</p>}
    <label>Срок от сегодня, дней <input type="number" min={1} max={730} value={days} onChange={e=>setDays(e.target.value)}/></label>
    <button disabled={busy||!Number.isInteger(Number(days))||Number(days)<1||Number(days)>730} onClick={()=>{if(confirm('Установить срок подписки от сегодняшней даты?'))void run(async()=>{
      setSub(await api<Sub>('POST',endpoint,{expiresAt:Date.now()+Number(days)*86400000}));setMsg('Срок установлен');
    });}}>Выдать / изменить срок</button>
    {sub&&<button disabled={busy} onClick={()=>{if(confirm('Отозвать подписку и ключ? История останется.'))void run(async()=>{
      await api('POST',endpoint+'/revoke',{});setSub(await api<Sub>('GET',endpoint));
    });}}>Отозвать</button>}
    <p>Ручная выдача после подтверждения покупки. Оплата пока не интегрирована.</p>{msg&&<p>{msg}</p>}
  </div>;
}
