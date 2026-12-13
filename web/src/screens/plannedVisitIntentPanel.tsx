import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,post} from '../api.ts';
import {SERVICES} from '../dict.ts';
import {Loading} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {PlannedCandidatePicker} from './plannedVisitNegotiationPanel.tsx';
import {checkDecision,checkPage,checkReceipt,checkVehicles,labels,supported,utc,type Filter,type Item,type Page,type Vehicle} from './plannedVisitIntentValidation.ts';

const root='/api/planned-visits/intents';
const rejectedBeforeWrite=new Set(['validation','bad_planned_id','bad_planned_service','bad_planned_key','bad_planned_time']);
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
type Decision={id:string;version:number;allow:boolean};
export function PlannedVisitIntentPanel(props:{userId:string;owner:boolean;onNegotiated?:()=>void}){
  return <ScopedPanel key={props.userId+':'+String(props.owner)} {...props}/>;
}
function ScopedPanel({userId,owner,onNegotiated}:{userId:string;owner:boolean;onNegotiated?:()=>void}){
  const [filter,setFilter]=useState<Filter>('all'),[page,setPage]=useState(1);
  const cars=usePrivateRead<Vehicle[]>(async()=>checkVehicles(await get('/api/vehicles')),'planned-cars:'+userId);
  const list=usePrivateRead<Page>(async()=>checkPage(await get<Page>(root+'?status='+filter+'&page='+page),page,filter),'planned:'+userId+':'+filter+':'+page);
  const [vehicle,setVehicle]=useState(''),[service,setService]=useState('diag'),[start,setStart]=useState(''),[end,setEnd]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [pending,setPending]=useState(false);
  const [decision,setDecision]=useState<Decision|null>(null);
  const [online,setOnline]=useState(()=>navigator.onLine);
  const requestRef=useRef<{vehicleId:string;service:string;startsAt:string;endsAt:string;requestKey:string}|null>(null);
  const lock=useRef(false),alive=useRef(true);
  const targetAfterRead=(target:HTMLElement|null,initiator:HTMLElement)=>{
    const active=document.activeElement;
    if(target&&(!active||active===document.body||active===initiator)){
      target.focus({preventScroll:true});keepQueueControlVisible(target);
    }
  };
  const pageHeading=useRef<HTMLHeadingElement>(null),vehicleField=useRef<HTMLSelectElement>(null);
  const pageInitiator=useRef<HTMLElement|null>(null),carInitiator=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    if(!list.loading&&pageInitiator.current){
      if(list.data)targetAfterRead(pageHeading.current,pageInitiator.current);
      pageInitiator.current=null;
    }
  },[list.loading,list.data]);
  useLayoutEffect(()=>{
    if(!cars.loading&&carInitiator.current){
      if(cars.data)targetAfterRead(vehicleField.current,carInitiator.current);
      carInitiator.current=null;
    }
  },[cars.loading,cars.data]);
  useEffect(()=>{
    if(!decision||busy||list.loading||!list.data)return;
    const updated=list.data.items.find(x=>x.id===decision.id);
    // Absence from the page is not proof of a server decision.
    if(!updated||(updated.version===decision.version&&updated.status==='awaiting_owner'))return;
    setDecision(null);setError('');setNotice('Обращение изменилось на сервере: '+labels[updated.status]+'. Прежнее решение больше не отправляется.');
  },[decision,busy,list.loading,list.data]);
  useEffect(()=>{alive.current=true;const sync=()=>setOnline(navigator.onLine);window.addEventListener('online',sync);window.addEventListener('offline',sync);sync();return()=>{alive.current=false;window.removeEventListener('online',sync);window.removeEventListener('offline',sync);};},[]);
  const startUtc=utc(start),endUtc=utc(end);
  const intervalError= start&&end?
    (!startUtc||!endUtc?'Укажите существующие даты и время.':
      Date.parse(startUtc)<=Date.now()?'Начало должно быть в будущем.':
      Date.parse(endUtc)<=Date.parse(startUtc)?'Конец интервала должен быть позже начала.':
      Date.parse(endUtc)-Date.parse(startUtc)>48*3600000?'Интервал не должен превышать 48 часов.':''):'';

  const valid=!!vehicle&&!!cars.data?.some(x=>x.id===vehicle)&&!!startUtc&&!!endUtc&&
    Date.parse(startUtc)>Date.now()&&Date.parse(endUtc)>Date.parse(startUtc)&&Date.parse(endUtc)-Date.parse(startUtc)<=48*3600000;
  async function send(){
    if(lock.current||decision||!navigator.onLine||(!requestRef.current&&(!valid||!startUtc||!endUtc)))return;
    if(!requestRef.current){
      if(!startUtc||!endUtc)return;
      if(typeof globalThis.crypto?.randomUUID!=='function'){setError('Для безопасного повтора нужен современный браузер с защищённым соединением.');return;}
      requestRef.current={vehicleId:vehicle,service,startsAt:startUtc,endsAt:endUtc,requestKey:crypto.randomUUID()};
    }
    lock.current=true;setBusy(true);setError('');setNotice('');setPending(true);
    try{
      checkReceipt(await post(root,requestRef.current));
      if(!alive.current)return;
      requestRef.current=null;setPending(false);setStart('');setEnd('');
      setNotice('Предварительное обращение сохранено. Выезд ещё не согласован.');
      await list.reload();
    }catch(e){if(alive.current){
      if(e instanceof ApiError&&e.status===400&&rejectedBeforeWrite.has(e.code)){
        requestRef.current=null;setPending(false);
        setError(e.message+' Обращение не сохранено. Исправьте данные и отправьте снова.');
      }else{
        setError(e instanceof Error?e.message:'Результат не подтверждён. Повторите тот же запрос.');
        await list.reload();
      }
    }}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function decide(item?:Item,allow?:boolean){
    if(lock.current||pending||!owner||!navigator.onLine)return;
    if(!decision&&(!item||typeof allow!=='boolean'||item.status!=='awaiting_owner'||(allow&&(item.requested_start_passed||Date.parse(item.starts_at)<=Date.now()))))return;
    const exact=decision??{id:item!.id,version:item!.version,allow:allow!};
    setDecision(exact);
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{
      checkDecision(await post(root+'/'+encodeURIComponent(exact.id)+'/decision',{version:exact.version,allow:exact.allow}),exact);
      if(alive.current){setDecision(null);setNotice(exact.allow?'Разрешено планирование. Брони пока нет.':'Обращение отклонено.');}
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Решение не подтверждено');}
    finally{if(alive.current){await list.reload();if(alive.current)setBusy(false);}lock.current=false;}
  }
  return <section className="card stack" aria-label="Плановые обращения">
    <h2 tabIndex={-1}>Записаться на время</h2>
    <p className="note">Пилот предварительного планирования. Пока запрос доступен только клиенту и владельцу автопарка; специалисту не отправляется. Не является бронью или платной заявкой. Для срочной помощи используйте SOS.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();void send();}}>
      <fieldset disabled={busy||pending||!!decision} className="stack" style={{minWidth:0,border:0,padding:0,margin:0}}>
        <label className="stack">Машина<select ref={vehicleField} aria-label="Машина" className="field" required value={vehicle} onChange={e=>setVehicle(e.currentTarget.value)}>
          <option value="">Выберите машину из гаража</option>
          {(cars.data??[]).map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}
        </select></label>
        {cars.error&&<div className="stack"><p role="alert">Не удалось загрузить машины</p><button type="button" className="btn ghost small" onClick={e=>{carInitiator.current=e.currentTarget;void cars.reload();}}>Повторить загрузку машин</button></div>}
        <label className="stack">Специалист<select className="field" value={service} onChange={e=>setService(e.currentTarget.value)}>
          {supported.map(id=><option value={id} key={id}>{SERVICES[id]?.name??id}</option>)}
        </select></label>
        <label className="stack">Начало желаемого интервала (МСК)<input className="field" type="datetime-local" value={start} onChange={e=>setStart(e.currentTarget.value)} required style={{minWidth:0,maxWidth:'100%'}}/></label>
        <label className="stack">Конец желаемого интервала (МСК)<input className="field" type="datetime-local" value={end} onChange={e=>setEnd(e.currentTarget.value)} aria-invalid={!!intervalError} aria-describedby={intervalError?'planned-interval-error':undefined} required style={{minWidth:0,maxWidth:'100%'}}/></label>
        {intervalError&&<p id="planned-interval-error" role="alert">{intervalError}</p>}
        <p className="note">Укажите будущий интервал до 48 часов. Это желаемое окно, не подтверждённая длительность работ.</p>
      </fieldset>
      <button className="btn" type="submit" disabled={busy||!online||!!decision||(!valid&&!pending)}>{pending?'Повторить тот же запрос':'Сохранить предварительное обращение'}</button>
      {pending&&!busy&&<p className="note">Результат предыдущего запроса не подтверждён. Повтор использует тот же ключ; не создавайте новый запрос, пока не проверите список.</p>}
    </form>
    {!online&&<p role="status">Нет сети. Отправка станет доступна после восстановления соединения.</p>}
    {decision&&!busy&&<div className="stack"><p className="note">Результат решения не подтверждён. Повтор отправит тот же вариант и версию обращения.</p><button className="btn" type="button" disabled={!online} onClick={()=>void decide()}>Повторить то же решение</button><button className="btn ghost small" type="button" onClick={()=>{setDecision(null);setError('Решение не подтверждено. Проверьте текущий статус перед новым действием.');void list.reload();}}>Проверить статус без повтора</button></div>}
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    <h3 ref={pageHeading} tabIndex={-1}>Мои плановые обращения</h3>
    <label className="stack">Статус<select className="field" value={filter} disabled={busy} onChange={e=>{setFilter(e.currentTarget.value as Filter);setPage(1);}}>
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
        {owner&&onNegotiated&&item.status==='owner_allowed'&&!item.requested_start_passed&&<PlannedCandidatePicker userId={userId} intentId={item.id} startsAt={item.starts_at} endsAt={item.ends_at} onSent={()=>{onNegotiated();void list.reload();}}/>}
        {owner&&item.status==='awaiting_owner'&&<div className="row" style={{flexWrap:'wrap'}}>
          <button type="button" className="btn" disabled={busy||pending||!!decision||!online||item.requested_start_passed} onClick={()=>void decide(item,true)}>Разрешить планирование</button>
          <button type="button" className="btn ghost" disabled={busy||pending||!!decision||!online} onClick={()=>void decide(item,false)}>Отклонить</button>
        </div>}
      </article>)}
      <div className="row" style={{flexWrap:'wrap'}}>
        <button type="button" className="btn ghost small" disabled={busy||page===1} onClick={e=>{pageInitiator.current=e.currentTarget;setPage(p=>p-1);}}>Назад</button>
        <span>Страница {page}</span>
        <button type="button" className="btn ghost small" disabled={busy||page>=10000||!list.data.hasMore} onClick={e=>{pageInitiator.current=e.currentTarget;setPage(p=>p+1);}}>Далее</button>
      </div>
    </>}
  </section>;
}
