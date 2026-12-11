import {useState,useEffect,useRef} from 'react';
import {api,ApiError} from '../api.ts';
import {ShareMiniReport,ReceivedMiniReports} from './miniReportSharing.tsx';
import {miniFilterState,mergeMiniPage,miniHistoryStatus} from './miniJournalRecovery20261209.ts';
type Sub={accountId:string,expiresAt:number,active:boolean,hasKey:boolean}|null;
type Point={lat:number,lon:number,capturedAt:number,accuracyM:number};
type GarageVehicle={id:string,brand:string,model:string|null,plate:string|null};
type Trailer=GarageVehicle&{archived_at:string|null};
type Report={id:string,observed_at:string,received_at:string,garage_vehicle_id:string|null,garage_trailer_id:string|null,diagnostic_order_id:string|null,shared:boolean,payload:{observedAt:number,kind:string,vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,route:string,origin:string,outcome:string,details:string[],diagnosticEvidence?:unknown,apkVersion:number,location:Point|null}};
type GarageStatus='loading'|'ready'|'error';
type Cursor={beforeAt:string,beforeId:string};
const time=(x:string|number)=>new Date(x).toLocaleString('ru-RU');
export function MiniCabinet({initialVehicleId=''}:{initialVehicleId?:string}){
  const [sub,setSub]=useState<Sub>(null),[subLoaded,setSubLoaded]=useState(false),[subBusy,setSubBusy]=useState(true),[subError,setSubError]=useState('');
  const [token,setToken]=useState(''),[rows,setRows]=useState<Report[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const [vehicles,setVehicles]=useState<GarageVehicle[]>([]),[vehicleId,setVehicleId]=useState(initialVehicleId);
  const [trailers,setTrailers]=useState<Trailer[]>([]);
  const [vehicleStatus,setVehicleStatus]=useState<GarageStatus>('loading'),[trailerStatus,setTrailerStatus]=useState<GarageStatus>('loading');
  const garageBusy=vehicleStatus==='loading'||trailerStatus==='loading';
  const [historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState(''),[historyLoaded,setHistoryLoaded]=useState(false),[failedCursor,setFailedCursor]=useState<Cursor|null>(null);
  const [uncertainDelete,setUncertainDelete]=useState<string|null>(null);
  const historyHeading=useRef<HTMLHeadingElement>(null);
  const filterRef=useRef(vehicleId),historySeq=useRef(0),vehicleSeq=useRef(0),trailerSeq=useRef(0),subSeq=useRef(0),alive=useRef(true),mutation=useRef(false);
  filterRef.current=vehicleId;
  const scope=miniFilterState(vehicleId,vehicles,trailers,(vehicleId.startsWith('trailer-')?trailerStatus:vehicleStatus)==='ready');
  const allowed=scope==='all'||scope==='confirmed';
  async function run(fn:()=>Promise<void>){if(mutation.current)return;mutation.current=true;setBusy(true);setMsg('');try{await fn();}catch{setMsg('Не удалось подтвердить результат операции.');}finally{mutation.current=false;if(alive.current)setBusy(false);}}
  async function refreshSub(){const n=++subSeq.current;setSubBusy(true);setSubError('');setSubLoaded(false);try{
    const value=await api<Sub>('GET','/api/me/mini-subscription');
    if(alive.current&&n===subSeq.current){setSub(value);setSubLoaded(true);}
  }catch{if(alive.current&&n===subSeq.current)setSubError('Не удалось загрузить подписку');}
  finally{if(alive.current&&n===subSeq.current)setSubBusy(false);}}
  async function refreshGarage(kind:'vehicle'|'trailer'){
    const isTrailer=kind==='trailer';
    const seq=isTrailer?trailerSeq:vehicleSeq;
    const setStatus=isTrailer?setTrailerStatus:setVehicleStatus;
    const n=++seq.current;
    setStatus('loading');
    try{
      const data=await api<{items:Trailer[]}>('GET',isTrailer?'/api/me/mini-trailers':'/api/me/mini-garage');
      if(!Array.isArray(data?.items))throw new Error('Invalid Mini garage response');
      if(alive.current&&n===seq.current){
        if(isTrailer)setTrailers(data.items);else setVehicles(data.items);
        setStatus('ready');
      }
    }catch{
      if(alive.current&&n===seq.current){
        if(isTrailer)setTrailers([]);else setVehicles([]);
        setStatus('error');
      }
    }
  }
  function refreshAllGarage(){void refreshGarage('vehicle');void refreshGarage('trailer');}
  async function load(cursor?:Cursor,filter=filterRef.current){
    if(filter!==filterRef.current)return;
    const n=++historySeq.current;setHistoryBusy(true);setHistoryError('');setFailedCursor(null);
    if(!cursor){setNext(null);setHistoryLoaded(false);}
    try{
      const params=new URLSearchParams();if(cursor){params.set('beforeAt',cursor.beforeAt);params.set('beforeId',cursor.beforeId);}if(filter)params.set(filter.startsWith('trailer-')?'trailerId':'vehicleId',filter.startsWith('trailer-')?filter.slice(8):filter);
      const r=await api<{items:Report[],next:Cursor|null}>('GET','/api/me/mini-reports?'+params);
      if(!r||!Array.isArray(r.items)||!r.items.every(x=>x&&typeof x.id==='string'&&x.payload&&Array.isArray(x.payload.details)&&x.payload.details.every(d=>typeof d==='string'))||!(r.next===null||(r.next&&typeof r.next.beforeAt==='string'&&typeof r.next.beforeId==='string')))throw new Error('Invalid private report page');
      if(alive.current&&n===historySeq.current&&filter===filterRef.current){setRows(old=>mergeMiniPage(old,r.items,!!cursor));setNext(r.next);setHistoryLoaded(true);}
    }catch(error){if(alive.current&&n===historySeq.current&&filter===filterRef.current){setHistoryError('Не удалось загрузить историю диагностик');setFailedCursor(cursor??null);}throw error;}
    finally{if(alive.current&&n===historySeq.current)setHistoryBusy(false);}
  }
  const retryHistory=()=>{void load(failedCursor??undefined).catch(()=>{});};
  function changeFilter(v:string){if(v===vehicleId)return;historySeq.current++;filterRef.current=v;setVehicleId(v);setRows([]);setNext(null);setHistoryLoaded(false);setHistoryBusy(false);setHistoryError('');setFailedCursor(null);}
  useEffect(()=>{alive.current=true;void refreshSub();refreshAllGarage();return()=>{alive.current=false;subSeq.current++;vehicleSeq.current++;trailerSeq.current++;historySeq.current++;};},[]);
  useEffect(()=>{if(allowed)void load(undefined,vehicleId).catch(()=>{});else{historySeq.current++;setRows([]);setNext(null);setHistoryLoaded(false);setHistoryBusy(false);setHistoryError('');}},[vehicleId,allowed]);
  const historyStatus=miniHistoryStatus(historyBusy,historyError,historyLoaded,rows.length);
  async function removeReport(id:string){
    if(uncertainDelete||!confirm('Удалить этот отчёт из личного кабинета? Переданная сводка также будет отозвана.'))return;
    await run(async()=>{let deleted=false;try{await api('DELETE','/api/me/mini-reports/'+id);deleted=true;}
      catch(error){if(error instanceof ApiError&&error.status===403){setMsg('Сервер отклонил удаление отчёта. Проверьте доступ к кабинету.');return;}setUncertainDelete(id);setMsg('Результат удаления не подтверждён. Перечитываем историю; повтор не отправляется автоматически.');}
      try{await load();if(deleted){setMsg('Отчёт удалён.');historyHeading.current?.focus();}}catch{setMsg(deleted?'Сервер подтвердил удаление, но не удалось обновить историю. Повторите только чтение.':'Не удалось сверить историю. Повторите только чтение.');}
    });
  }
  return <main><h1>Mini Diagnostic — мои диагностики</h1>
    <button className="btn ghost" disabled={busy||subBusy||garageBusy||historyBusy} onClick={()=>{void refreshSub();refreshAllGarage();if(allowed)void load().catch(()=>{});}}>Обновить подписку и историю</button>
    {vehicleStatus==='error'&&<div role="alert" className="banner warn stack">Не удалось загрузить машины. <button className="btn ghost small" onClick={()=>void refreshGarage('vehicle')}>Повторить загрузку машин</button></div>}
    {trailerStatus==='error'&&<div role="alert" className="banner warn stack">Не удалось загрузить прицепы. <button className="btn ghost small" onClick={()=>void refreshGarage('trailer')}>Повторить загрузку прицепов</button></div>}
    <div className="card"><h2>Подписка</h2>{subBusy?<p role="status">Загружаем подписку…</p>:subError?<div role="alert">{subError} <button onClick={()=>void refreshSub()}>Повторить загрузку подписки</button></div>:subLoaded&& (sub?<><p>{sub.active?'Действует':'Неактивна'} · до {time(sub.expiresAt)}</p>
      {sub.active&&<button disabled={busy} onClick={()=>{if(!sub.hasKey||confirm('Новый ключ отключит предыдущий. Продолжить?'))void run(async()=>{
        try{const result=await api<{token:string}>('POST','/api/me/mini-subscription/key',{});setToken(result.token);setSub({...sub,hasKey:true});}catch(error){if(error instanceof ApiError&&error.status===403){await refreshSub();setMsg('Сервер отклонил выдачу ключа. Проверьте состояние подписки и права доступа.');return;}throw error;}
      });}}> {sub.hasKey?'Перевыпустить ключ':'Получить ключ'}</button>}</>:<p>Подписка ещё не оформлена. Обратитесь в TrakSOS.</p>)}
      {token&&<p>Ключ показывается один раз. Введите его в Mini Diagnostic: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}</div>
    <h2 ref={historyHeading} tabIndex={-1}>История диагностик</h2><p>Даты в часовом поясе устройства. Пока доступны записи офлайн-разбора, не подтверждённые реальные сканирования.</p>
    {garageBusy&&<p role="status">Проверяем технику из гаража…</p>}
    {scope==='unavailable'&&<p role="alert">Эта техника недоступна. Выберите другую технику или явно откройте всю историю.</p>}
    <label>Техника из гаража <select value={vehicleId} disabled={busy||historyBusy} onChange={e=>changeFilter(e.target.value)}><option value="">Все диагностики</option>{vehicleId&&scope!=='confirmed'&&<option value={vehicleId} disabled>Выбранная техника не подтверждена</option>}{vehicles.map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}{trailers.map(t=><option key={'trailer-'+t.id} value={'trailer-'+t.id}>{'Прицеп · '+[t.brand,t.model,t.plate].filter(Boolean).join(' · ')+(t.archived_at?' (архив)':'')}</option>)}</select></label>
    {allowed&&historyStatus==='loading'&&<p role="status">Загружаем историю диагностик…</p>}
    {allowed&&historyError&&<div role="alert">{historyError} <button disabled={historyBusy} onClick={retryHistory}>Повторить загрузку истории</button></div>}
    {uncertainDelete&&<div role="alert"><p>Удаление не подтверждено. Проверьте перечитанный список; отсутствие записи на первой странице не доказывает удаление.</p><button disabled={historyBusy||!historyLoaded||!!historyError} onClick={()=>setUncertainDelete(null)}>Снять блокировку после сверки</button></div>}
    {allowed&&historyError&&!failedCursor&&rows.length>0&&<p className="note">Последний полученный список. Актуальность не подтверждена.</p>}
    {allowed&&rows.map(r=><details key={r.id} className="card"><summary>{time(r.observed_at)} · {r.payload.blockLabel||'Неизвестный блок'} · {[r.payload.maker,r.payload.model].filter(Boolean).join(' ')||'Техника не выбрана'}</summary>
      <p>Артикул: {r.payload.part||'неизвестен'} · {r.payload.vehicle} · {r.payload.format} · {r.payload.route} · {r.payload.origin}</p>
      {r.garage_vehicle_id&&<p>Привязано к гаражу при загрузке.{vehicles.some(v=>v.id===r.garage_vehicle_id)&&<> <a href={'#/garage/'+encodeURIComponent(r.garage_vehicle_id)}>Карточка машины</a></>}</p>}
      {r.garage_trailer_id&&<p>Привязано к отдельной карточке прицепа. {trailers.some(t=>t.id===r.garage_trailer_id&&!t.archived_at)?<a href={'#/garage/trailer-'+encodeURIComponent(r.garage_trailer_id)}>Карточка прицепа</a>:trailers.some(t=>t.id===r.garage_trailer_id&&t.archived_at)?'Прицеп в архиве.':'Карточка не подтверждена.'}</p>}
      {r.diagnostic_order_id&&<p>Связано с заявкой при загрузке. <a href={'#/order/'+encodeURIComponent(r.diagnostic_order_id)}>Открыть заявку</a> (если доступна)</p>}
      <p>{r.payload.outcome} · APK {r.payload.apkVersion} · получено сервером {time(r.received_at)}</p>
      {r.payload.location&&<p>Место: {r.payload.location.lat.toFixed(5)}, {r.payload.location.lon.toFixed(5)} · точность около {Math.round(r.payload.location.accuracyM)} м · {time(r.payload.location.capturedAt)} <button onClick={()=>{if(confirm('Открыть карту? Координаты будут переданы сервису карт.'))window.open('https://yandex.ru/maps/?pt='+r.payload.location!.lon+','+r.payload.location!.lat+'&z=14&l=map','_blank','noopener,noreferrer');}}>Открыть карту</button></p>}
      {r.payload.details.map((d,i)=><p key={i} style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{d}</p>)}
      {r.diagnostic_order_id&&<ShareMiniReport key={r.id} id={r.id} payload={r.payload} shared={r.shared} hasFaults={!!r.payload.diagnosticEvidence} suspended={historyBusy||!!historyError||busy} onChanged={()=>load(undefined,vehicleId)}/> }
      <button disabled={busy||historyBusy||!!historyError||!!uncertainDelete} onClick={()=>void removeReport(r.id)}>Удалить отчёт</button>
    </details>)}
    {allowed&&historyStatus==='empty'&&<p>Пока нет синхронизированных записей.</p>}
    {allowed&&next&&!historyError&&<button disabled={busy||historyBusy} onClick={()=>void load(next).catch(()=>{})}>Показать ещё</button>}
    {allowed&&<ReceivedMiniReports key={vehicleId} vehicleId={vehicleId}/>}
    {msg&&<p role="status">{msg}</p>}
  </main>;
}
export function MiniSubscriptionAdmin({id}:{id:string}){
  type AdminSub=NonNullable<Sub>&{revokedAt:number|null};
  const [sub,setSub]=useState<AdminSub|null>(null),[days,setDays]=useState('365'),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const [read,setRead]=useState<'unchecked'|'ok'|'failed'>('unchecked');
  const [pending,setPending]=useState<{kind:'grant';expiry:number}|{kind:'revoke'}|null>(null);
  const endpoint='/api/admin/mini-subscriptions/'+encodeURIComponent(id);
  const msk=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
  function valid(r:unknown):r is AdminSub|null{
    if(r===null)return true;
    if(!r||typeof r!=='object')return false;
    const x=r as AdminSub;
    return typeof x.accountId==='string'&&Number.isFinite(x.expiresAt)&&typeof x.active==='boolean'&&typeof x.hasKey==='boolean'&&(x.revokedAt===null||Number.isFinite(x.revokedAt));
  }
  async function check(op=pending){
    try{
      const r:unknown=await api('GET',endpoint);
      if(!valid(r))throw Error('response');
      setSub(r);setRead('ok');
      if(op){
        const matched=op.kind==='grant'?r?.expiresAt===op.expiry&&r.revokedAt===null:!!r?.revokedAt;
        if(matched){setPending(null);setMsg(op.kind==='grant'?'Запрошенный срок подтверждён чтением.':'Отзыв подтверждён чтением.');}
        else setMsg('Запрошенное изменение не подтверждено. Сверьте текущее состояние и срок перед отдельной новой операцией.');
      }
    }catch{setRead('failed');setMsg(op?'Результат изменения неизвестен. Повторите только проверку.':'Не удалось проверить подписку.');}
  }
  async function run(fn:()=>Promise<void>){setBusy(true);try{await fn();}finally{setBusy(false);}}
  const validDays=/^[1-9][0-9]{0,2}$/.test(days)&&Number(days)<=730;
  return <div className="card stack"><h2>Подписка Mini Diagnostic</h2>
    <button disabled={busy} onClick={()=>void run(async()=>{setMsg('');await check();})}>Проверить подписку</button>
    <p role="status">{read==='unchecked'?'Подписка ещё не проверена':read==='failed'?'Не удалось проверить подписку':!sub?'Нет подписки':sub.revokedAt?'Отозвана '+msk(sub.revokedAt):(sub.active?'Действует':'Неактивна')+' · до '+msk(sub.expiresAt)}</p>
    {read==='failed'&&sub&&<p>Последнее известное состояние: {sub.revokedAt?'отозвана '+msk(sub.revokedAt):(sub.active?'действовала':'неактивна')+' · до '+msk(sub.expiresAt)}. Данные не актуализированы.</p>}
    <label>Срок от сегодня, дней <input type="number" min={1} max={730} value={days} disabled={busy||!!pending} onChange={e=>setDays(e.target.value)}/></label>
    {pending&&<p>{pending.kind==='grant'?'Запрошенный срок: '+msk(pending.expiry):'Запрошен отзыв'}. Повторная запись заблокирована до сверки.</p>}
    {pending&&read==='ok'&&!busy&&<button onClick={()=>{if(confirm('Текущее состояние проверено. Разрешить отдельную новую операцию?')){setPending(null);setMsg('');}}}>Завершить сверку без повторной записи</button>}
    <button disabled={busy||!!pending||!validDays||read!=='ok'} onClick={()=>{const expiry=Date.now()+Number(days)*86400000;if(confirm('Установить срок до '+msk(expiry)+'?'))void run(async()=>{
      const op={kind:'grant' as const,expiry};setPending(op);setRead('unchecked');setMsg('');
      try{const r:unknown=await api('POST',endpoint,{expiresAt:expiry});
        if(!valid(r)||!r||r.expiresAt!==expiry||r.revokedAt!==null)throw Error('receipt');
        setSub(r);setRead('ok');setPending(null);setMsg('Срок установлен.');
      }catch{await check(op);}
    });}}>Выдать / изменить срок</button>
    {sub&&sub.revokedAt===null&&read==='ok'&&<button disabled={busy||!!pending} onClick={()=>{if(confirm('Отозвать подписку и ключ? История останется.'))void run(async()=>{
      const op={kind:'revoke' as const};setPending(op);setRead('unchecked');setMsg('');
      try{const r=await api('POST',endpoint+'/revoke',{});if(r?.ok!==true)throw Error('receipt');setMsg('Отзыв выполнен; сверяем состояние.');}catch{setMsg('Ответ отзыва не получен; сверяем состояние.');}
      await check(op);
    });}}>Отозвать</button>}
    <p>Ручная выдача после подтверждения покупки. Оплата пока не интегрирована.</p>{msg&&<p role="status">{msg}</p>}
  </div>;
}
