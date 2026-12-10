import {useState,useEffect,useRef} from 'react';
import {api,ApiError} from '../api.ts';
import {ShareMiniReport,ReceivedMiniReports} from './miniReportSharing.tsx';
import {miniFilterState,mergeMiniPage,miniHistoryStatus} from './miniJournalRecovery20261209.ts';
type Sub={accountId:string,expiresAt:number,active:boolean,hasKey:boolean}|null;
type Point={lat:number,lon:number,capturedAt:number,accuracyM:number};
type GarageVehicle={id:string,brand:string,model:string|null,plate:string|null};
type Trailer=GarageVehicle&{archived_at:string|null};
type Report={id:string,observed_at:string,received_at:string,garage_vehicle_id:string|null,garage_trailer_id:string|null,diagnostic_order_id:string|null,shared:boolean,payload:{vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,route:string,origin:string,outcome:string,details:string[],diagnosticEvidence?:unknown,apkVersion:number,location:Point|null}};
type Cursor={beforeAt:string,beforeId:string};
const time=(x:string|number)=>new Date(x).toLocaleString('ru-RU');
export function MiniCabinet({initialVehicleId=''}:{initialVehicleId?:string}){
  const [sub,setSub]=useState<Sub>(null),[subLoaded,setSubLoaded]=useState(false),[subBusy,setSubBusy]=useState(true),[subError,setSubError]=useState('');
  const [token,setToken]=useState(''),[rows,setRows]=useState<Report[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const [vehicles,setVehicles]=useState<GarageVehicle[]>([]),[vehicleId,setVehicleId]=useState(initialVehicleId);
  const [trailers,setTrailers]=useState<Trailer[]>([]);
  const [garageNext,setGarageNext]=useState<number|null>(null),[garageMoreBusy,setGarageMoreBusy]=useState(false),[garageMoreError,setGarageMoreError]=useState('');
  const garageMoreLock=useRef(false);
  const [garageBusy,setGarageBusy]=useState(true),[garageError,setGarageError]=useState(''),[garageConfirmed,setGarageConfirmed]=useState(false);
  const [historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState(''),[historyLoaded,setHistoryLoaded]=useState(false),[failedCursor,setFailedCursor]=useState<Cursor|null>(null);
  const historyHeading=useRef<HTMLHeadingElement>(null);
  const [uncertainDelete,setUncertainDelete]=useState<string|null>(null);
  const filterRef=useRef(vehicleId),historySeq=useRef(0),garageSeq=useRef(0),subSeq=useRef(0),alive=useRef(true),mutation=useRef(false);
  filterRef.current=vehicleId;
  const scope=miniFilterState(vehicleId,vehicles,trailers,garageConfirmed);
  const allowed=scope==='all'||scope==='confirmed';
  async function run(fn:()=>Promise<void>){if(mutation.current)return;mutation.current=true;setBusy(true);setMsg('');try{await fn();}catch(error){if(error instanceof ApiError&&[400,401,403,422].includes(error.status)){setMsg('Операция отклонена. Проверьте подписку и доступ; запрос не повторён.');}else setMsg('Не удалось подтвердить результат операции.');}finally{mutation.current=false;if(alive.current)setBusy(false);}}
  async function refreshSub(){const n=++subSeq.current;setSubBusy(true);setSubError('');setSubLoaded(false);try{
    const value=await api<Sub>('GET','/api/me/mini-subscription');
    if(alive.current&&n===subSeq.current){setSub(value);setSubLoaded(true);}
  }catch{if(alive.current&&n===subSeq.current)setSubError('Не удалось загрузить подписку');}
  finally{if(alive.current&&n===subSeq.current)setSubBusy(false);}}
  async function refreshGarage(){const n=++garageSeq.current;setGarageBusy(true);setGarageError('');setGarageConfirmed(false);setGarageNext(null);setGarageMoreError('');try{
    const [g,tr]=await Promise.all([api<{items:GarageVehicle[],nextOffset?:number|null}>('GET','/api/me/mini-garage'),api<{items:Trailer[]}>('GET','/api/me/mini-trailers')]);
    let items=g.items;const selected=filterRef.current;
    if(selected&&!selected.startsWith('trailer-')&&!items.some(v=>v.id===selected)){
      try{const exact=await api<{items:GarageVehicle[]}>('GET','/api/me/mini-garage?vehicleId='+encodeURIComponent(selected));if(exact.items.some(v=>v.id===selected))items=[...items,...exact.items.filter(v=>v.id===selected)];}
      catch(error){if(!(error instanceof ApiError&&error.status===404))throw error;}
    }
    if(alive.current&&n===garageSeq.current){setVehicles(items);setTrailers(tr.items);setGarageNext(g.nextOffset??null);setGarageConfirmed(true);}
  }catch{if(alive.current&&n===garageSeq.current){setVehicles([]);setTrailers([]);setGarageError('Не удалось проверить технику из гаража');}}
  finally{if(alive.current&&n===garageSeq.current)setGarageBusy(false);}}
  async function moreGarage(){if(garageNext===null||garageBusy||garageMoreLock.current)return;const seq=garageSeq.current,offset=garageNext;garageMoreLock.current=true;setGarageMoreBusy(true);setGarageMoreError('');try{const page=await api<{items:GarageVehicle[],nextOffset:number|null}>('GET','/api/me/mini-garage?offset='+offset);if(alive.current&&seq===garageSeq.current){setVehicles(old=>[...new Map([...old,...page.items].map(v=>[v.id,v])).values()]);setGarageNext(page.nextOffset);}}catch{if(alive.current&&seq===garageSeq.current)setGarageMoreError('Не удалось загрузить следующую страницу гаража.');}finally{garageMoreLock.current=false;if(alive.current)setGarageMoreBusy(false);}}
  async function load(cursor?:Cursor,filter=filterRef.current){
    if(filter!==filterRef.current)return;
    const n=++historySeq.current;setHistoryBusy(true);setHistoryError('');setFailedCursor(null);
    if(!cursor){setNext(null);setHistoryLoaded(false);}
    try{
      const params=new URLSearchParams();if(cursor){params.set('beforeAt',cursor.beforeAt);params.set('beforeId',cursor.beforeId);}if(filter)params.set(filter.startsWith('trailer-')?'trailerId':'vehicleId',filter.startsWith('trailer-')?filter.slice(8):filter);
      const r=await api<{items:Report[],next:Cursor|null}>('GET','/api/me/mini-reports?'+params);
      if(alive.current&&n===historySeq.current&&filter===filterRef.current){setRows(old=>mergeMiniPage(old,r.items,!!cursor));setNext(r.next);setHistoryLoaded(true);}
    }catch(error){if(alive.current&&n===historySeq.current&&filter===filterRef.current){setHistoryError('Не удалось загрузить историю диагностик');setFailedCursor(cursor??null);}throw error;}
    finally{if(alive.current&&n===historySeq.current)setHistoryBusy(false);}
  }
  const retryHistory=()=>{void load(failedCursor??undefined).catch(()=>{});};
  function changeFilter(v:string){if(v===vehicleId)return;historySeq.current++;filterRef.current=v;setVehicleId(v);setRows([]);setNext(null);setHistoryLoaded(false);setHistoryBusy(false);setHistoryError('');setFailedCursor(null);}
  useEffect(()=>{alive.current=true;void refreshSub();void refreshGarage();return()=>{alive.current=false;subSeq.current++;garageSeq.current++;historySeq.current++;};},[]);
  useEffect(()=>{if(allowed)void load(undefined,vehicleId).catch(()=>{});else{historySeq.current++;setRows([]);setNext(null);setHistoryLoaded(false);setHistoryBusy(false);setHistoryError('');}},[vehicleId,allowed]);
  const historyStatus=miniHistoryStatus(historyBusy,historyError,historyLoaded,rows.length);
  async function removeReport(id:string){
    if(uncertainDelete||!confirm('Удалить этот отчёт из личного кабинета? Переданная сводка также будет отозвана.'))return;
    await run(async()=>{let deleted=false;try{await api('DELETE','/api/me/mini-reports/'+id);deleted=true;setRows(old=>old.filter(r=>r.id!==id));setMsg('Отчёт удалён.');requestAnimationFrame(()=>historyHeading.current?.focus());}
      catch(error){if(error instanceof ApiError&&[400,401,403,422].includes(error.status)){setMsg('Удаление отклонено. Проверьте доступ к отчёту; повтор не отправлен.');return;}setUncertainDelete(id);setMsg('Результат удаления не подтверждён. Перечитываем историю; повтор не отправляется автоматически.');}
      try{await load();}catch{setMsg(deleted?'Удаление подтверждено сервером, но историю не удалось обновить. Повторите только чтение.':'Не удалось сверить историю. Повторите только чтение.');}
    });
  }
  return <main><h1>Mini Diagnostic — мои диагностики</h1>
    <button disabled={busy||subBusy||garageBusy||historyBusy} onClick={()=>{void refreshSub();void refreshGarage();if(allowed)void load().catch(()=>{});}}>Обновить подписку и историю</button>
    <div className="card"><h2>Подписка</h2>{subBusy?<p role="status">Загружаем подписку…</p>:subError?<div role="alert">{subError} <button onClick={()=>void refreshSub()}>Повторить загрузку подписки</button></div>:subLoaded&& (sub?<><p>{sub.active?'Действует':'Неактивна'} · до {time(sub.expiresAt)}</p>
      {sub.active&&<button disabled={busy} onClick={()=>{if(!sub.hasKey||confirm('Новый ключ отключит предыдущий. Продолжить?'))void run(async()=>{
        const result=await api<{token:string}>('POST','/api/me/mini-subscription/key',{});setToken(result.token);setSub({...sub,hasKey:true});
      });}}> {sub.hasKey?'Перевыпустить ключ':'Получить ключ'}</button>}</>:<p>Подписка ещё не оформлена. Обратитесь в TrakSOS.</p>)}
      {token&&<p>Ключ показывается один раз. Введите его в Mini Diagnostic: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}</div>
    <h2 ref={historyHeading} tabIndex={-1}>История диагностик</h2><p>Даты в часовом поясе устройства. Пока доступны записи офлайн-разбора, не подтверждённые реальные сканирования.</p>
    {garageBusy&&<p role="status">Проверяем технику из гаража…</p>}
    {garageError&&<div role="alert">{garageError} <button onClick={()=>void refreshGarage()}>Повторить загрузку гаража</button></div>}
    {scope==='unavailable'&&<p role="alert">Эта техника недоступна. Выберите другую технику или явно откройте всю историю.</p>}
    <label>Техника из гаража <select value={vehicleId} disabled={busy||historyBusy} onChange={e=>changeFilter(e.target.value)}><option value="">Все диагностики</option>{vehicleId&&scope!=='confirmed'&&<option value={vehicleId} disabled>Выбранная техника не подтверждена</option>}{vehicles.map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}{trailers.map(t=><option key={'trailer-'+t.id} value={'trailer-'+t.id}>{'Прицеп · '+[t.brand,t.model,t.plate].filter(Boolean).join(' · ')+(t.archived_at?' (архив)':'')}</option>)}</select></label>
    {garageMoreError&&<p role="alert">{garageMoreError}</p>}
    {garageNext!==null&&<button type="button" disabled={garageBusy||garageMoreBusy} onClick={()=>void moreGarage()}>{garageMoreBusy?'Загружаем…':garageMoreError?'Повторить загрузку техники':'Показать ещё технику'}</button>}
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
      {r.diagnostic_order_id&&<ShareMiniReport key={r.id} id={r.id} details={r.payload.details} shared={r.shared} hasFaults={!!r.payload.diagnosticEvidence} suspended={historyBusy||!!historyError||busy} onChanged={()=>load(undefined,vehicleId)}/> }
      <button disabled={busy||historyBusy||!!historyError||!!uncertainDelete} onClick={()=>void removeReport(r.id)}>Удалить отчёт</button>
    </details>)}
    {allowed&&historyStatus==='empty'&&<p>Пока нет синхронизированных записей.</p>}
    {allowed&&next&&!historyError&&<button disabled={busy||historyBusy} onClick={()=>void load(next).catch(()=>{})}>Показать ещё</button>}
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
