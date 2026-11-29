import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';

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
  const currentWork=x.currentWork===null?null:workSnapshot(x.currentWork);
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
const time=(s:string)=>new Date(s).toLocaleString('ru-RU');
function Breakdown({r}:{r:Revision}){
  return <dl className="kv">
    <dt>Работы</dt><dd>{rub(r.work)}</dd>
    <dt>Скидка на работы</dt><dd>{rub(r.workDiscount)}</dd>
    <dt>Запчасти</dt><dd>{rub(r.parts)}</dd>
    <dt>Скидка на запчасти</dt><dd>{rub(r.partsDiscount)}</dd>
    <dt>Итого по смете</dt><dd><b>{rub(r.total)}</b></dd>
  </dl>;
}
/** Mount on the authorized booking detail only after the server feature
 * is enabled. This view is deliberately read-only, not an invoice panel. */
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
  const active=useRef(true),running=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const valid=()=>active.current&&getToken()===token;
  const path='/api/sto-repair-revisions/'+id+'/'+side;
  async function load(before?:number){
    if(running.current||!valid())return;
    running.current=true;setBusy(true);setError('');
    try{
      if(before===undefined){
        setSnapshot(null);setVersions(null);
        const s=current(await get<unknown>(path+'/current'),id);
        if(!valid())return;
        const h=history(await get<unknown>(path+'/history'),id);
        if(!valid())return;
        // Separate reads may race a new version or decision; request a refresh
        // instead of combining a stale current revision with newer history.
        const first=h.items[0];
        if((s.revision===null)!==(!first)||s.revision&&first&&
          (s.revision.version!==first.version||s.revision.status!==first.status||s.revision.total!==first.total))
          throw Error('snapshot changed');
        setSnapshot(s);setVersions(h);
      }else{
        const h=history(await get<unknown>(path+'/history?beforeVersion='+before),id,before);
        if(valid())setVersions(old=>old&&old.next===before?{items:[...old.items,...h.items],next:h.next}:old);
      }
    }catch{if(valid()){setSnapshot(null);setVersions(null);setError('Не удалось получить актуальную смету. Обновите данные.');}}
    finally{running.current=false;if(valid())setBusy(false);}
  }
  return <section className="stack" aria-label="Согласование сметы СТО">
    <div className="card stack">
      <b>Смета и согласование ремонта</b>
      <p className="note">Смета не является счётом или подтверждением оплаты. Суммы не включают расчёт сбора платформы.</p>
      <button type="button" className="btn" disabled={busy} onClick={()=>void load()}>Обновить смету</button>
      {busy&&<span role="status">Загрузка…</span>}
      {error&&<span role="alert">{error}</span>}
    </div>
    {snapshot&&<div className="card stack">
      <b>{finalLabels[snapshot.finalState as FinalState]}</b>
      {snapshot.revision&&<>
        <span className="note">Версия {snapshot.revision.version} · {revisionLabels[snapshot.revision.status as RevisionState]}</span>
        <Breakdown r={snapshot.revision}/>
        {snapshot.revision.reason&&<p>{snapshot.revision.reason}</p>}
      </>}
      {snapshot.currentWork&&<div><b>Текущие работы</b><ul>{snapshot.currentWork.works.map((w,i)=><li key={i}>{w}</li>)}</ul></div>}
      {snapshot.report&&<div><b>Зафиксированный отчёт СТО</b><span className="note">{time(snapshot.report.reportedAt)} · {snapshot.report.matchesCurrentWork?'Перечень совпадает':'Перечень изменился'}</span>
        <ul>{snapshot.report.works.map((w,i)=><li key={i}>{w}</li>)}</ul></div>}
      {snapshot.approval&&<p className="note">Подтверждение в истории: {time(snapshot.approval)}. {snapshot.finalState!=='approved'?'Не подтверждает актуальную смету.':''}</p>}
    </div>}
    {versions&&<div className="card stack"><b>История смет</b>
      {!versions.items.length&&<span className="note">История пока пуста.</span>}
      {versions.items.map(r=><details key={r.version}><summary>Версия {r.version} · {revisionLabels[r.status]} · {rub(r.total)}</summary>
        <span className="note">{time(r.submittedAt)}</span><Breakdown r={r}/>{r.reason&&<p>{r.reason}</p>}</details>)}
      {versions.next!==null&&<button type="button" className="btn" disabled={busy} onClick={()=>void load(versions.next!)}>Ещё версии</button>}
    </div>}
  </section>;
}
