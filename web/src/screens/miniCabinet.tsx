import {useState,useEffect} from 'react';
import {api} from '../api.ts';
import {ShareMiniReport,ReceivedMiniReports} from './miniReportSharing.tsx';
type Sub={accountId:string,expiresAt:number,active:boolean,hasKey:boolean}|null;
type Point={lat:number,lon:number,capturedAt:number,accuracyM:number};
type GarageVehicle={id:string,brand:string,model:string|null,plate:string|null};
type Trailer=GarageVehicle&{archived_at:string|null};
type Report={id:string,observed_at:string,received_at:string,garage_vehicle_id:string|null,garage_trailer_id:string|null,diagnostic_order_id:string|null,shared:boolean,payload:{vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,route:string,origin:string,outcome:string,details:string[],diagnosticEvidence?:unknown,apkVersion:number,location:Point|null}};
type Cursor={beforeAt:string,beforeId:string};
const time=(x:string|number)=>new Date(x).toLocaleString('ru-RU');
export function MiniCabinet({initialVehicleId=''}:{initialVehicleId?:string}){
  const [sub,setSub]=useState<Sub>(null),[loaded,setLoaded]=useState(false),[token,setToken]=useState(''),[rows,setRows]=useState<Report[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const [vehicles,setVehicles]=useState<GarageVehicle[]>([]),[vehicleId,setVehicleId]=useState(initialVehicleId);
  const [trailers,setTrailers]=useState<Trailer[]>([]);
  async function run(fn:()=>Promise<void>){setBusy(true);setMsg('');try{await fn();}catch{setMsg('Не удалось выполнить операцию');}finally{setBusy(false);}}
  async function load(cursor?:Cursor,filter=vehicleId){
    const params=new URLSearchParams();if(cursor){params.set('beforeAt',cursor.beforeAt);params.set('beforeId',cursor.beforeId);}if(filter)params.set(filter.startsWith('trailer-')?'trailerId':'vehicleId',filter.startsWith('trailer-')?filter.slice(8):filter);
    const query='?'+params.toString();
    const r=await api<{items:Report[],next:Cursor|null}>('GET','/api/me/mini-reports'+query);
    setRows(old=>cursor?[...old,...r.items.filter(x=>!old.some(y=>y.id===x.id))]:r.items);setNext(r.next);
  }
  async function refresh(){setSub(await api<Sub>('GET','/api/me/mini-subscription'));const g=await api<{items:GarageVehicle[]}>('GET','/api/me/mini-garage');setVehicles(g.items);const tr=await api<{items:Trailer[]}>('GET','/api/me/mini-trailers');setTrailers(tr.items);const filter=(g.items.some(v=>v.id===vehicleId)||tr.items.some(v=>'trailer-'+v.id===vehicleId))?vehicleId:'';setVehicleId(filter);await load(undefined,filter);setLoaded(true);}
  useEffect(()=>{void run(refresh);},[]);
  return <main><h1>Mini Diagnostic — мои диагностики</h1>
    <button disabled={busy} onClick={()=>void run(refresh)}>Обновить подписку и историю</button>
    {loaded&&<div className="card"><h2>Подписка</h2>{sub?<><p>{sub.active?'Действует':'Неактивна'} · до {time(sub.expiresAt)}</p>
      {sub.active&&<button disabled={busy} onClick={()=>{if(!sub.hasKey||confirm('Новый ключ отключит предыдущий. Продолжить?'))void run(async()=>{
        const result=await api<{token:string}>('POST','/api/me/mini-subscription/key',{});setToken(result.token);setSub({...sub,hasKey:true});
      });}}> {sub.hasKey?'Перевыпустить ключ':'Получить ключ'}</button>}</>:<p>Подписка ещё не оформлена. Обратитесь в TrakSOS.</p>}
      {token&&<p>Ключ показывается один раз. Введите его в Mini Diagnostic: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}</div>}
    <h2>История диагностик</h2><p>Даты в часовом поясе устройства. Пока доступны записи офлайн-разбора, не подтверждённые реальные сканирования.</p>
    <label>Техника из гаража <select value={vehicleId} disabled={busy} onChange={e=>{const v=e.target.value;setVehicleId(v);setRows([]);setNext(null);void run(()=>load(undefined,v));}}><option value="">Все диагностики</option>{vehicles.map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}{trailers.map(t=><option key={'trailer-'+t.id} value={'trailer-'+t.id}>{'Прицеп · '+[t.brand,t.model,t.plate].filter(Boolean).join(' · ')+(t.archived_at?' (архив)':'')}</option>)}</select></label>
    {rows.map(r=><details key={r.id} className="card"><summary>{time(r.observed_at)} · {r.payload.blockLabel||'Неизвестный блок'} · {[r.payload.maker,r.payload.model].filter(Boolean).join(' ')||'Техника не выбрана'}</summary>
      <p>Артикул: {r.payload.part||'неизвестен'} · {r.payload.vehicle} · {r.payload.format} · {r.payload.route} · {r.payload.origin}</p>
      {r.garage_vehicle_id&&<p>Привязано к гаражу при загрузке.{vehicles.some(v=>v.id===r.garage_vehicle_id)&&<> <a href={'#/garage/'+encodeURIComponent(r.garage_vehicle_id)}>Карточка машины</a></>}</p>}
      {r.garage_trailer_id&&<p>Привязано к отдельной карточке прицепа.</p>}
      {r.diagnostic_order_id&&<p>Связано с заявкой при загрузке. <a href={'#/order/'+encodeURIComponent(r.diagnostic_order_id)}>Открыть заявку</a> (если доступна)</p>}
      <p>{r.payload.outcome} · APK {r.payload.apkVersion} · получено сервером {time(r.received_at)}</p>
      {r.payload.location&&<p>Место: {r.payload.location.lat.toFixed(5)}, {r.payload.location.lon.toFixed(5)} · точность около {Math.round(r.payload.location.accuracyM)} м · {time(r.payload.location.capturedAt)} <button onClick={()=>{if(confirm('Открыть карту? Координаты будут переданы сервису карт.'))window.open('https://yandex.ru/maps/?pt='+r.payload.location!.lon+','+r.payload.location!.lat+'&z=14&l=map','_blank','noopener,noreferrer');}}>Открыть карту</button></p>}
      {r.payload.details.map((d,i)=><p key={i} style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{d}</p>)}
      {r.diagnostic_order_id&&<ShareMiniReport key={r.id} id={r.id} details={r.payload.details} shared={r.shared} hasFaults={!!r.payload.diagnosticEvidence} onChanged={()=>load()}/>}
      <button disabled={busy} onClick={()=>{if(confirm('Удалить этот отчёт из личного кабинета? Переданная сводка также будет отозвана.'))void run(async()=>{await api('DELETE','/api/me/mini-reports/'+r.id);await load();});}}>Удалить отчёт</button>
    </details>)}
    {loaded&&rows.length===0&&<p>Пока нет синхронизированных записей.</p>}
    {next&&<button disabled={busy} onClick={()=>void run(()=>load(next))}>Показать ещё</button>}
    <ReceivedMiniReports key={vehicleId} vehicleId={vehicleId}/>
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
