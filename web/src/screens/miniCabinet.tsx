import {useState,useEffect,useRef} from 'react';
import {api} from '../api.ts';
import {ShareMiniReport,ReceivedMiniReports} from './miniReportSharing.tsx';
import {miniFilterState,mergeMiniPage,miniHistoryStatus,miniReportTarget,miniHistoryHref,miniRouteLabel,miniOutcomeLabel,miniPageBudget} from './miniJournalRecovery20261209.ts';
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
  const [target,setTarget]=useState(()=>miniReportTarget(location.hash));
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
  const [focusId,setFocusId]=useState(''),[pageNotice,setPageNotice]=useState('');
  const pages=useRef(0), targetRef=useRef(target), focusedTarget=useRef('');
  targetRef.current=target;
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
    try{
      const current=()=>alive.current&&n===historySeq.current&&filter===filterRef.current;
      const wanted=targetRef.current?.kind==='diagnostic'?targetRef.current.id:null;
      const budget=cursor?1:miniPageBudget(pages.current,!!wanted);
      let incoming:Report[]=[],position=cursor??null,count=0;
      const visited=new Set<string>();
      do {
        const params=new URLSearchParams();
        if(position){params.set('beforeAt',position.beforeAt);params.set('beforeId',position.beforeId);}
        if(filter)params.set(filter.startsWith('trailer-')?'trailerId':'vehicleId',filter.startsWith('trailer-')?filter.slice(8):filter);
        const r=await api<{items:Report[],next:Cursor|null}>('GET','/api/me/mini-reports?'+params);
        if(!current())return;
        if(!r||!Array.isArray(r.items))throw Error('Invalid Mini history');
        incoming=mergeMiniPage(incoming,r.items,true);
        count++;position=r.next;
        if(position){const key=position.beforeAt+'|'+position.beforeId;if(visited.has(key))throw Error('Repeated cursor');visited.add(key);}
        if(wanted&&incoming.some(row=>row.id===wanted)&&count>=pages.current)break;
      }while(position&&count<budget);
      if(current()){
        const known=new Set(cursor?rows.map(row=>row.id):[]);
        const fresh=incoming.filter(row=>!known.has(row.id));
        setRows(old=>mergeMiniPage(old,incoming,!!cursor));setNext(position);setHistoryLoaded(true);
        pages.current=cursor?pages.current+count:count;
        if(wanted&&incoming.some(row=>row.id===wanted)&&focusedTarget.current!==wanted){
          focusedTarget.current=wanted;setExpanded(old=>new Set([...old,wanted]));setFocusId(wanted);
        }else if(cursor&&fresh.length)setFocusId(fresh[0].id);
        if(cursor)setPageNotice('Добавлено записей: '+fresh.length);
      }
    }catch(error){if(alive.current&&n===historySeq.current&&filter===filterRef.current){setHistoryError('Не удалось загрузить историю диагностик');setFailedCursor(cursor??null);}throw error;}
    finally{if(alive.current&&n===historySeq.current)setHistoryBusy(false);}
  }
  const retryHistory=()=>{void load(failedCursor??undefined).catch(()=>{});};
  function changeFilter(v:string){if(v===filterRef.current)return;historySeq.current++;filterRef.current=v;pages.current=0;focusedTarget.current='';setTarget(null);setExpanded(new Set());setFocusId('');setPageNotice('');setVehicleId(v);setRows([]);setNext(null);setHistoryLoaded(false);setHistoryBusy(false);setHistoryError('');setFailedCursor(null);history.replaceState(history.state,'',miniHistoryHref(v));}
  useEffect(()=>{alive.current=true;void refreshSub();void refreshGarage();return()=>{alive.current=false;subSeq.current++;garageSeq.current++;historySeq.current++;};},[]);
  useEffect(()=>{if(allowed)void load(undefined,vehicleId).catch(()=>{});else{historySeq.current++;setHistoryBusy(false);if(scope==='unavailable'){pages.current=0;setRows([]);setNext(null);setExpanded(new Set());setHistoryLoaded(false);setHistoryError('');}}},[vehicleId,scope]);
  useEffect(()=>{if(!focusId||!allowed||historyBusy)return;const node=document.getElementById('mini-personal-'+focusId)?.querySelector('summary');if(node instanceof HTMLElement){node.focus();node.scrollIntoView({block:'nearest'});}setFocusId('');},[focusId,allowed,historyBusy,rows]);
  const historyStatus=miniHistoryStatus(historyBusy,historyError,historyLoaded,rows.length);
  async function removeReport(id:string){
    if(uncertainDelete||!confirm('Удалить этот отчёт из личного кабинета? Переданная сводка также будет отозвана.'))return;
    await run(async()=>{try{await api('DELETE','/api/me/mini-reports/'+id);}
      catch{setUncertainDelete(id);setMsg('Результат удаления не подтверждён. Перечитываем историю; повтор не отправляется автоматически.');}
      try{await load();}catch{setMsg('Не удалось сверить историю. Повторите только чтение.');}
    });
  }
  return <main><h1>Mini Diagnostic — мои диагностики</h1>
    <button disabled={busy||subBusy||garageBusy||historyBusy} onClick={()=>{void refreshSub();void refreshGarage();if(scope==='all')void load().catch(()=>{});}}>Обновить подписку и историю</button>
    <div className="card"><h2>Подписка</h2>{subBusy?<p role="status">Загружаем подписку…</p>:subError?<div role="alert">{subError} <button onClick={()=>void refreshSub()}>Повторить загрузку подписки</button></div>:subLoaded&& (sub?<><p>{sub.active?'Действует':'Неактивна'} · до {time(sub.expiresAt)}</p>
      {sub.active&&<button disabled={busy} onClick={()=>{if(!sub.hasKey||confirm('Новый ключ отключит предыдущий. Продолжить?'))void run(async()=>{
        const result=await api<{token:string}>('POST','/api/me/mini-subscription/key',{});setToken(result.token);setSub({...sub,hasKey:true});
      });}}> {sub.hasKey?'Перевыпустить ключ':'Получить ключ'}</button>}</>:<p>Подписка ещё не оформлена. <a href="#/support/new">Написать в поддержку TrakSOS</a> (укажите Mini Diagnostic).</p>)}
      {token&&<p>Ключ показывается один раз. Введите его в Mini Diagnostic: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}</div>
    <h2>История диагностик</h2><p>Даты в часовом поясе устройства. Пока доступны записи офлайн-разбора, не подтверждённые реальные сканирования.</p>
    {garageBusy&&<p role="status">Проверяем технику из гаража…</p>}
    {garageError&&<div role="alert">{garageError} <button onClick={()=>void refreshGarage()}>Повторить загрузку гаража</button></div>}
    {scope==='unavailable'&&<p role="alert">Эта техника недоступна. Выберите другую технику или явно откройте всю историю.</p>}
    <label>Техника из гаража <select value={vehicleId} disabled={busy} onChange={e=>changeFilter(e.target.value)}><option value="">Все диагностики</option>{vehicleId&&scope!=='confirmed'&&<option value={vehicleId} disabled>Выбранная техника не подтверждена</option>}{vehicles.map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}{trailers.map(t=><option key={'trailer-'+t.id} value={'trailer-'+t.id}>{'Прицеп · '+[t.brand,t.model,t.plate].filter(Boolean).join(' · ')+(t.archived_at?' (архив)':'')}</option>)}</select></label>
    {allowed&&historyStatus==='loading'&&<p role="status">Загружаем историю диагностик…</p>}
    {allowed&&historyError&&<div role="alert">{historyError} <button disabled={historyBusy} onClick={retryHistory}>Повторить загрузку истории</button></div>}
    {uncertainDelete&&<div role="alert"><p>Удаление не подтверждено. Проверьте перечитанный список; отсутствие записи на первой странице не доказывает удаление.</p><button disabled={historyBusy||!historyLoaded||!!historyError} onClick={()=>setUncertainDelete(null)}>Снять блокировку после сверки</button></div>}
    {allowed&&historyError&&!failedCursor&&rows.length>0&&<p className="note">Последний полученный список. Актуальность не подтверждена.</p>}
    {allowed&&pageNotice&&<p role="status">{pageNotice}</p>}
    {allowed&&target?.kind==='diagnostic'&&historyLoaded&&!rows.some(r=>r.id===target.id)&&!historyBusy&&!historyError&&<p role="status">{next?'Выбранный отчёт ещё не найден. Продолжите поиск кнопкой «Показать ещё».':'Выбранный отчёт не найден в этой истории.'}</p>}
    {allowed&&rows.map(r=><details key={r.id} id={'mini-personal-'+r.id} className="card" open={expanded.has(r.id)} onToggle={e=>{const open=e.currentTarget.open;setExpanded(old=>{if(old.has(r.id)===open)return old;const updated=new Set(old);if(open)updated.add(r.id);else updated.delete(r.id);return updated;});}}><summary style={{overflowWrap:'anywhere',minWidth:0}>{time(r.observed_at)} · {r.payload.blockLabel||'Неизвестный блок'} · {[r.payload.maker,r.payload.model].filter(Boolean).join(' ')||'Техника не выбрана'}</summary>
      <p>Артикул: {r.payload.part||'неизвестен'} · {r.payload.vehicle} · {r.payload.format} · {r.payload.origin}</p>
      {r.garage_vehicle_id&&<p>Привязано к гаражу при загрузке.{vehicles.some(v=>v.id===r.garage_vehicle_id)&&<> <a href={'#/garage/'+encodeURIComponent(r.garage_vehicle_id)}>Карточка машины</a></>}</p>}
      {r.garage_trailer_id&&<p>Привязано к отдельной карточке прицепа. {trailers.some(t=>t.id===r.garage_trailer_id&&!t.archived_at)?<a href={'#/garage/trailer-'+encodeURIComponent(r.garage_trailer_id)}>Карточка прицепа</a>:trailers.some(t=>t.id===r.garage_trailer_id&&t.archived_at)?'Прицеп в архиве.':'Карточка не подтверждена.'}</p>}
      {r.diagnostic_order_id&&<p>Связано с заявкой при загрузке. <a href={'#/order/'+encodeURIComponent(r.diagnostic_order_id)}>Открыть заявку</a> (если доступна)</p>}
      <p>Подключение: {miniRouteLabel(r.payload.route)}. Результат офлайн-разбора: {miniOutcomeLabel(r.payload.outcome)}. APK {r.payload.apkVersion} · получено сервером {time(r.received_at)}</p><p className="note" style={{overflowWrap:'anywhere'}}>Технический формат: {r.payload.route} · {r.payload.outcome}. Это разбор сохранённых данных, не подтверждение текущего состояния ЭБУ.</p>
      {r.payload.location&&<p>Место: {r.payload.location.lat.toFixed(5)}, {r.payload.location.lon.toFixed(5)} · точность около {Math.round(r.payload.location.accuracyM)} м · {time(r.payload.location.capturedAt)} <a href={'https://yandex.ru/maps/?pt='+r.payload.location.lon+','+r.payload.location.lat+'&z=14&l=map'} target="_blank" rel="noopener noreferrer" onClick={e=>{if(!confirm('Открыть карту? Координаты будут переданы сервису карт.'))e.preventDefault();}}>Открыть карту</a></p>}
      {r.payload.details.map((d,i)=><p key={i} style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{d}</p>)}
      {r.diagnostic_order_id&&<ShareMiniReport key={r.id} id={r.id} details={r.payload.details} shared={r.shared} hasFaults={!!r.payload.diagnosticEvidence} suspended={historyBusy||!!historyError||busy} onChanged={()=>load(undefined,vehicleId)}/> }
      <button disabled={busy||historyBusy||!!historyError||!!uncertainDelete} onClick={()=>void removeReport(r.id)}>Удалить отчёт</button>
    </details>)}
    {allowed&&historyStatus==='empty'&&<p>Пока нет синхронизированных записей.</p>}
    {allowed&&next&&!historyError&&<button disabled={busy||historyBusy} onClick={()=>void load(next).catch(()=>{})}>Показать ещё</button>}
    {allowed&&<ReceivedMiniReports key={vehicleId} vehicleId={vehicleId} targetId={target?.kind==='received'?target.id:undefined}/>}
    {msg&&<p>{msg}</p>}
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
