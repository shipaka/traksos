import {useState} from 'react';
import {get,post} from '../api.ts';
import {useAction,useMe,go,Loading} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';

const statusText:Record<string,string>={submitted:'Передана на проверку',reviewing:'Рассматривается',
  decision_recorded:'Решение зафиксировано',appealed:'Обжалуется'};
const remedies:Record<string,string>={assessment:'Независимая оценка',rework:'Исправить работу',
  alternative:'Другой специалист',partial_refund:'Частичный возврат',full_refund:'Полный возврат'};
const positions:Record<string,string>={offer_rework:'Готов исправить',contest_fault:'Не согласен с претензией',
  needs_evidence:'Нужны доказательства',unavailable:'Не могу выполнить повторную работу'};
const decisions:Record<string,string>={not_fault:'Вина не подтверждена',repair_by_original:'Исправление первоначальным исполнителем',
  repair_by_alternative:'Исправление другим специалистом',partial_refund:'Частичный возврат',full_refund:'Полный возврат',
  needs_external_review:'Требуется независимая оценка'};
type Summary={claim:{id:string;number:number;status:string}|null;canFile:boolean};
export function WarrantyOrderPanel({orderId,repair}:{orderId:string;repair:boolean}){
  const {me}=useMe();
  const url='/api/orders/'+encodeURIComponent(orderId)+'/warranty-claims';
  const info=usePrivateRead<Summary>(()=>get(url),'warranty-order:'+me?.id+':'+orderId,
    e=>e.type==='connection_restored'||e.type==='warranty');
  const [open,setOpen]=useState(false),[defect,setDefect]=useState(''),[remedy,setRemedy]=useState('assessment');
  const {busy,run}=useAction();
  const submit=async()=>{
    const result=await run(()=>post<{id:string}>(url,{defect:defect.trim(),requestedRemedy:remedy}),'Претензия зарегистрирована');
    if(result?.id){setDefect('');go('warranty/'+encodeURIComponent(result.id));}
    else await info.reload();
  };
  if(!info.data)return <section className="card stack"><b>Качество выполненной услуги</b>
    <Loading error={info.error}/>{info.error&&<button className="btn ghost small" onClick={()=>void info.reload()}>Повторить проверку претензии</button>}</section>;
  if(info.data.claim)return <section className="card stack"><b>Претензия №{info.data.claim.number}</b>
    <span>{statusText[info.data.claim.status]??'Уточняется'}</span>
    <a className="btn ghost" href={'#/warranty/'+encodeURIComponent(info.data.claim.id)}>Открыть претензию</a></section>;
  if(!info.data.canFile)return null;
  return <section className="card stack"><b>{repair?'Гарантия на работу':'Качество услуги'}</b>
    <p className="note">{repair?'Если та же неисправность вернулась в течение 14 дней, опишите её для проверки гарантии. ':''}
      Претензия не создаёт платный выезд и не запускает возврат автоматически.</p>
    {!open?<button className="btn ghost" type="button" onClick={()=>setOpen(true)}>{repair?'Проблема вернулась':'Оспорить качество услуги'}</button>:
      <form className="stack" onSubmit={e=>{e.preventDefault();void submit();}}>
        <label className="stack">Опишите проблему<textarea className="field" value={defect} onChange={e=>setDefect(e.target.value)}
          minLength={10} maxLength={2000} required disabled={busy}/></label>
        <label className="stack">Желаемое решение<select className="field" value={remedy} onChange={e=>setRemedy(e.target.value)} disabled={busy}>
          {Object.entries(remedies).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
        <button className="btn" disabled={busy||defect.trim().length<10}>Подать претензию</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={()=>setOpen(false)}>Свернуть</button>
      </form>}
  </section>;
}
type Claim={id:string;number:number;orderId:string;orderNumber:number;clientId:string;performerId:string;
  defect:string;evidence?:string;requestedRemedy:string;status:string;performerPosition?:string;
  performerExplanation?:string;decision?:string;decisionNote?:string;appealCount:number;
  events:{event:string;data?:{note?:string;reason?:string}}[]};
export function WarrantyClaimPage({id}:{id:string}){
  const {me,mode}=useMe();
  const url='/api/warranty-claims/'+encodeURIComponent(id);
  const info=usePrivateRead<Claim>(()=>get(url),'warranty-claim:'+me?.id+':'+id,e=>e.type==='connection_restored'||e.claimId===id);
  const {busy,run}=useAction();
  const [note,setNote]=useState(''),[position,setPosition]=useState('needs_evidence');
  const [decision,setDecision]=useState('needs_external_review');
  const [action,setAction]=useState('evidence');
  const c=info.data;
  const staff=mode==='admin'||mode==='moderator';
  const back=mode==='admin'?'admin':mode==='moderator'?'moderation':mode==='performer'?'work/jobs':'orders';
  if(!c)return <main className="stack"><h1>Претензия к качеству</h1><Loading error={info.error}/>
    {info.error&&<button className="btn ghost" onClick={()=>void info.reload()}>Повторить загрузку претензии</button>}
    <a className="btn ghost" href={'#/'+back}>В рабочий раздел</a></main>;
  const performer=c.performerId===me?.id;
  const involved=c.clientId===me?.id||performer;
  const options=[['evidence','Дополнить доказательства'],
    ...(performer&&c.status!=='decision_recorded'?[['respond','Ответить на претензию']]:[]),
    ...(!staff&&c.status==='decision_recorded'&&!c.appealCount?[['appeal','Обжаловать решение']]:[]),
    ...(staff&&!involved&&c.status!=='decision_recorded'?[['decide','Зафиксировать решение']]:[])];
  const selected=options.some(([key])=>key===action)?action:'evidence';
  const min=selected==='evidence'?5:selected==='respond'?10:20;
  const submit=async()=>{
    const endpoint=selected==='decide'?'/api/admin/warranty-claims/'+encodeURIComponent(id)+'/decide':url+'/'+selected;
    const payload=selected==='respond'?{position,note}:selected==='appeal'?{reason:note}:selected==='decide'?{decision,note}:{note};
    const result=await run(()=>post(endpoint,payload),'Запись сохранена');
    if(result){setNote('');setAction('evidence');await info.reload();}
  };
  return <main className="stack"><a href="#/notifications">← Уведомления</a><h1>Претензия №{c.number}</h1>
    <section className="card stack"><b>{statusText[c.status]??'Уточняется'}</b>
      <a href={'#/order/'+encodeURIComponent(c.orderId)}>Исходная заявка №{c.orderNumber}</a>
      <b>Описание недостатка</b><p>{c.defect}</p><p>Запрошено: {remedies[c.requestedRemedy]??'Уточняется'}</p>
      {c.evidence&&<p>{c.evidence}</p>}
      {c.performerPosition&&<p>Позиция исполнителя: {positions[c.performerPosition]??'Уточняется'} — {c.performerExplanation}</p>}
      {c.decision&&<p>Решение: {decisions[c.decision]??'Уточняется'} — {c.decisionNote}</p>}
      {c.events.filter(e=>e.event==='evidence_added'||e.event==='decision_appealed').map((e,i)=><p key={i}>{e.event==='evidence_added'?'Дополнение: ':'Обжалование: '}{e.data?.note??e.data?.reason}</p>)}
      <p className="note">Решение не означает, что деньги уже возвращены или повторный ремонт выполнен.</p>
    </section>
    {staff&&!involved&&['submitted','appealed'].includes(c.status)&&<button className="btn ghost" disabled={busy}
      onClick={async()=>{if(await run(()=>post('/api/admin/warranty-claims/'+encodeURIComponent(id)+'/review',{})))await info.reload();}}>Начать проверку</button>}
    <form className="card stack" onSubmit={e=>{e.preventDefault();void submit();}}>
      <label className="stack">Действие<select className="field" value={selected} onChange={e=>{setAction(e.target.value);setNote('');}} disabled={busy}>
        {options.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {selected==='respond'&&<label className="stack">Позиция<select className="field" value={position} onChange={e=>setPosition(e.target.value)}>
        {Object.entries(positions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      {selected==='decide'&&<label className="stack">Решение<select className="field" value={decision} onChange={e=>setDecision(e.target.value)}>
        {Object.entries(decisions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      <label className="stack">Пояснение<textarea className="field" value={note} onChange={e=>setNote(e.target.value)} minLength={min} maxLength={2000} required disabled={busy}/></label>
      <button className="btn" disabled={busy||note.trim().length<min}>Сохранить</button>
    </form>
  </main>;
}
