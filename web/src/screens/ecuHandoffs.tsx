import { useEffect,useRef,useState } from 'react';
import { get,post,put,rub,fmtTime } from '../api.ts';
import { useAction,useMe,Loading,Back } from '../ui.tsx';
import { usePrivateRead } from './privateRead20261124.ts';
import { ecuDiagnosisKopecks } from '../ecuQuoteAmount20261124.ts';
import { SERVICES,STATUS } from '../dict.ts';
import { STO_DELIVERY_LABELS,stoDeliveryState } from '../stoDeliveryStatus.ts';

const workshopStatus=(status:string)=>{const delivery=stoDeliveryState(status);return delivery?STO_DELIVERY_LABELS[delivery]:({new:'Новая заявка',clarify:'Уточнение',declined:'Отказ',expected:'Ожидаем машину',arrived:'Машина приехала',diagnostics:'Диагностика',in_work:'В работе',waiting_part:'Ждём запчасть',agreeing:'Согласование',closed:'Закрыта',cancelled:'Отменена'} as Record<string,string>)[status]??'Статус уточняется';};
let stationReturn:{identity:string;view:'active'|'history';page:number;rowId:string}|null=null;
function noteRequestId(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const x=Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');return [x.slice(0,8),x.slice(8,12),x.slice(12,16),x.slice(16,20),x.slice(20)].join('-');}

const handoffState=(state:string)=>state==='closed'?'Закрыто':state==='selected'?'Специалист выбран':state==='pending'?'Ожидаем предложения':'Статус уточняется';

/** A technician hands over a technical conclusion; no sale or bank operation. */
export function EcuOrderPanel({order:o}:{order:any}) {
 const {me}=useMe();
 return <EcuOrderPanelInner key={(me?.id??'guest')+':'+o.id} order={o}/>;
}
function EcuOrderPanelInner({order:o}:{order:any}) {
 const {me}=useMe();
 const key=(me?.id??'guest')+':'+o.id;
 const handoff=usePrivateRead<any>(()=>me?get('/api/orders/'+o.id+'/ecu-handoff'):Promise.resolve(null),
  key,e=>e.type==='ecu_handoff'&&e.orderId===o.id);
 const [summary,setSummary]=useState('');
 const {busy,run}=useAction();
 const postBusy=useRef(false);
 const supported=['consult','electric','diag','air','autonomy','tyre'].includes(o.service);
 if(!supported || !['client','performer','admin'].includes(o.you))return null;
 const originReady=o.you==='performer' && (o.service==='consult'
  ? ['awaiting_confirmation','completed'].includes(o.status)
  : ['arrived','working','awaiting_confirmation','completed'].includes(o.status));
 const ownerReady=o.you==='client' && !me?.owner_id
  && ['awaiting_confirmation','completed'].includes(o.status);
 if(!handoff.data && !originReady && !ownerReady)return null;
 return <div className="card stack">
  <b>Передача ремонтникам ЭБУ</b>
  {handoff.data ? <>
   <span className="note">Техническое заключение связано с обращением. Исходный мастер остаётся закреплён за своим заказом.</span>
   <a className="btn ghost small" href={'#/ecu-handoff/'+handoff.data.id}>
    Открыть передачу · {handoffState(handoff.data.state)}
   </a>
  </> : <>
   {handoff.loading&&<span className="note" role="status">Проверяю передачу ЭБУ…</span>}
   {handoff.error&&<div role="alert" className="stack">
     <span className="note">Не удалось проверить наличие передачи ЭБУ: {handoff.error}</span>
     <button type="button" className="btn ghost small" onClick={()=>void handoff.reload()}>Повторить</button>
   </div>}
   <span className="note">Если проблема в электронном блоке управления, можно передать заключение проверенным стационарным мастерским. Клиенту придёт уведомление. Это бесплатно; будущая диагностика и ремонт согласуются отдельно.</span>
   <textarea className="field" rows={3} value={summary} maxLength={1400}
    placeholder="Что проверили, какие ошибки получили, какие детали исключили, вывод мастера…"
    onChange={e=>setSummary(e.target.value)}/>
   <button className="btn ghost small"
    disabled={busy||postBusy.current||handoff.loading||!!handoff.error||summary.trim().length<10}
    onClick={async()=>{
     if(postBusy.current)return;
     postBusy.current=true;
     try{
      const r=await run(()=>post('/api/orders/'+o.id+'/ecu-handoff',{summary}),
       'Заключение направлено, платных работ не создано');
      if(r)void handoff.reload();
     }finally{postBusy.current=false;}
    }}>Передать техническое заключение в ЭБУ</button>
  </>}
 </div>;
}

export function EcuStationWorkspace(){
 const {me}=useMe();
 return <EcuStationWorkspaceInner key={me?.id??'guest'} />;
}
function EcuStationWorkspaceInner(){
 const {me}=useMe();
 const identity=me?.id??'guest';
 const station=usePrivateRead<any>(()=>me?get('/api/ecu/station'):Promise.resolve(null),identity+':station');
 const [returnPosition]=useState(()=>stationReturn?.identity===identity?stationReturn:null);
 const [view,setView]=useState<'active'|'history'>(returnPosition?.view??'active');
 const [page,setPage]=useState(returnPosition?.page??1);
 const queueHeading=useRef<HTMLElement|null>(null);
 const recordFocus=useRef<HTMLAnchorElement|null>(null);
 const returnRow=useRef(returnPosition?.rowId??null);
 const pageFocus=useRef(!!returnPosition);
 useEffect(()=>{stationReturn=null;},[]);
 const inbox=usePrivateRead<{items:any[];hasMore:boolean}>(()=>me?get('/api/ecu/handoffs/page?view='+view+'&page='+page):Promise.resolve({items:[],hasMore:false}),
  identity+':inbox:'+view+':'+page,e=>e.type==='ecu_handoff');
 useEffect(()=>{if(!inbox.loading&&pageFocus.current){pageFocus.current=false;(recordFocus.current??queueHeading.current)?.focus();returnRow.current=null;recordFocus.current=null;}},[inbox.loading,page,view]);
 const [editAddress,setEditAddress]=useState(false);
 const [name,setName]=useState('');
 const [address,setAddress]=useState('');
 const {busy,run}=useAction();
 const lock=useRef(false);
 const s=station.data?.station;
 const approved=!!s?.approved_at&&station.data?.profileVerification==='approved';
 const loadedAddress=useRef(false);
 useEffect(()=>{if(station.data&&!loadedAddress.current){loadedAddress.current=true;setName(s?.public_name??'');setAddress(s?.address??'');}},[station.data,s]);
 const unchanged=!!s&&name.trim()===s.public_name&&address.trim()===s.address;
 const queue=<div className="card stack" aria-label="Очередь передач ЭБУ">
   <div className="between"><b ref={node=>{queueHeading.current=node;}} tabIndex={-1}>Заключения для ЭБУ</b>
    <button className="btn ghost small" onClick={()=>inbox.reload()}>Обновить</button></div>
   <div className="grid2">
    <button type="button" className="seg" aria-pressed={view==='active'} onClick={()=>{setView('active');setPage(1);}}>В работе</button>
    <button type="button" className="seg" aria-pressed={view==='history'} onClick={()=>{setView('history');setPage(1);}}>История</button>
   </div>
   {!inbox.data||!Array.isArray(inbox.data.items) ? <div className="stack"><Loading error={inbox.error??(inbox.data?'Некорректный ответ очереди':null)}/>
     {inbox.error&&<button className="btn ghost small" type="button"
       onClick={()=>void inbox.reload()}>Повторить загрузку передач</button>}
     </div> :
    inbox.data.items.length ? inbox.data.items.map((row:any)=><a className="linkrow"
      href={'#/ecu-handoff/'+row.id} key={row.id} ref={node=>{if(returnRow.current===row.id)recordFocus.current=node;}} onClick={()=>{stationReturn={identity,view,page,rowId:row.id};}}>
      <span><b>{row.brand??'Грузовик'} {row.model??''} · после {SERVICES[row.service]?.name??row.service}</b>
       <small>{row.summary.slice(0,130)} · {row.state==='pending'?'Нужна цена диагностики':handoffState(row.state)}</small></span><span>›</span>
     </a>) : <span className="note">{view==='history'?'Закрытых передач пока нет.':approved?'Новых передач пока нет.':station.data?'Для новых передач нужна верификация профиля и адреса.':'Проверяем доступность новых передач.'}</span>}
   {(page>1||inbox.data?.hasMore)&&<div className="between">
    <button type="button" className="btn ghost small" disabled={page===1} onClick={()=>{pageFocus.current=true;setPage(p=>Math.max(1,p-1));}}>Назад</button>
    <span className="note" aria-live="polite">Страница {page}</span>
    <button type="button" className="btn ghost small" disabled={!inbox.data?.hasMore||page>=1000000} onClick={()=>{pageFocus.current=true;setPage(p=>p+1);}}>Дальше</button>
   </div>}
  </div>;
 return <main className="work-live-dashboard stack">
  <Back to="work/me"/>
  <h1>Специалист по ремонту ЭБУ</h1>
  <p className="note">Стационарная мастерская. Здесь нет цены выезда, километража, оплаты без согласия клиента или служебной машины.</p>
  {approved&&queue}
  <div className="card stack">
   <b>Адрес и проверка стационарной точки</b>
   {!station.data ? <div className="stack">
   <Loading error={station.error}/>
   {station.error&&<button type="button" className="btn ghost small"
     onClick={()=>void station.reload()}>Повторить загрузку адреса</button>}
  </div> : <>
    <span className="note">{approved?'Профиль и адрес мастерской подтверждены':'Для новых передач нужны подтверждённые профиль и адрес мастерской.'}</span>
    {s && <span className="note">{s.public_name} · {s.address}</span>}
    {approved&&<button type="button" className="btn ghost small" aria-expanded={editAddress} onClick={()=>{if(!editAddress){setName(s?.public_name??'');setAddress(s?.address??'');}setEditAddress(x=>!x);}}>{editAddress?'Скрыть редактирование адреса':'Изменить адрес мастерской'}</button>}
    {(!approved||editAddress)&&<>
    <input className="field" placeholder="Публичное название мастерской" value={name}
     maxLength={120} disabled={busy} onChange={e=>setName(e.target.value)} />
    <input className="field" placeholder="Адрес для приёма блоков ЭБУ (не домашний адрес)"
     maxLength={300} disabled={busy} value={address} onChange={e=>setAddress(e.target.value)}/>
    <span className="note">Изменение названия или адреса сбросит прежнее одобрение до повторной проверки.{unchanged?' Изменений нет.':''}</span>
    <button className="btn small" disabled={busy||lock.current||unchanged||station.loading||!!station.error||name.trim().length<3||address.trim().length<8}
     onClick={async()=>{
      if(lock.current)return;lock.current=true;
      try{
       const r=await run(()=>put('/api/ecu/station',{publicName:name,address}),
        'Адрес отправлен на проверку');
       if(r){setEditAddress(false);}
       await Promise.all([station.reload(),inbox.reload()]);
      }finally{lock.current=false;}
     }}>Сохранить точку и отправить на проверку</button>
    </>}
   </>}
  </div>
  {!approved&&queue}
  <a className="btn ghost small" href="#/work/me">Профиль и документы специалиста</a>
 </main>;
}

export function EcuHandoffPage({id}:{id:string}){
 const {me}=useMe();
 return <EcuHandoffPageInner key={(me?.id??'guest')+':'+id} id={id}/>;
}
function EcuHandoffPageInner({id}:{id:string}){
 const {me}=useMe();
 const identity=(me?.id??'guest')+':'+id;
 const details=usePrivateRead<any>(()=>me?get('/api/ecu/handoffs/'+id):Promise.resolve(null),
  identity,e=>e.type==='ecu_handoff'&&e.handoffId===id);
 const {busy,run}=useAction();
 const [priceRub,setPriceRub]=useState('');
 const [explanation,setExplanation]=useState('');
 const [quoteId,setQuoteId]=useState<string|null>(null);
 const [agreedTo,setAgreedTo]=useState<string|null>(null);
 const [message,setMessage]=useState('');
 const [notePending,setNotePending]=useState(false);
 const noteAttempt=useRef<{requestId:string;body:string}|null>(null);
 const heading=useRef<HTMLHeadingElement|null>(null);
 const restoreFocus=useRef(false);
 const [closeReason,setCloseReason]=useState('');
 const actionLock=useRef(false);
 const lockAction=async(fn:()=>Promise<any>,label:string,onSuccess:()=>void)=>{
  if(actionLock.current)return;
  actionLock.current=true;
  try{
   const result=await run(fn,label);
   if(result)onSuccess();
   await details.reload();
  }finally{actionLock.current=false;}
 };
 const d=details.data;
 useEffect(()=>{if(!details.loading&&d&&restoreFocus.current){restoreFocus.current=false;heading.current?.focus();}},[details.loading,d]);
 useEffect(()=>{const attempt=noteAttempt.current;if(attempt&&d?.notes?.some((n:any)=>n.request_id===attempt.requestId)){noteAttempt.current=null;setNotePending(false);setMessage('');}},[d]);
 const sendNote=()=>{if(actionLock.current)return;const attempt=noteAttempt.current??{requestId:noteRequestId(),body:message};noteAttempt.current=attempt;setNotePending(true);void lockAction(()=>post('/api/ecu/handoffs/'+id+'/notes',attempt),'Сообщение сохранено',()=>{noteAttempt.current=null;setNotePending(false);setMessage('');});};
 const price=ecuDiagnosisKopecks(priceRub);
 const quote=d?.quotes?.find((q:any)=>q.id===quoteId);
 // A checkbox is consent to exactly one immutable quote revision AND price;
 // refreshing the list must never reuse consent for a changed amount.
 const confirmationKey=quote?quote.id+':'+quote.version+':'+quote.diagnosis_price:null;
 const agree=!!confirmationKey && agreedTo===confirmationKey;
 const ownQuote=d?.actor==='candidate'?d.quotes?.[0]:null;
 const owner=d?.actor==='owner' && !me?.owner_id;
 const canChat=d?.state==='selected'&&['owner','driver','expert','admin'].includes(d?.actor);
 const selectedQuote=d?.selectedQuoteId?d.quotes?.find((q:any)=>q.id===d.selectedQuoteId):null;
 const canReadNotes=canChat||(d?.state==='closed'&&d?.actor!=='candidate');
 return <main className="stack">
  <Back to={me?.performer?.kind==='ecu'?'work':'orders'} />
  <h1 ref={heading} tabIndex={-1}>Передача ЭБУ №{d?.number??'…'} · техническая цепочка</h1>
  {!d ? <div className="stack"><Loading error={details.error}/>
    {details.error&&<button type="button" className="btn ghost small"
      onClick={()=>{restoreFocus.current=true;void details.reload();}}>Повторить загрузку передачи ЭБУ</button>}
   </div> : <>
   <div className="card stack">
    <div className="between"><b>После заявки №{d.sourceNumber}</b>
      <span className="pill">{handoffState(d.state)}</span></div>
    <span className="note">{d.vehicle.brand} {d.vehicle.model??''} {d.vehicle.year??''}</span>
    {d.vehicle.vin && <span className="note">VIN: {d.vehicle.vin}</span>}
    <p>{d.summary}</p>
    <span className="note">{d.disclaimer}</span>
    {d.station && <span>Текущий адрес выбранной мастерской: <b>{d.station.public_name}</b> · {d.station.address}</span>}
    {d.selectedQuoteId&&d.actor!=='candidate'&&<section className="stack" aria-label="Согласованные условия">
      <b>Согласованная диагностика</b>
      {selectedQuote?<><strong>{rub(selectedQuote.diagnosis_price)} · версия {selectedQuote.version}</strong>
        <span>{selectedQuote.explanation}</span>
        {d.selectedAt&&<small className="note">Согласовано {fmtTime(d.selectedAt)}</small>}
      </>:<span className="note">Согласованное предложение не удалось получить. Не используйте другую цену вместо него.</span>}
      <span className="note">Это согласованная стоимость диагностики, не факт оплаты и не цена дальнейшего ремонта.</span>
    </section>}
   </div>
   {((d.history?.length??0)+(d.workshops?.length??0))>0 && <div className="card stack">
    <b>Общая хронология · консультация, мастер, эвакуатор, СТО</b>
    <span className="note">У каждого этапа свой исполнитель. От СТО передаются только публичные технические заметки, без закрытых переписок и финансов.</span>
    {[...(d.history??[]).map((v:any)=>({...v,kind:'order'})),
      ...(d.workshops??[]).map((v:any)=>({...v,kind:'sto'}))]
      .sort((a:any,b:any)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime())
      .map((item:any)=>item.kind==='sto'
       ? <div key={'sto-'+item.id} className="stack" style={{gap:4}}>
          <a href={'#/booking/'+item.id} className="note">СТО · запись №{item.number} · {workshopStatus(item.status)}</a>
          <b>{item.centerName}</b>
          <span className="note">{item.need}</span>
          {item.comment && <span className="note">{item.comment}</span>}
          {item.works?.length>0 && <span className="note">Что сделали: {item.works.join(', ')}</span>}
          {item.publicNotes?.map((n:any,i:number)=><span className="note" key={i}>
            Публичное заключение СТО: {n.text}</span>)}
          <small className="note">{fmtTime(item.createdAt)} {item.closedAt?'· закрыто '+fmtTime(item.closedAt):''}</small>
         </div>
       : <div key={'order-'+item.id} className="stack" style={{gap:4}}>
          <a href={'#/order/'+item.id} className="note">Заказ №{item.number} · {SERVICES[item.service]?.name??item.service} · {STATUS[item.status]?.name??item.status}</a>
          <b>{item.performerName}</b>
          {item.description && <span className="note">{item.description}</span>}
          {item.resultNote && <span className="note">Заключение: {item.resultNote}</span>}
          {item.consultHint?.note && <span className="note">Консультация: {item.consultHint.note}</span>}
          <small className="note">{fmtTime(item.createdAt)} {item.completedAt?'· завершено '+fmtTime(item.completedAt):''}</small>
         </div>)}
   </div>}
   {d.actor==='candidate' && d.state==='pending' && <div className="card stack">
    <b>{ownQuote?'Изменить предложение':'Предложить цену первичной диагностики'}</b>
    {ownQuote&&<div className="stack" role="status"><b>Отправлено: {rub(ownQuote.diagnosis_price)} · версия {ownQuote.version}</b><span>{ownQuote.explanation}</span><button type="button" className="btn ghost small" disabled={busy} onClick={()=>{setPriceRub(String(Number(ownQuote.diagnosis_price)/100));setExplanation(ownQuote.explanation);}}>Взять за основу</button></div>}
    <span className="note">Пока клиент не выбрал вас, VIN, личные контакты и чужие заключения закрыты. Укажите только стоимость диагностики, не полную цену ремонта.</span>
    <input className="field" inputMode="decimal" placeholder="Цена диагностики, ₽"
     value={priceRub} disabled={busy} onChange={e=>setPriceRub(e.target.value)}/>
    <textarea className="field" rows={3} maxLength={1000} disabled={busy} value={explanation}
     placeholder="Что включено в диагностику и условия передачи блока"
     onChange={e=>setExplanation(e.target.value)}/>
    <span className="note">Цена в рублях: например, 1 500,00. Пояснение — от 10 до 1000 символов: укажите проверки, условия и итог диагностики.</span>
    <button className="btn" disabled={busy||actionLock.current||price===null||explanation.trim().length<10}
     onClick={()=>void lockAction(()=>post('/api/ecu/handoffs/'+id+'/quote',
       {diagnosisPrice:price,explanation}),'Предложение отправлено',()=>{setPriceRub('');setExplanation('');})}>
     {ownQuote?'Сохранить новую цену':'Предложить диагностику'}</button>
   </div>}
   {owner && d.state==='pending' && <div className="card stack">
    <b>Предложения стационарных специалистов</b>
    <span className="note">Цена диагностики относится только к ней. Ремонт и перепрошивка обсуждаются отдельным согласованием. Без оплаты и автосписаний.</span>
    {d.quotes?.length ? d.quotes.map((q:any)=><label key={q.id} className="opt">
      <input type="radio" name="ecu-quote" checked={quoteId===q.id} disabled={busy} onChange={()=>{
       setQuoteId(q.id);setAgreedTo(null);
      }}/>
      <b>{q.public_name} · {rub(q.diagnosis_price)}</b>
      <small>{q.address}</small><small>{q.explanation} · версия {q.version}</small>
     </label>) : <span className="note">Специалисты ещё не прислали цены.</span>}
    {quote && <>
     <label className="agree"><input type="checkbox" checked={agree} disabled={busy}
      onChange={e=>setAgreedTo(e.target.checked?confirmationKey:null)} />
      Я подтверждаю цену диагностики {rub(quote.diagnosis_price)} по версии {quote.version} и разрешаю выбранному специалисту увидеть VIN и технические заключения этой цепочки. Другие специалисты доступа не получат. Дополнительный ремонт отдельно.</label>
     <button className="btn" disabled={busy||actionLock.current||!agree||!quote}
      onClick={()=>{setAgreedTo(null);void lockAction(()=>post('/api/ecu/handoffs/'+id+'/choose',
       {quoteId:quote.id,version:quote.version,price:quote.diagnosis_price,agree:true}),
       'Выбран специалист и подтверждена цена диагностики',
       ()=>{setQuoteId(null);});}}>
      Выбрать этого специалиста</button>
    </>}
   </div>}
   {owner && d.state!=='closed' && <EcuClose id={id} reason={closeReason} setReason={setCloseReason} onDone={()=>{restoreFocus.current=true;void details.reload();}} />}
   {canReadNotes && <div className="card stack">
    <b>{d.state==='closed'?'Итог и история технической передачи':'Техническая переписка по выбранной передаче'}</b>
    {d.state==='closed'&&<span className="note">Передача закрыта. Новые сообщения недоступны.</span>}
    {!d.notes?.length&&<span className="note">Записей пока нет.</span>}
    {d.notes?.map((m:any)=><div key={m.id} className="stack">
     <b>{m.author_name}</b><span>{m.body}</span><small className="note">{fmtTime(m.created_at)}</small>
    </div>)}
    {canChat&&<><textarea className="field" value={message} disabled={busy||notePending} maxLength={1500}
     placeholder="Информация о проверке, адрес и согласование передачи блока — без личных номеров"
     onChange={e=>setMessage(e.target.value)} />
    {notePending&&<span className="note" role="status">Проверяем результат отправки. Повтор той же попытки не создаст новую запись.</span>}
    <button className="btn ghost small" disabled={busy||actionLock.current||message.trim().length<2}
     onClick={sendNote}>
     {notePending?'Повторить ту же попытку':'Отправить сообщение'}</button></>}
   </div>}
  </>}
 </main>;
}

function EcuClose({id,onDone,reason,setReason}:{id:string;onDone:()=>void;reason:string;setReason:(value:string)=>void}){
 const {busy,run}=useAction();
 const lock=useRef(false);
 return <div className="card stack">
  <b>Закрыть техническую передачу</b>
  <span className="note">Закрытие завершает только техническую передачу. Не меняет суммы, оплаты или статусы предыдущих заказов.</span>
  <textarea className="field" rows={2} maxLength={1000} disabled={busy} value={reason}
   onChange={e=>setReason(e.target.value)}
   placeholder="Чем закончилась диагностика или почему закрываете передачу"/>
  <button className="btn ghost small" disabled={busy||lock.current||reason.trim().length<10}
   onClick={async()=>{
    if(lock.current)return;lock.current=true;
    try{
     const r=await run(()=>post('/api/ecu/handoffs/'+id+'/close',{reason}),'Передача закрыта');
     if(r)onDone();
    }finally{lock.current=false;}
   }}>Закрыть передачу с итоговым комментарием</button>
 </div>;
}

export function EcuAdminStations(){
 const {me}=useMe();
 return <EcuAdminStationsInner key={me?.id??'guest'} />;
}
function EcuAdminStationsInner(){
 const {me}=useMe();
 const rows=usePrivateRead<any[]>(()=>me?get('/api/admin/ecu/stations'):Promise.resolve([]),
  (me?.id??'guest')+':admin-ecu-stations');
 const {busy,run}=useAction();
 const lock=useRef(false);
 return <div className="stack">
  <div className="card stack"><b>Проверка стационарных точек ЭБУ</b>
   <span className="note">Проверяйте документы исполнителя и публичный адрес мастерской. Это не выездная услуга и не тариф по километрам.</span></div>
  {!rows.data ? <div className="stack"><Loading error={rows.error}/>
    {rows.error&&<button type="button" className="btn ghost small"
      onClick={()=>void rows.reload()}>Повторить загрузку проверок ЭБУ</button>}
   </div> : rows.data.length
   ? rows.data.map((s:any)=><div key={s.performer_id} className="card stack">
     <b>{s.public_name} · {s.name??'Специалист'}</b>
     <span className="note">{s.address}</span>
     <span className="note">Документы: {s.verification} · адрес: {s.approved_at?'подтверждён':'на проверке'}</span>
     <div className="row">
      <button className="btn small" disabled={busy||lock.current||s.verification!=='approved'} onClick={async()=>{
       if(lock.current)return;lock.current=true;
       try{
        if(await run(()=>post('/api/admin/ecu/stations/'+s.performer_id+'/verify',{approved:true}),
         'Адрес подтверждён'))void rows.reload();
       }finally{lock.current=false;}
      }}>Подтвердить адрес</button>
      <button className="btn ghost small" disabled={busy||lock.current} onClick={async()=>{
       if(lock.current)return;lock.current=true;
       try{
        if(await run(()=>post('/api/admin/ecu/stations/'+s.performer_id+'/verify',{approved:false}),
         'Публикация точки приостановлена'))void rows.reload();
       }finally{lock.current=false;}
      }}>Снять одобрение</button>
     </div>
    </div>) : <div className="empty">Заявок на подтверждение адреса ЭБУ нет</div>}
 </div>;
}
