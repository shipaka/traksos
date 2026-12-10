import {useEffect,useRef,useState} from 'react';
import {ApiError,get,post} from '../api.ts';
import {useAction,useMe,go,Loading} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {actorCaption,eventMatches,warrantyActions,warrantyDate,warrantyNext,type WarrantyAction,type WarrantyEvent} from './warrantyClaimPresentation20261209.ts';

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
  const [open,setOpen]=useState(false),[defect,setDefect]=useState(''),[remedy,setRemedy]=useState('assessment'),[evidence,setEvidence]=useState('');
  const openButton=useRef<HTMLButtonElement>(null),description=useRef<HTMLTextAreaElement>(null),focusIntent=useRef(false);
  useEffect(()=>{if(focusIntent.current){focusIntent.current=false;if(open)description.current?.focus();else openButton.current?.focus();}},[open]);
  const {busy,run}=useAction();
  const submit=async()=>{
    const result=await run(()=>post<{id:string}>(url,{defect:defect.trim(),requestedRemedy:remedy,...(evidence.trim()?{evidence:evidence.trim()}: {})}),'Претензия зарегистрирована');
    if(result?.id){setDefect('');setEvidence('');go('warranty/'+encodeURIComponent(result.id));}
    else await info.reload();
  };
  if(!info.data)return <section className="card stack"><b>Качество выполненной услуги</b>
    <Loading error={info.error}/>{info.error&&<button className="btn ghost small" onClick={()=>void info.reload()}>Повторить проверку претензии</button>}</section>;
  if(info.data.claim)return <section className="card stack"><b>Претензия №{info.data.claim.number}</b>
    <span>{statusText[info.data.claim.status]??'Уточняется'}</span>
    <a className="btn ghost" href={'#/warranty/'+encodeURIComponent(info.data.claim.id)}>Открыть претензию</a></section>;
  if(!info.data.canFile)return <section className="card stack"><b>Качество выполненной услуги</b><p>Подача новой претензии по этой заявке сейчас недоступна.</p><a className="btn ghost" href={'#/support/new?order='+encodeURIComponent(orderId)}>Уточнить в поддержке</a></section>;
  return <section className="card stack"><b>{repair?'Гарантия на работу':'Качество услуги'}</b>
    <p className="note">{repair?'Если та же неисправность вернулась в течение 14 дней, опишите её для проверки гарантии. ':''}
      Претензия не создаёт платный выезд и не запускает возврат автоматически.</p>
    {!open?<button ref={openButton} className="btn ghost" type="button" onClick={()=>{focusIntent.current=true;setOpen(true);}}>{repair?'Проблема вернулась':'Оспорить качество услуги'}</button>:
      <form className="stack" onSubmit={e=>{e.preventDefault();void submit();}}>
        <label className="stack">Опишите проблему<textarea ref={description} className="field" value={defect} onChange={e=>setDefect(e.target.value)}
          minLength={10} maxLength={2000} required disabled={busy} aria-describedby="warranty-defect-help"/></label>
        <p id="warranty-defect-help" className="note">10–2000 символов · {defect.trim().length}/2000. Например: что снова не работает, когда это произошло и что уже проверили.</p>
        <label className="stack">Пояснение к доказательствам (необязательно)<textarea className="field" value={evidence} onChange={e=>setEvidence(e.target.value)} maxLength={2000} disabled={busy}/></label>
        <p className="note">Укажите, какие фото или документы уже есть в исходной заявке. Не вставляйте открытые ссылки на личные документы. После подачи можно дополнить пояснения в самой претензии.</p>
        <label className="stack">Желаемое решение<select className="field" value={remedy} onChange={e=>setRemedy(e.target.value)} disabled={busy}>
          {Object.entries(remedies).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
        <button className="btn" disabled={busy||defect.trim().length<10}>Подать претензию</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={()=>{focusIntent.current=true;setOpen(false);}}>Свернуть</button>
      </form>}
  </section>;
}
type Claim={id:string;number:number;orderId:string;orderNumber:number;clientId:string;performerId:string;
  defect:string;evidence?:string;requestedRemedy:string;status:string;performerPosition?:string;
  performerExplanation?:string;decision?:string;decisionNote?:string;appealCount:number;
  createdAt?:string;decidedAt?:string;canDecide?:boolean;canReview?:boolean;
  events:WarrantyEvent[]};
type Pending={action:WarrantyAction;note:string;choice?:string;previous:number};
export function WarrantyClaimPage({id}:{id:string}){
  const {me,mode}=useMe();
  const url='/api/warranty-claims/'+encodeURIComponent(id);
  const info=usePrivateRead<Claim>(()=>get(url),'warranty-claim:'+me?.id+':'+id,e=>e.type==='connection_restored'||e.claimId===id);
  const {busy,run}=useAction();
  const [drafts,setDrafts]=useState<Partial<Record<WarrantyAction,string>>>({}),[position,setPosition]=useState('needs_evidence');
  const [pending,setPending]=useState<Pending|null>(null),[receipt,setReceipt]=useState('');
  const [decision,setDecision]=useState('needs_external_review');
  const [action,setAction]=useState<WarrantyAction>('evidence');
  const c=info.data;
  useEffect(()=>{
    if(!pending||!c||!me?.id)return;
    if(eventMatches(c.events,me.id,pending.action,pending.note,pending.choice)>pending.previous){
      setDrafts(old=>({...old,[pending.action]:''}));setPending(null);setReceipt('Запись подтверждена в истории претензии.');
    }
  },[c,pending,me?.id]);
  const staff=mode==='admin'||mode==='moderator';
  const back=mode==='admin'?'admin':mode==='moderator'?'moderation':mode==='performer'?'work/jobs':'orders';
  if(!c)return <main className="stack"><h1>Претензия к качеству</h1><Loading error={info.error}/>
    {info.error&&<button className="btn ghost" onClick={()=>void info.reload()}>Повторить загрузку претензии</button>}
    <a className="btn ghost" href={'#/'+back}>В рабочий раздел</a></main>;
  const performer=c.performerId===me?.id;
  const involved=c.clientId===me?.id||performer;
  const options:[WarrantyAction,string][]=[['evidence','Дополнить доказательства'],
    ...(performer&&c.status!=='decision_recorded'?([['respond','Ответить на претензию']] as [WarrantyAction,string][]):[]),
    ...(!staff&&c.status==='decision_recorded'&&!c.appealCount?([['appeal','Обжаловать решение']] as [WarrantyAction,string][]):[]),
    ...(staff&&!involved&&c.status!=='decision_recorded'&&c.canDecide===true?([['decide','Зафиксировать решение']] as [WarrantyAction,string][]):[])];
  const selected=options.some(([key])=>key===action)?action:'evidence';
  const {min,max,button}=warrantyActions[selected];
  const note=drafts[selected]??'';
  const submit=async()=>{
    if(pending||busy||!me?.id||note.trim().length<min||note.trim().length>max)return;
    if(selected==='decide'&&!confirm('Зафиксировать решение: '+decisions[decision]+'?\n\n'+note.trim()))return;
    const choice=selected==='decide'?decision:selected==='respond'?position:undefined;
    const frozen:Pending={action:selected,note:note.trim(),choice,previous:eventMatches(c.events,me.id,selected,note,choice)};
    setReceipt('');
    const endpoint=selected==='decide'?'/api/admin/warranty-claims/'+encodeURIComponent(id)+'/decide':url+'/'+selected;
    const payload=selected==='respond'?{position,note}:selected==='appeal'?{reason:note}:selected==='decide'?{decision,note}:{note};
    let refused=false;
    const result=await run(async()=>{try{return await post(endpoint,payload);}catch(e){refused=e instanceof ApiError&&e.status===400;throw e;}},'Запись сохранена');
    if(result){setDrafts(old=>({...old,[selected]:''}));setAction('evidence');await info.reload();}
    else if(!refused){setPending(frozen);await info.reload();}
    else setReceipt('Запись отклонена. Исправьте текст или выбранное действие и повторите.');
  };
  return <main className="stack"><a href="#/notifications">← Уведомления</a><a href={'#/'+back}>В рабочий раздел</a><h1>Претензия №{c.number}</h1>
    <section className="card stack"><b>{statusText[c.status]??'Уточняется'}</b>
      <p className="note">Подана: {warrantyDate(c.createdAt)}</p><p>{warrantyNext(c.status,staff,performer)}</p>
      <a href={'#/order/'+encodeURIComponent(c.orderId)}>Исходная заявка №{c.orderNumber}</a>
      <b>Описание недостатка</b><p>{c.defect}</p><p>Запрошено: {remedies[c.requestedRemedy]??'Уточняется'}</p>
      {c.evidence&&<p>{c.evidence}</p>}
      {c.performerPosition&&<p>Позиция исполнителя: {positions[c.performerPosition]??'Уточняется'} — {c.performerExplanation}</p>}
      {c.decision&&<p>{c.status==='decision_recorded'?'Актуальное решение':'Предыдущее решение (идёт повторная проверка)'}: {decisions[c.decision]??'Уточняется'} — {c.decisionNote} · {warrantyDate(c.decidedAt)}</p>}
      <h2>История претензии</h2>
      {c.events.filter(e=>['review_started','performer_responded','evidence_added','decision_appealed','decision_recorded'].includes(e.event)).map((e,i)=><article className="card stack" key={i}>
        <b>{e.event==='review_started'?'Начата проверка':e.event==='performer_responded'?'Ответ исполнителя':e.event==='evidence_added'?'Дополнение к доказательствам':e.event==='decision_appealed'?'Обжалование':(c.events.filter(x=>x.event==='decision_recorded').indexOf(e)===0?'Первое решение':'Повторное решение')}</b>
        <span className="note">{actorCaption(e.actorRole??(e.actorId===c.clientId?'customer':e.actorId===c.performerId?'performer':undefined))} · {warrantyDate(e.createdAt)}</span>
        {e.data?.position&&<span>{positions[e.data.position]??'Уточняется'}</span>}
        {e.data?.decision&&<span>{decisions[e.data.decision]??'Уточняется'}</span>}
        <p>{e.data?.note??e.data?.reason}</p>
      </article>)}
      <p className="note">Решение не означает, что деньги уже возвращены или повторный ремонт выполнен.</p>
    </section>
    {staff&&!involved&&c.canReview===true&&['submitted','appealed'].includes(c.status)&&<button className="btn ghost" disabled={busy||!!pending}
      onClick={async()=>{if(await run(()=>post('/api/admin/warranty-claims/'+encodeURIComponent(id)+'/review',{})))await info.reload();}}>Начать проверку</button>}
    {staff&&!involved&&c.status!=='decision_recorded'&&c.canDecide===false&&<p className="note">Решение должен принять другой уполномоченный сотрудник.</p>}
    {receipt&&<p role="status">{receipt}</p>}
    {pending&&<div className="card stack" role="alert"><b>Результат отправки не подтверждён.</b><p>Сверяем историю. Если запись не появилась, проверьте её ещё раз. Автоматического повтора нет; текст сохранён.</p><button className="btn ghost" disabled={busy} onClick={()=>void info.reload()}>Повторить проверку истории</button><button className="btn ghost" disabled={busy||info.loading} onClick={()=>{if(confirm('Вы сверили историю? Снять блокировку без повторной отправки?'))setPending(null);}}>Снять блокировку после сверки</button></div>}
    <form className="card stack" onSubmit={e=>{e.preventDefault();void submit();}}>
      <label className="stack">Действие<select className="field" value={selected} onChange={e=>setAction(e.target.value as WarrantyAction)} disabled={busy||!!pending}>
        {options.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {selected==='respond'&&<label className="stack">Позиция<select className="field" value={position} onChange={e=>setPosition(e.target.value)} disabled={busy||!!pending}>
        {Object.entries(positions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      {selected==='decide'&&<label className="stack">Решение<select className="field" value={decision} onChange={e=>setDecision(e.target.value)} disabled={busy||!!pending}>
        {Object.entries(decisions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      <label className="stack">Пояснение<textarea className="field" value={note} onChange={e=>setDrafts(old=>({...old,[selected]:e.target.value}))} minLength={min} maxLength={max} required disabled={busy||!!pending} aria-describedby="warranty-note-help"/></label>
      <p id="warranty-note-help" className="note">{min}–{max} символов · {note.trim().length}/{max}. {selected==='decide'?'Укажите факты и мотивировку.':selected==='appeal'?'Объясните, с чем не согласны.':'Опишите конкретные обстоятельства.'}</p>
      <button className="btn" disabled={busy||!!pending||note.trim().length<min||note.trim().length>max}>{button}</button>
    </form>
  </main>;
}
