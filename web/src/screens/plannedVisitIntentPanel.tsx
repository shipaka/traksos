import {useEffect,useRef,useState} from 'react';
import {get,post} from '../api.ts';
import {SERVICES} from '../dict.ts';
import {Loading} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';

const root='/api/planned-visits/intents';
type Status='awaiting_owner'|'owner_allowed'|'rejected';
type Filter='all'|Status;
type Vehicle={id:string;brand:string;model:string|null;plate?:string|null};
type Item={id:string;vehicle_id:string;brand:string;model:string|null;service:string;starts_at:string;ends_at:string;version:number;status:Status;submitted_by_me:boolean;requested_start_passed:boolean};
type Page={kind:'planned_intents';page:number;pageSize:number;hasMore:boolean;items:Item[]};
type Receipt={kind:'planned_intent';id:string;status:Status;version:number};
const labels:Record<Status,string>={awaiting_owner:'Ожидает решения владельца',owner_allowed:'Разрешено планирование — не бронь',rejected:'Отклонено владельцем'};
const supported=['electric','diag','air','autonomy','tyre','hydraulics','tow'];
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function utc(value:string){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
  const n=Date.parse(value+':00+03:00');
  return Number.isFinite(n)&&new Date(n+10800000).toISOString().slice(0,16)===value?new Date(n).toISOString():null;
}
function checkReceipt(value:Receipt){
  if(value?.kind!=='planned_intent'||typeof value.id!=='string'||!Number.isSafeInteger(value.version)||value.version<1||!Object.prototype.hasOwnProperty.call(labels,value.status))
    throw Error('Ответ не подтверждён. Повторите тот же запрос.');
  return value;
}
function checkPage(value:Page,page:number){
  if(value?.kind!=='planned_intents'||value.page!==page||value.pageSize!==30||typeof value.hasMore!=='boolean'||!Array.isArray(value.items)||value.items.length>30||
    value.items.some(x=>!Object.prototype.hasOwnProperty.call(labels,x.status)||typeof x.id!=='string'||!Number.isSafeInteger(x.version)||!Number.isFinite(Date.parse(x.starts_at))||!Number.isFinite(Date.parse(x.ends_at))))
    throw Error('Не удалось проверить список плановых обращений');
  return value;
}
export function PlannedVisitIntentPanel({userId,owner}:{userId:string;owner:boolean}){
  const [filter,setFilter]=useState<Filter>('all'),[page,setPage]=useState(1);
  const cars=usePrivateRead<Vehicle[]>(()=>get('/api/vehicles'),'planned-cars:'+userId);
  const list=usePrivateRead<Page>(async()=>checkPage(await get<Page>(root+'?status='+filter+'&page='+page),page),'planned:'+userId+':'+filter+':'+page);
  const [vehicle,setVehicle]=useState(''),[service,setService]=useState('diag'),[start,setStart]=useState(''),[end,setEnd]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [pending,setPending]=useState(false);
  const requestRef=useRef<{vehicleId:string;service:string;startsAt:string;endsAt:string;requestKey:string}|null>(null);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const startUtc=utc(start),endUtc=utc(end);
  const valid=!!vehicle&&!!cars.data?.some(x=>x.id===vehicle)&&!!startUtc&&!!endUtc&&
    Date.parse(startUtc)>Date.now()&&Date.parse(endUtc)>Date.parse(startUtc)&&Date.parse(endUtc)-Date.parse(startUtc)<=48*3600000;
  async function send(){
    if(lock.current||!navigator.onLine||(!requestRef.current&&(!valid||!startUtc||!endUtc)))return;
    if(!requestRef.current){
      if(!startUtc||!endUtc)return;
      if(typeof crypto.randomUUID!=='function'){setError('Для безопасного повтора нужен современный браузер с защищённым соединением.');return;}
      requestRef.current={vehicleId:vehicle,service,startsAt:startUtc,endsAt:endUtc,requestKey:crypto.randomUUID()};
    }
    lock.current=true;setBusy(true);setError('');setNotice('');setPending(true);
    try{
      checkReceipt(await post(root,requestRef.current));
      if(!alive.current)return;
      requestRef.current=null;setPending(false);setStart('');setEnd('');
      setNotice('Предварительное обращение сохранено. Выезд ещё не согласован.');
      await list.reload();
    }catch(e){if(alive.current){setError(e instanceof Error?e.message:'Результат не подтверждён. Повторите тот же запрос.');await list.reload();}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function decide(item:Item,allow:boolean){
    if(lock.current||pending||!owner||!navigator.onLine||item.status!=='awaiting_owner'||(allow&&item.requested_start_passed))return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{
      const result=checkReceipt(await post(root+'/'+encodeURIComponent(item.id)+'/decision',{version:item.version,allow}));
      if(result.id!==item.id||result.status!==(allow?'owner_allowed':'rejected')||result.version!==item.version+1)throw Error('Решение не подтверждено');
      if(alive.current)setNotice(allow?'Разрешено планирование. Брони пока нет.':'Обращение отклонено.');
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Решение не подтверждено');}
    finally{if(alive.current){await list.reload();setBusy(false);}lock.current=false;}
  }
  return <section className="card stack" aria-label="Плановые обращения">
    <h2>Записаться на время</h2>
    <p className="note">Пилот предварительного планирования. Пока запрос доступен только клиенту и владельцу автопарка; специалисту не отправляется. Не является бронью или платной заявкой. Для срочной помощи используйте SOS.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();void send();}}>
      <fieldset disabled={busy||pending} className="stack" style={{minWidth:0,border:0,padding:0,margin:0}}>
        <label className="stack">Машина<select className="field" required value={vehicle} onChange={e=>setVehicle(e.currentTarget.value)}>
          <option value="">Выберите машину из гаража</option>
          {(cars.data??[]).map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}
        </select></label>
        {cars.error&&<p role="alert">Не удалось загрузить машины</p>}
        <label className="stack">Специалист<select className="field" value={service} onChange={e=>setService(e.currentTarget.value)}>
          {supported.map(id=><option value={id} key={id}>{SERVICES[id]?.name??id}</option>)}
        </select></label>
        <label className="stack">Начало желаемого интервала (МСК)<input className="field" type="datetime-local" value={start} onChange={e=>setStart(e.currentTarget.value)} required style={{minWidth:0,maxWidth:'100%'}}/></label>
        <label className="stack">Конец желаемого интервала (МСК)<input className="field" type="datetime-local" value={end} onChange={e=>setEnd(e.currentTarget.value)} required style={{minWidth:0,maxWidth:'100%'}}/></label>
        <p className="note">Укажите будущий интервал до 48 часов. Это желаемое окно, не подтверждённая длительность работ.</p>
      </fieldset>
      <button className="btn" type="submit" disabled={busy||(!valid&&!pending)}>{pending?'Повторить тот же запрос':'Сохранить предварительное обращение'}</button>
      {pending&&!busy&&<p className="note">Результат предыдущего запроса не подтверждён. Повтор использует тот же ключ; не создавайте новый запрос, пока не проверите список.</p>}
    </form>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    <h3>Мои плановые обращения</h3>
    <label className="stack">Статус<select className="field" value={filter} onChange={e=>{setFilter(e.currentTarget.value as Filter);setPage(1);}}>
      <option value="all">Все</option>{Object.entries(labels).map(([v,label])=><option value={v} key={v}>{label}</option>)}
    </select></label>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void list.reload()}>Обновить список</button>
    {list.loading?<Loading/>:list.error?<p role="alert">{list.error}</p>:list.data&&<>
      {!list.data.items.length&&<div className="empty">Нет обращений на этой странице</div>}
      {list.data.items.map(item=><article key={item.id} className="card stack" style={{minWidth:0,overflowWrap:'anywhere'}}>
        <b>{SERVICES[item.service]?.name??item.service} · {[item.brand,item.model].filter(Boolean).join(' ')}</b>
        <span>{fmt.format(new Date(item.starts_at))} — {fmt.format(new Date(item.ends_at))} МСК</span>
        <span>{labels[item.status]}</span>
        {item.requested_start_passed&&<span className="note">Желаемое начало уже наступило</span>}
        {owner&&item.status==='awaiting_owner'&&<div className="row" style={{flexWrap:'wrap'}}>
          <button type="button" className="btn" disabled={busy||pending||item.requested_start_passed} onClick={()=>void decide(item,true)}>Разрешить планирование</button>
          <button type="button" className="btn ghost" disabled={busy||pending} onClick={()=>void decide(item,false)}>Отклонить</button>
        </div>}
      </article>)}
      <div className="row" style={{flexWrap:'wrap'}}>
        <button type="button" className="btn ghost small" disabled={busy||page===1} onClick={()=>setPage(p=>p-1)}>Назад</button>
        <span>Страница {page}</span>
        <button type="button" className="btn ghost small" disabled={busy||!list.data.hasMore} onClick={()=>setPage(p=>p+1)}>Далее</button>
      </div>
    </>}
  </section>;
}
