import {useLayoutEffect,useRef,useState} from 'react';
import {ApiError,getToken} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {reportApi as api} from './fleetDriverReportApi.ts';
import {actionsFor,actionCommand,submitCommand,makeReportRequest,localDateTime,uncertainWrite,
  statusLabels,urgencyLabels,actionLabels,type ReportRole,type ReportFilter,type Report,type ActionKind,
  type SubmitForm,type Pending,type Command,type Capabilities} from './fleetDriverReportModel.ts';

import {FleetReportAttentionPanel} from './FleetReportAttentionPanel.tsx';

const authEvents=['traksos-auth-external-change','traksos-auth-expired'];
const date=(v:string)=>new Date(v).toLocaleString('ru-RU');
const message=(e:unknown)=>e instanceof Error?e.message:'Не удалось выполнить операцию';
type Edit={item:Report;kind:ActionKind}|{item:null;kind:'submit'};

export function FleetDriverReportPanel({accountId,organizationId,vehicleId,expectedRole,enabled=false}:{
  accountId:string;organizationId:string;vehicleId:string;expectedRole:ReportRole;enabled?:boolean;
}){
  if(!enabled)return null;
  return <Session key={JSON.stringify([accountId,organizationId,vehicleId,expectedRole])}
    org={organizationId} vehicle={vehicleId} expectedRole={expectedRole}/>;
}
function Session({org,vehicle,expectedRole}:{org:string;vehicle:string;expectedRole:ReportRole}){
  const [token]=useState(getToken),[revoked,setRevoked]=useState(false);
  useLayoutEffect(()=>{
    const invalidate=()=>setRevoked(true);
    for(const event of authEvents)window.addEventListener(event,invalidate);
    return()=>{for(const event of authEvents)window.removeEventListener(event,invalidate)};
  },[]);
  if(revoked||!token||getToken()!==token)return null;
  return <Workspace org={org} vehicle={vehicle} expectedRole={expectedRole} token={token}/>;
}
function Workspace({org,vehicle,expectedRole,token}:{org:string;vehicle:string;expectedRole:ReportRole;token:string}){
  const [filter,setFilter]=useState<ReportFilter>('all'),[after,setAfter]=useState<string|null>(null);
  const [edit,setEdit]=useState<Edit|null>(null),[history,setHistory]=useState<string|null>(null);
  const [feedback,setFeedback]=useState('');
  const read=usePrivateRead(()=>api.list(org,vehicle,filter,after),JSON.stringify([org,vehicle,filter,after]));
  const valid=read.data?.capabilities.role===expectedRole;
  const refresh=()=>{setHistory(null);setEdit(null);void read.reload()};
  return <section className="card stack">
    <h3>{expectedRole==='driver'?'Мои сообщения о неисправностях':'Сообщения водителей'}</h3>
    <p className="note">Внутреннее сообщение не является SOS, заявкой на ремонт или подтверждением безопасности ТС.
      При опасности не ждите ответа в этом разделе; используйте экстренную связь.</p>
    {feedback&&<p role="status">{feedback}</p>}
    {read.loading?<p role="status">Проверяем доступ…</p>:read.error?
      <div role="alert" className="stack"><p>{read.error}</p>
        <button className="btn ghost" type="button" onClick={refresh}>Повторить загрузку</button></div>:
      !valid?<p role="alert">Роль или разрешение изменились. Откройте актуальный кабинет.</p>:
      read.data&&<>
        {!edit&&expectedRole!=='driver'&&<FleetReportAttentionPanel
          org={org} vehicle={vehicle} refreshKey={JSON.stringify([filter,after,read.data.items.map(x=>[x.id,x.revision])])}
          select={status=>{setHistory(null);setAfter(null);setFilter(status)}}/>}
        {!edit&&<div className="stack">
          <label className="stack"><span>Состояние сообщения</span><select className="field" value={filter}
            onChange={e=>{setHistory(null);setAfter(null);setFilter(e.target.value as ReportFilter)}}>
            <option value="all">Все сообщения</option>
            {Object.entries(statusLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select></label>
          {expectedRole==='driver'&&read.data.capabilities.canSubmit&&
            <button type="button" className="btn" onClick={()=>{setHistory(null);setEdit({item:null,kind:'submit'});setFeedback('')}}>Сообщить о неисправности</button>}
          <button type="button" className="btn ghost" onClick={refresh}>Обновить список</button>
          {!read.data.items.length&&<p>Нет доступных сообщений по выбранному фильтру.</p>}
          {read.data.items.map(item=><ReportCard key={item.id} item={item} capabilities={read.data!.capabilities}
            choose={kind=>{setHistory(null);setFeedback('');setEdit({item,kind})}}
            openHistory={()=>setHistory(item.id)}/>)}
          {after&&<button type="button" className="btn ghost" onClick={()=>{setHistory(null);setAfter(null)}}>К первой странице</button>}
          {read.data.nextAfter&&<button type="button" className="btn ghost"
            onClick={()=>{setHistory(null);setAfter(read.data!.nextAfter)}}>Следующая страница</button>}
        </div>}
        {history&&read.data.capabilities.canReadHistory&&expectedRole==='owner'&&
          <OwnerHistory key={history} org={org} vehicle={vehicle} reportId={history} close={()=>setHistory(null)}/>}
        {edit&&<Editor key={edit.item?.id+':'+edit.kind} org={org} vehicle={vehicle} token={token} edit={edit}
          close={()=>setEdit(null)} stale={()=>{setFeedback('Состояние изменилось. Список обновлён.');refresh()}}
          saved={()=>{setFeedback('Изменение принято сервером.');setEdit(null);setHistory(null);setAfter(null);void read.reload()}}/>}
      </>}
  </section>;
}
function ReportCard({item,capabilities,choose,openHistory}:{
  item:Report;capabilities:Capabilities;choose:(a:ActionKind)=>void;openHistory:()=>void;
}){
  return <article className="card stack">
    <strong>{item.component}</strong>
    <p>{statusLabels[item.status]} · редакция {item.revision}</p>
    <p>{urgencyLabels[item.reportedUrgency]} · {date(item.observedAt)}</p>
    <p>Пробег: {item.odometerKm===null?'Не указан':item.odometerKm.toLocaleString('ru-RU')+' км'}</p>
    <p>{item.symptoms}</p>
    {item.recommendation&&<p>Рекомендация механика: {item.recommendation}</p>}
    {actionsFor(item,capabilities).map(kind=><button type="button" className="btn ghost" key={kind}
      onClick={()=>choose(kind)}>{actionLabels[kind]}</button>)}
    {capabilities.role==='owner'&&capabilities.canReadHistory&&
      <button type="button" className="btn ghost" onClick={openHistory}>История решений</button>}
  </article>;
}
function Editor({org,vehicle,token,edit,close,stale,saved}:{
  org:string;vehicle:string;token:string;edit:Edit;close:()=>void;stale:()=>void;saved:()=>void;
}){
  const [form,setForm]=useState<SubmitForm>(()=>({component:'',symptoms:'',
    observedLocal:localDateTime(new Date().toISOString()),odometer:'',urgency:'routine'}));
  const [note,setNote]=useState(''),[pending,setPending]=useState<Pending|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),active=useRef(true);
  useLayoutEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
  const live=()=>active.current&&getToken()===token;
  async function send(request:Pending){
    if(lock.current||!live())return;
    lock.current=true;setBusy(true);setPending(request);setError('');
    try{
      const result=await api.write(org,vehicle,request);
      if(!live())return;
      // Do not treat a successful HTTP status with a missing JSON body as ACK.
      if(!result?.item?.id||!Number.isInteger(result.item.revision))throw Error('Сервер не подтвердил результат');
      setPending(null);saved();
    }catch(e){
      if(!live())return;
      setError(message(e));
      const status=e instanceof ApiError?e.status:undefined;
      if(!uncertainWrite(status)){
        setPending(null);
        if(status===403||status===404||status===409)stale();
      }
    }finally{lock.current=false;if(live())setBusy(false)}
  }
  function submit(){
    if(lock.current||pending||!live())return;
    try{
      const command:Command=edit.kind==='submit'?submitCommand(form):actionCommand(edit.kind,note);
      void send(makeReportRequest(globalThis.crypto.randomUUID(),edit.item,command));
    }catch(e){setError(message(e))}
  }
  return <form className="card stack" onSubmit={e=>{e.preventDefault();submit()}}>
    <h4>{edit.kind==='submit'?'Новое сообщение':actionLabels[edit.kind]}</h4>
    <fieldset disabled={busy||!!pending} className="stack" style={{border:0,padding:0,minWidth:0}}>
      {edit.kind==='submit'?<>
        <label className="stack"><span>Узел / компонент</span><input className="field" required maxLength={160}
          value={form.component} onChange={e=>setForm({...form,component:e.target.value})}/></label>
        <label className="stack"><span>Что обнаружено</span><textarea className="field" required maxLength={2000}
          value={form.symptoms} onChange={e=>setForm({...form,symptoms:e.target.value})}/></label>
        <label className="stack"><span>Дата и время (местное время устройства)</span><input className="field" type="datetime-local"
          required value={form.observedLocal} onChange={e=>setForm({...form,observedLocal:e.target.value})}/></label>
        <label className="stack"><span>Пробег, км (если известен)</span><input className="field" inputMode="numeric"
          value={form.odometer} onChange={e=>setForm({...form,odometer:e.target.value})}/></label>
        <label className="stack"><span>Срочность по вашей оценке</span><select className="field" value={form.urgency}
          onChange={e=>setForm({...form,urgency:e.target.value as SubmitForm['urgency']})}>
          {Object.entries(urgencyLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
        </select></label>
        {form.urgency==='urgent'&&<p role="alert">Срочное сообщение не гарантирует немедленный ответ. При опасности используйте экстренную связь.</p>}
      </>:<>
        <p>{edit.item.component} · {statusLabels[edit.item.status]} · редакция {edit.item.revision}</p>
        {edit.kind!=='acknowledge'&&<label className="stack"><span>{edit.kind==='recommend'?'Техническая рекомендация':'Основание решения'}</span>
          <textarea className="field" required maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/></label>}
        {edit.kind==='resolve'&&<p className="note">Закрывается рассмотрение сообщения, а не подтверждается устранение неисправности.</p>}
      </>}
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    {pending&&<p role="status">Результат не подтверждён. Повтор использует тот же запрос.</p>}
    {pending&&!busy&&<button type="button" className="btn" onClick={()=>void send(pending)}>Повторить тот же запрос</button>}
    {!pending&&<button className="btn" type="submit" disabled={busy}>{busy?'Отправляем…':'Подтвердить'}</button>}
    <button className="btn ghost" type="button" disabled={busy||!!pending} onClick={close}>Закрыть форму</button>
    {pending&&!busy&&<p className="note">Не отправляйте новое сообщение до выяснения результата.</p>}
  </form>;
}
function OwnerHistory({org,vehicle,reportId,close}:{org:string;vehicle:string;reportId:string;close:()=>void}){
  const [before,setBefore]=useState<number|null>(null);
  const read=usePrivateRead(()=>api.history(org,vehicle,reportId,before),JSON.stringify([org,vehicle,reportId,before]));
  return <section className="card stack">
    <h4>История решений</h4>
    <button type="button" className="btn ghost" onClick={close}>Закрыть историю</button>
    {read.loading?<p role="status">Загружаем…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      {read.data.items.map(item=><article className="card stack" key={item.revision}>
        <strong>Редакция {item.revision} · {statusLabels[item.status]}</strong>
        <p>{date(item.changedAt)}</p>
        {item.eventNote&&<p>{item.eventNote}</p>}
        {item.recommendation&&item.recommendation!==item.eventNote&&<p>Рекомендация: {item.recommendation}</p>}
      </article>)}
      {before!==null&&<button type="button" className="btn ghost" onClick={()=>setBefore(null)}>К актуальной редакции</button>}
      {read.data.nextBefore!==null&&<button type="button" className="btn ghost"
        onClick={()=>setBefore(read.data!.nextBefore)}>Ранние редакции</button>}
    </>}
  </section>;
}
