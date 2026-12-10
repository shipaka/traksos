import {useState,useEffect,useRef} from 'react';
import {api,getSessionEpoch} from '../api.ts';
import {isAdminMiniSub,miniAdminMsk,subOperationConfirmed,type AdminMiniSub,type SubPending} from './miniAdminRecovery20261210.ts';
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
  const [garageBusy,setGarageBusy]=useState(true),[garageError,setGarageError]=useState(''),[garageConfirmed,setGarageConfirmed]=useState(false);
  const [historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState(''),[historyLoaded,setHistoryLoaded]=useState(false),[failedCursor,setFailedCursor]=useState<Cursor|null>(null);
  const [uncertainDelete,setUncertainDelete]=useState<string|null>(null);
  const filterRef=useRef(vehicleId),historySeq=useRef(0),garageSeq=useRef(0),subSeq=useRef(0),alive=useRef(true),mutation=useRef(false);
  filterRef.current=vehicleId;
  const scope=miniFilterState(vehicleId,vehicles,trailers,garageConfirmed);
  const allowed=scope==='all'||scope==='confirmed';
  async function run(fn:()=>Promise<void>){if(mutation.current)return;mutation.current=true;setBusy(true);setMsg('');try{await fn();}catch{setMsg('Не удалось подтвердить результат операции.');}finally{mutation.current=false;if(alive.current)setBusy(false);}}
  async function refreshSub(){const n=++subSeq.current;setSubBusy(true);setSubError('');setSubLoaded(false);try{
    const value=await api<Sub>('GET','/api/me/mini-subscription');
    if(alive.current&&n===subSeq.current){setSub(value);setSubLoaded(true);}
  }catch{if(alive.current&&n===subSeq.current)setSubError('Не удалось загрузить подписку');}
  finally{if(alive.current&&n===subSeq.current)setSubBusy(false);}}
  async function refreshGarage(){const n=++garageSeq.current;setGarageBusy(true);setGarageError('');setGarageConfirmed(false);try{
    const [g,tr]=await Promise.all([api<{items:GarageVehicle[]}>('GET','/api/me/mini-garage'),api<{items:Trailer[]}>('GET','/api/me/mini-trailers')]);
    if(alive.current&&n===garageSeq.current){setVehicles(g.items);setTrailers(tr.items);setGarageConfirmed(true);}
  }catch{if(alive.current&&n===garageSeq.current){setVehicles([]);setTrailers([]);setGarageError('Не удалось проверить технику из гаража');}}
  finally{if(alive.current&&n===garageSeq.current)setGarageBusy(false);}}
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
    await run(async()=>{try{await api('DELETE','/api/me/mini-reports/'+id);}
      catch{setUncertainDelete(id);setMsg('Результат удаления не подтверждён. Перечитываем историю; повтор не отправляется автоматически.');}
      try{await load();}catch{setMsg('Не удалось сверить историю. Повторите только чтение.');}
    });
  }
  return <main><h1>Mini Diagnostic — мои диагностики</h1>
    <button disabled={busy||subBusy||garageBusy||historyBusy} onClick={()=>{void refreshSub();void refreshGarage();if(allowed)void load().catch(()=>{});}}>Обновить подписку и историю</button>
    <div className="card"><h2>Подписка</h2>{subBusy?<p role="status">Загружаем подписку…</p>:subError?<div role="alert">{subError} <button onClick={()=>void refreshSub()}>Повторить загрузку подписки</button></div>:subLoaded&& (sub?<><p>{sub.active?'Действует':'Неактивна'} · до {time(sub.expiresAt)}</p>
      {sub.active&&<button disabled={busy} onClick={()=>{if(!sub.hasKey||confirm('Новый ключ отключит предыдущий. Продолжить?'))void run(async()=>{
        const result=await api<{token:string}>('POST','/api/me/mini-subscription/key',{});setToken(result.token);setSub({...sub,hasKey:true});
      });}}> {sub.hasKey?'Перевыпустить ключ':'Получить ключ'}</button>}</>:<p>Подписка ещё не оформлена. Обратитесь в TrakSOS.</p>)}
      {token&&<p>Ключ показывается один раз. Введите его в Mini Diagnostic: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}</div>
    <h2>История диагностик</h2><p>Даты в часовом поясе устройства. Пока доступны записи офлайн-разбора, не подтверждённые реальные сканирования.</p>
    {garageBusy&&<p role="status">Проверяем технику из гаража…</p>}
    {garageError&&<div role="alert">{garageError} <button onClick={()=>void refreshGarage()}>Повторить загрузку гаража</button></div>}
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
      {r.diagnostic_order_id&&<ShareMiniReport key={r.id} id={r.id} details={r.payload.details} shared={r.shared} hasFaults={!!r.payload.diagnosticEvidence} suspended={historyBusy||!!historyError||busy} onChanged={()=>load(undefined,vehicleId)}/> }
      <button disabled={busy||historyBusy||!!historyError||!!uncertainDelete} onClick={()=>void removeReport(r.id)}>Удалить отчёт</button>
    </details>)}
    {allowed&&historyStatus==='empty'&&<p>Пока нет синхронизированных записей.</p>}
    {allowed&&next&&!historyError&&<button disabled={busy||historyBusy} onClick={()=>void load(next).catch(()=>{})}>Показать ещё</button>}
    {allowed&&<ReceivedMiniReports key={vehicleId} vehicleId={vehicleId}/>}
    {msg&&<p>{msg}</p>}
  </main>;
}
// In-memory only: retain day drafts and unresolved writes for this admin session/target.
let adminSubEpoch:ReturnType<typeof getSessionEpoch>|null=null;
const adminSubDrafts=new Map<string,{days:string;pending:SubPending|null}>();
export function MiniSubscriptionAdmin({id}:{id:string}){
  const epoch=getSessionEpoch();
  if(adminSubEpoch!==epoch){adminSubDrafts.clear();adminSubEpoch=epoch;}
  return <MiniSubscriptionEditor key={epoch+':'+id} id={id} epoch={epoch}/>;
}
function MiniSubscriptionEditor({id,epoch}:{id:string;epoch:ReturnType<typeof getSessionEpoch>}){
  const saved=adminSubDrafts.get(id);
  const [sub,setSub]=useState<AdminMiniSub>(null),[days,setDays]=useState(saved?.days??'365'),[pending,setPending]=useState<SubPending|null>(saved?.pending??null);
  const [busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[readState,setReadState]=useState<'unread'|'confirmed'|'error'>('unread'),[mismatch,setMismatch]=useState(false);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const current=()=>alive.current&&getSessionEpoch()===epoch;
  const endpoint='/api/admin/mini-subscriptions/'+encodeURIComponent(id);
  function remember(d:string,p:SubPending|null){
    if(getSessionEpoch()===epoch&&adminSubEpoch===epoch)adminSubDrafts.set(id,{days:d,pending:p});
  }
  function changePending(p:SubPending|null){remember(days,p);if(current())setPending(p);}
  async function read(operation:SubPending|null=pending){
    if(!current())return;
    try{
      const value=await api<unknown>('GET',endpoint);
      if(!isAdminMiniSub(value))throw Error('response');
      if(!current())return;
      setSub(value);setReadState('confirmed');setMismatch(false);
      if(operation){
        if(subOperationConfirmed(value,operation)){changePending(null);setMsg(operation.kind==='grant'?'Установленный срок подтверждён сервером.':'Отзыв подтверждён сервером.');}
        else {setMismatch(true);setMsg('Состояние прочитано, но не совпадает с запрошенным изменением. Сверьте результат, прежде чем начать новую операцию.');}
      }
    }catch{if(current()){setReadState('error');setMismatch(false);setMsg(operation?'Результат изменения не подтверждён. Повторите только чтение.':'Не удалось проверить подписку.');}}
  }
  async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);try{await fn();}finally{lock.current=false;if(current())setBusy(false);}}
  const validDays=/^\d{1,3}$/.test(days)&&Number(days)>=1&&Number(days)<=730;
  async function grant(){
    if(lock.current||pending||!validDays||!confirm('Установить срок подписки от сегодняшней даты?'))return;
    const operation:SubPending={kind:'grant',expiresAt:Date.now()+Number(days)*86400000};
    await run(async()=>{changePending(operation);setReadState('unread');setMsg('Проверяем выдачу…');
      try{
        const value=await api<unknown>('POST',endpoint,{expiresAt:operation.expiresAt});
        if(current()&&isAdminMiniSub(value)&&subOperationConfirmed(value,operation)){setSub(value);setReadState('confirmed');changePending(null);setMsg('Срок установлен и подтверждён сервером.');return;}
      }catch{/* An uncertain response requires a read, not a second write. */}
      await read(operation);
    });
  }
  async function revoke(){
    if(lock.current||pending||!sub||sub.revokedAt!==null||readState!=='confirmed'||!confirm('Отозвать подписку и ключ? История останется.'))return;
    const operation:SubPending={kind:'revoke'};
    await run(async()=>{changePending(operation);setReadState('unread');setMsg('Проверяем отзыв…');
      try{const r=await api('POST',endpoint+'/revoke',{});if(current()&&r?.ok===true)setMsg('Сервер подтвердил отзыв. Уточняем время.');}catch{/* reconcile below */}
      await read(operation);
    });
  }
  return <div className="card stack"><h2>Подписка Mini Diagnostic</h2>
    <button className="btn ghost small" disabled={busy} onClick={()=>void run(()=>read())}>{pending?'Сверить результат изменения':'Проверить подписку'}</button>
    {readState==='unread'&&<p role="status">Подписка ещё не проверена{pending?' · ожидает сверки':''}.</p>}
    {readState==='error'&&<p role="alert">Текущее состояние не подтверждено. Повторите чтение.</p>}
    {readState==='confirmed'&&(sub?<p>{sub.revokedAt!==null?'Отозвана '+miniAdminMsk(sub.revokedAt):sub.active?'Действует':'Неактивна'} · срок до {miniAdminMsk(sub.expiresAt)}</p>:<p>Подписка отсутствует.</p>)}
    {pending&&<div className="stack"><p className="note">Ожидает сверки: {pending.kind==='grant'?'срок до '+miniAdminMsk(pending.expiresAt):'отзыв'}. Повторная запись заблокирована.</p>
      {mismatch&&readState==='confirmed'&&<button className="btn ghost small" disabled={busy} onClick={()=>{if(confirm('Вы сверили текущее состояние? Завершить сверку без повторной записи?')){changePending(null);setMismatch(false);setMsg('Сверка завершена без новой записи.');}}}>Завершить сверку</button>}</div>}
    <label className="stack">Срок от сегодня, дней <input className="field" type="number" min={1} max={730} value={days} disabled={busy||!!pending} onChange={e=>{setDays(e.target.value);remember(e.target.value,pending);}}/></label>
    <button className="btn small" disabled={busy||!!pending||!validDays} onClick={()=>void grant()}>Выдать / изменить срок</button>
    {readState==='confirmed'&&sub&&sub.revokedAt===null&&<button className="btn ghost small" disabled={busy||!!pending} onClick={()=>void revoke()}>Отозвать</button>}
    <p>Ручная выдача после подтверждения покупки. Оплата пока не интегрирована.</p>{msg&&<p role="status">{msg}</p>}
  </div>;
}
