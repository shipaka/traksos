import {useEffect,useRef,useState} from 'react';
import {ApiError,get,getToken,post} from '../api.ts';
import {actionRequest,actionText,emptyEstimate,estimateAmounts,requestKey,type EstimateAction,type EstimateDraft} from './stoRepairRevisionActions.ts';
import {useMe} from '../ui.tsx';
import {sameRepairRevision,reportIsCurrent,repairDraftErrors,repairDraftFromRevision,repairTime,submittedRepairMatches} from './stoRepairRevisionPresentation20261209.ts';

type Side='station'|'customer';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const revisionLabels={
  sent:'Ожидает согласования',accepted:'Смета согласована',rejected:'Смета отклонена',
  withdrawn:'Смета отозвана',superseded:'Заменена новой сметой',
};
const finalLabels={
  no_revision:'Смета ещё не отправлена',estimate_not_accepted:'Текущая смета не согласована',
  not_ready:'Работы ещё не подтверждены как готовые',work_details_missing:'Не указан перечень готовых работ',
  participants_changed:'Требуется проверка полномочий участников',awaiting_station_report:'Ожидается итоговый отчёт СТО',
  report_changed:'Работы или условия подтверждения изменились',awaiting_customer_approval:'Ожидается итоговое согласование клиентом',
  approval_changed:'Требуется проверка подтверждения клиента',approved:'Итоговые работы согласованы',
};
type RevisionState=keyof typeof revisionLabels;
type FinalState=keyof typeof finalLabels;
function object(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid response');
  return v as Record<string,unknown>;
}
function int(v:unknown,min=0):number{
  if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min)throw Error('invalid response');
  return v;
}
function date(v:unknown):string{
  if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw Error('invalid response');
  return v;
}
function labelKey<T extends object>(v:unknown,labels:T):keyof T{
  if(typeof v!=='string'||!Object.prototype.hasOwnProperty.call(labels,v))throw Error('invalid response');
  return v as keyof T;
}
function revision(v:unknown,id:string){
  const x=object(v),a=object(x.amounts),t=object(x.totals);
  if(x.orderId!==id)throw Error('wrong booking');
  const work=int(a.work),parts=int(a.parts),workDiscount=int(a.workDiscount),partsDiscount=int(a.partsDiscount);
  const netWork=int(t.work),netParts=int(t.parts),total=int(t.total);
  if(workDiscount>work||partsDiscount>parts||netWork!==work-workDiscount||
     netParts!==parts-partsDiscount||netWork+netParts!==total)throw Error('invalid amounts');
  if(x.reason!==null&&(typeof x.reason!=='string'||x.reason.length>500))throw Error('invalid reason');
  const status=labelKey(x.status,revisionLabels);
  const decidedAt=x.decidedAt===null?null:date(x.decidedAt);
  if((status==='sent')!==(decidedAt===null))throw Error('invalid decision');
  return {version:int(x.version,1),status,work,parts,workDiscount,partsDiscount,netWork,netParts,total,
    reason:x.reason as string|null,submittedAt:date(x.submittedAt),decidedAt};
}
type Revision=ReturnType<typeof revision>;
function workSnapshot(v:unknown){
  const x=object(v);
  if(!Array.isArray(x.works)||!x.works.length||x.works.some(w=>typeof w!=='string'))throw Error('invalid works');
  return {readyAt:date(x.readyAt),works:x.works as string[]};
}
function current(v:unknown,id:string){
  const x=object(v),finalState=labelKey(x.finalState,finalLabels);
  if(typeof x.bookingStatus!=='string'||!x.bookingStatus)throw Error('invalid status');
  const r=x.revision===null?null:revision(x.revision,id);
  const currentWork=x.currentWork===null?null:{...workSnapshot(x.currentWork),generation:int(object(x.currentWork).generation)};
  let report:null|ReturnType<typeof workSnapshot>&{reportedAt:string;matchesCurrentWork:boolean}=null;
  if(x.recordedReport!==null){
    const y=object(x.recordedReport);
    if(typeof y.matchesCurrentWork!=='boolean')throw Error('invalid report');
    report={...workSnapshot(y),reportedAt:date(y.reportedAt),matchesCurrentWork:y.matchesCurrentWork};
  }
  const approval=x.recordedApprovalAt===null?null:date(x.recordedApprovalAt);
  if((r===null)!==(finalState==='no_revision')||(!r&&(currentWork||report||approval))||
    (approval&&!report)||(finalState==='approved'&&(!approval||!report?.matchesCurrentWork||!currentWork||
      r?.status!=='accepted'||x.bookingStatus!=='ready')))throw Error('inconsistent state');
  return {revision:r,finalState,bookingStatus:x.bookingStatus,currentWork,report,approval};
}
type Current=ReturnType<typeof current>;
function history(v:unknown,id:string,before?:number){
  const x=object(v);
  if(!Array.isArray(x.items)||x.items.length>50)throw Error('invalid history');
  const items=x.items.map(r=>revision(r,id));
  const next=x.nextBefore===null?null:int(x.nextBefore,1);
  if(items.some((r,i)=>(i>0&&r.version>=items[i-1].version)||(before!==undefined&&r.version>=before))||
     (next!==null&&(!items.length||next!==items[items.length-1].version)))throw Error('invalid history cursor');
  return {items,next};
}
type History=ReturnType<typeof history>;
function rub(n:number){
  const whole=Math.floor(n/100),fraction=String(n-whole*100).padStart(2,'0');
  return whole.toLocaleString('ru-RU')+','+fraction+' ₽';
}
const time=repairTime;
function Breakdown({r}:{r:Revision}){
  return <dl className="kv">
    <dt>Работы</dt><dd>{rub(r.work)}</dd>
    <dt>Скидка на работы</dt><dd>{rub(r.workDiscount)}</dd>
    <dt>Запчасти</dt><dd>{rub(r.parts)}</dd>
    <dt>Скидка на запчасти</dt><dd>{rub(r.partsDiscount)}</dd>
    <dt>Итого по смете</dt><dd><b>{rub(r.total)}</b></dd>
  </dl>;
}
/** Mount on the authorized booking detail only after coordinated feature
 * activation. Versioned consent is separate from invoice or payment. */
export function StoRepairRevisionPanel({bookingId}:{bookingId:string}){
  const {me,mode}=useMe(),token=getToken();
  const side:Side|null=mode==='service'&&me?.roles.includes('service')?'station':
    mode==='client'&&me?.roles.includes('client')&&!me.owner_id?'customer':null;
  if(!me||!token||!side||!uuid.test(bookingId))return null;
  return <ForBooking key={me.id+':'+token+':'+side+':'+bookingId} token={token} side={side} id={bookingId}/>;
}
function ForBooking({token,side,id}:{token:string;side:Side;id:string}){
  const [snapshot,setSnapshot]=useState<Current|null>(null);
  const [versions,setVersions]=useState<History|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [draft,setDraft]=useState<EstimateDraft>(emptyEstimate);
  const [confirm,setConfirm]=useState<EstimateAction|null>(null);
  const [pending,setPending]=useState<EstimateAction|null>(null);
  const [attemptedRead,setAttemptedRead]=useState(false);
  const confirmHeading=useRef<HTMLElement>(null),confirmOrigin=useRef<HTMLElement|null>(null);
  const formHeading=useRef<HTMLElement>(null),focusDraft=useRef(false);
  const [validated,setValidated]=useState(false);
  useEffect(()=>{if(confirm)confirmHeading.current?.focus();},[confirm]);
  useEffect(()=>{if(focusDraft.current){focusDraft.current=false;formHeading.current?.focus();}});
  function openConfirm(a:EstimateAction){confirmOrigin.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setConfirm(a);}
  function closeConfirm(){setConfirm(null);requestAnimationFrame(()=>confirmOrigin.current?.focus());}
  const active=useRef(true),running=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const valid=()=>active.current&&getToken()===token;
  const path='/api/sto-repair-revisions/'+id+'/'+side;
  async function readCurrent(){
    const s=current(await get<unknown>(path+'/current'),id);
    if(!valid())return;
    const h=history(await get<unknown>(path+'/history'),id);
    if(!valid())return;
    const first=h.items[0];
    if((s.revision===null)!==(!first)||s.revision&&first&&!sameRepairRevision(s.revision,first))
      throw Error('snapshot changed');
    setSnapshot(s);setVersions(h);return s;
  }
  async function load(before?:number){
    if(running.current||!valid()||(pending&&before!==undefined))return;
    running.current=true;setBusy(true);setAttemptedRead(true);setError('');setNotice('');setConfirm(null);
    try{
      if(before===undefined){
        setSnapshot(null);setVersions(null);
        const fresh=await readCurrent();
        if(pending&&valid()&&fresh)setNotice('Текущее состояние перечитано. Оно не подтверждает идентификатор предыдущего запроса; не создавайте новый запрос. Разрешён только точный повтор.');
      }else{
        const h=history(await get<unknown>(path+'/history?beforeVersion='+before),id,before);
        if(valid())setVersions(old=>old&&old.next===before?{items:[...old.items,...h.items],next:h.next}:old);
      }
    }catch{if(valid()){setSnapshot(null);setVersions(null);setError('Не удалось получить актуальную смету. Обновите данные.');}}
    finally{running.current=false;if(valid())setBusy(false);}
  }
  function prepareSubmission(){
    if(!snapshot||busy||pending||confirm)return;
    setValidated(true);
    try{
      const amounts=estimateAmounts(draft),reason=draft.reason.trim();
      if(reason.length>500)throw Error('reason');
      setError('');openConfirm({kind:'submit',expectedVersion:snapshot.revision?.version??0,amounts,requestKey:requestKey(),reason});
    }catch{setError('Введите суммы в рублях с точностью до копеек. Скидка не может превышать стоимость.');}
  }
  async function send(a:EstimateAction){
    if(running.current||!valid())return;
    running.current=true;setBusy(true);setError('');setNotice('');setPending(a);setConfirm(null);
    try{
      const req=actionRequest(a),raw=object(await post<unknown>(path+req.suffix,req.body));
      const r=revision(a.kind==='report'||a.kind==='approve'?raw.revision:raw,id);
      if(a.kind==='submit'){
        if(!submittedRepairMatches(r,a))throw Error('unexpected response');
      }else{
        if(r.version!==a.version)throw Error('unexpected version');
        if(a.kind==='report'&&(raw.reported!==true||r.status!=='accepted'||raw.generation!==a.generation)||
           a.kind==='approve'&&(raw.approved!==true||r.status!=='accepted'||raw.generation!==a.generation)||
           a.kind==='accept'&&r.status!=='accepted'||a.kind==='reject'&&r.status!=='rejected'||
           a.kind==='withdraw'&&r.status!=='withdrawn')throw Error('unexpected response');
      }
      if(!valid())return;
      setPending(null);setDraft(emptyEstimate());setSnapshot(null);setVersions(null);
      setNotice('Действие подтверждено сервером.');
      try{
        const fresh=await readCurrent();
        if(valid()&&fresh&&(!fresh.revision||!sameRepairRevision(fresh.revision,r)||
          ((a.kind==='report'||a.kind==='approve')&&(!reportIsCurrent(fresh.currentWork,fresh.report)||fresh.currentWork?.generation!==a.generation||
            (a.kind==='approve'&&fresh.finalState!=='approved')||(a.kind==='report'&&!['awaiting_customer_approval','approved'].includes(fresh.finalState)))))){
          setSnapshot(null);setVersions(null);setError('Ответ об операции подтверждён, но контрольный снимок отличается. Повторите только чтение сметы.');
        }
      }catch{if(valid())setError('Действие подтверждено, но смета не обновилась. Обновите данные.');}
    }catch(e){
      if(!valid())return;
      if(e instanceof ApiError&&[400,401,403,404,409].includes(e.status)&&e.code!=='session_changed'){
        setPending(null);setSnapshot(null);setVersions(null);
        setError('Запрос отклонён. Обновите смету перед новой попыткой.');
      }else{
        setError('Результат запроса неизвестен. Повторите именно этот запрос, не создавая новый.');
      }
    }finally{running.current=false;if(valid())setBusy(false);}
  }
  const disabled=busy||!!pending||!!confirm;
  const open=!!snapshot&&['arrived','diagnostics','in_work','waiting_part','agreeing','ready'].includes(snapshot.bookingStatus);
  const latest=snapshot?.revision;
  const draftErrors=repairDraftErrors(draft);
  let preview:number|null=null;try{const a=estimateAmounts(draft);preview=a.work-a.workDiscount+a.parts-a.partsDiscount;}catch{}
  const fields:[Exclude<keyof EstimateDraft,'reason'>,string][]=[['work','Работы, ₽'],['parts','Запчасти, ₽'],['workDiscount','Скидка на работы, ₽'],['partsDiscount','Скидка на запчасти, ₽']];
  return <section className="stack" aria-label="Согласование сметы СТО">
    <div className="card stack">
      <b>Смета и согласование ремонта</b>
      <p className="note">Смета не является счётом или подтверждением оплаты. Суммы не включают расчёт сбора платформы.</p>
      {!attemptedRead&&!snapshot&&<p className="note">Смета ещё не загружалась. Начните с чтения.</p>}
      <button type="button" className="btn" disabled={busy||!!confirm} onClick={()=>void load()}>{pending?'Проверить состояние без повтора':'Обновить смету'}</button>
      {busy&&<span role="status">Загрузка…</span>}
      {error&&<span role="alert">{error}</span>}
      {notice&&<span role="status">{notice}</span>}
      {pending&&<><p className="note">Исход предыдущего запроса не подтверждён. Сначала перечитайте состояние; точный повтор не создаёт новый ключ.</p><button type="button" className="btn" disabled={busy} onClick={()=>void send(pending)}>Повторить тот же запрос</button></>}
    </div>
    {snapshot&&<div className="card stack">
      <b>{finalLabels[snapshot.finalState as FinalState]}</b>
      {snapshot.revision&&<>
        <span className="note">Версия {snapshot.revision.version} · {revisionLabels[snapshot.revision.status as RevisionState]}</span>
        <Breakdown r={snapshot.revision}/>
        {snapshot.revision.reason&&<p>{snapshot.revision.reason}</p>}
      </>}
      {snapshot.currentWork&&<div><b>Текущие работы</b><p className="note">Готовность зафиксирована: {time(snapshot.currentWork.readyAt)}</p><ul>{snapshot.currentWork.works.map((w,i)=><li key={i}>{w}</li>)}</ul></div>}
      {snapshot.report&&<div><b>Зафиксированный отчёт СТО</b><span className="note">{time(snapshot.report.reportedAt)} · {snapshot.report.matchesCurrentWork?'Перечень совпадает':'Перечень изменился'}</span>
        <ul>{snapshot.report.works.map((w,i)=><li key={i}>{w}</li>)}</ul></div>}
      {snapshot.approval&&<p className="note">Подтверждение в истории: {time(snapshot.approval)}. {snapshot.finalState!=='approved'?'Не подтверждает актуальную смету.':''}</p>}
    </div>}
    {open&&side==='station'&&<form className="card stack" onSubmit={e=>{e.preventDefault();prepareSubmission();}}>
      <b ref={formHeading} tabIndex={-1}>Новая версия сметы</b>
      <p className="note">Новая версия требует отдельного согласования клиента.</p>
      {latest&&<button type="button" className="btn ghost small" disabled={disabled} onClick={()=>{if(JSON.stringify(draft)!==JSON.stringify(emptyEstimate())&&!window.confirm('Заменить текущий черновик суммами версии '+latest.version+'?'))return;setDraft(repairDraftFromRevision(latest));setValidated(false);focusDraft.current=true;}}>Создать черновик на основе версии {latest.version}</button>}
      {fields.map(([key,label])=><label className="stack" key={key}>{label}<input className="field" inputMode="decimal" maxLength={17} disabled={disabled}
        aria-invalid={(validated||!!draft[key])&&!!draftErrors[key]} aria-describedby={'sto-estimate-hint-'+key}
        value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/><span id={'sto-estimate-hint-'+key} className={(validated||!!draft[key])&&draftErrors[key]?'err':'note'}>{(validated||!!draft[key])&&draftErrors[key]?draftErrors[key]:'Рубли, до двух знаков после запятой.'}</span></label>)}
      <label className="stack">Причина изменения<textarea className="field" maxLength={500} disabled={disabled} value={draft.reason} onChange={e=>setDraft({...draft,reason:e.target.value})}/></label>
      {preview!==null&&<p role="status" className="note">Предварительный итог черновика: {rub(preview)}.{latest?' Текущая версия: '+rub(latest.total)+'. Разница: '+rub(Math.abs(preview-latest.total))+(preview<latest.total?' меньше.':preview>latest.total?' больше.':' без изменения итога.'):''}</p>}
      <button type="submit" className="btn" disabled={disabled}>Подготовить отправку сметы</button>
    </form>}
    {open&&latest?.status==='sent'&&<div className="card stack">
      {side==='station'?<button type="button" className="btn" disabled={disabled} onClick={()=>openConfirm({kind:'withdraw',version:latest.version})}>Отозвать смету</button>:<>
        <button type="button" className="btn" disabled={disabled} onClick={()=>openConfirm({kind:'accept',version:latest.version})}>Принять смету</button>
        <button type="button" className="btn ghost" disabled={disabled} onClick={()=>openConfirm({kind:'reject',version:latest.version})}>Отклонить смету</button></>}
    </div>}
    {latest&&side==='station'&&snapshot?.finalState==='awaiting_station_report'&&snapshot.currentWork&&<button type="button" className="btn" disabled={disabled}
      onClick={()=>openConfirm({kind:'report',version:latest.version,generation:snapshot.currentWork!.generation})}>Подтвердить выполненные работы</button>}
    {latest&&side==='customer'&&snapshot?.finalState==='awaiting_customer_approval'&&<>{snapshot.currentWork&&latest.status==='accepted'&&snapshot.bookingStatus==='ready'&&reportIsCurrent(snapshot.currentWork,snapshot.report)?<button type="button" className="btn" disabled={disabled}
      onClick={()=>openConfirm({kind:'approve',version:latest.version,generation:snapshot.currentWork!.generation})}>Окончательно согласовать работы</button>:<p role="alert" className="note">Актуальный отчёт СТО не подтверждён. Обновите смету; итоговое согласие недоступно.</p>}</>}
    {confirm&&<div className="card stack" role="group" aria-labelledby="sto-revision-confirm-title">
      <b ref={confirmHeading} id="sto-revision-confirm-title" tabIndex={-1}>{actionText[confirm.kind]}?</b>
      <span>Версия {confirm.kind==='submit'?confirm.expectedVersion+1:confirm.version}</span>
      <b>{rub(confirm.kind==='submit'?confirm.amounts.work-confirm.amounts.workDiscount+confirm.amounts.parts-confirm.amounts.partsDiscount:latest!.total)}</b>
      {confirm.kind==='submit'&&<p className="note">Работы: {rub(confirm.amounts.work)} · скидка {rub(confirm.amounts.workDiscount)}. Запчасти: {rub(confirm.amounts.parts)} · скидка {rub(confirm.amounts.partsDiscount)}.</p>}
      {confirm.kind==='submit'&&confirm.reason&&<p>{confirm.reason}</p>}
      {confirm.kind!=='submit'&&latest&&<><Breakdown r={latest}/>{latest.reason&&<p>Основание: {latest.reason}</p>}</>}
      {confirm.kind==='reject'&&<p className="note">Эта версия будет отклонена. Если требуются уточнения, обсудите их со СТО в карточке записи перед новым согласованием.</p>}
      {(confirm.kind==='report'||confirm.kind==='approve')&&<ul>{(confirm.kind==='report'?snapshot?.currentWork?.works:snapshot?.report?.works)?.map((w,i)=><li key={i}>{w}</li>)}</ul>}
      <p className="note">Действие не выставляет счёт и не подтверждает оплату.</p>
      <button type="button" className="btn" disabled={busy} onClick={()=>void send(confirm)}>Подтвердить действие</button>
      <button type="button" className="btn ghost" disabled={busy} onClick={closeConfirm}>Отмена</button>
    </div>}
    {versions&&<div className="card stack"><b>История смет</b><span className="note">Загружено версий: {versions.items.length}{versions.next===null?' · все доступные версии':''}</span>
      {!versions.items.length&&<span className="note">История пока пуста.</span>}
      {versions.items.map(r=><details key={r.version}><summary>Версия {r.version} · {revisionLabels[r.status]} · {rub(r.total)}</summary>
        <span className="note">Отправлено: {time(r.submittedAt)}{r.decidedAt?' · Решение принято: '+time(r.decidedAt):''}</span><Breakdown r={r}/>{r.reason&&<p>{r.reason}</p>}</details>)}
      {versions.next!==null&&<button type="button" className="btn" disabled={disabled} onClick={()=>void load(versions.next!)}>Ещё версии</button>}
    </div>}
  </section>;
}
