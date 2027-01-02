import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,post,getToken} from '../api.ts';
import {useAction,useMe,go,Loading} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {warrantyEventFor,remedyState,remedyClientAction} from './warrantyCourierQa20261210.ts';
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
function useDraftWarning(dirty:boolean){
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
}
export function WarrantyOrderPanel({orderId,repair}:{orderId:string;repair:boolean}){
  const {me,mode}=useMe();
  return <WarrantyOrderSession key={JSON.stringify([me?.id,mode,orderId,getToken()])} orderId={orderId} repair={repair}/>;
}
function WarrantyOrderSession({orderId,repair}:{orderId:string;repair:boolean}){
  const {me}=useMe();
  const url='/api/orders/'+encodeURIComponent(orderId)+'/warranty-claims';
  const knownClaim=useRef<string|null>(null);
  const info=usePrivateRead<Summary>(()=>get(url),'warranty-order:'+me?.id+':'+orderId,
    e=>warrantyEventFor(e,orderId,knownClaim.current),false,
    e=>e instanceof ApiError&&(e.status===0&&e.code==='network'||e.status===408||e.status===429||e.status>=500&&e.status<=599));
  useEffect(()=>{if(info.data)knownClaim.current=info.data.claim?.id??null;},[info.data]);
  const [open,setOpen]=useState(false),[defect,setDefect]=useState(''),[remedy,setRemedy]=useState('assessment'),[evidence,setEvidence]=useState('');
  const openButton=useRef<HTMLButtonElement>(null),description=useRef<HTMLTextAreaElement>(null),evidenceField=useRef<HTMLTextAreaElement>(null),remedyField=useRef<HTMLSelectElement>(null),focusIntent=useRef(false);
  const focused=useRef<'description'|'evidence'|'remedy'|null>(null);
  const dirty=!!(defect.trim()||evidence.trim()||remedy!=='assessment');
  useDraftWarning(dirty);
  useLayoutEffect(()=>{
    if(info.error){
      if(!info.retryableError){focused.current=null;setDefect('');setEvidence('');setRemedy('assessment');setOpen(false);}
      return;
    }
    if(!info.data)return;
    if(info.data.claim||!info.data.canFile){focused.current=null;setDefect('');setEvidence('');setRemedy('assessment');setOpen(false);return;}
    if(focusIntent.current){focusIntent.current=false;if(open)description.current?.focus();else openButton.current?.focus();return;}
    if(open&&document.activeElement===document.body){const target=focused.current==='description'?description.current:focused.current==='evidence'?evidenceField.current:focused.current==='remedy'?remedyField.current:null;target?.focus({preventScroll:true});}
  },[open,info.data,info.error,info.retryableError]);
  const {busy,run}=useAction();
  const submit=async()=>{
    if(info.loading||info.error||!info.data?.canFile||info.data.claim)return;
    const result=await run(()=>post<{id:string}>(url,{defect:defect.trim(),requestedRemedy:remedy,...(evidence.trim()?{evidence:evidence.trim()}: {})}),'Претензия зарегистрирована');
    if(result?.id){setDefect('');setEvidence('');setRemedy('assessment');go('warranty/'+encodeURIComponent(result.id));}
    else await info.reload();
  };
  if(!info.data)return <section className="card stack"><b>Качество выполненной услуги</b>
    <Loading error={info.error}/>
    {info.error&&info.retryableError&&dirty&&<p role="status">Черновик не отправлен. Вернём текст после проверки права подать претензию; не закрывайте страницу.</p>}
    {info.error&&<button className="btn ghost small" onClick={()=>void info.reload()}>Повторить проверку претензии</button>}</section>;
  if(info.data.claim)return <section className="card stack"><b>Претензия №{info.data.claim.number}</b>
    <span>{statusText[info.data.claim.status]??'Уточняется'}</span>
    <a className="btn ghost" href={'#/warranty/'+encodeURIComponent(info.data.claim.id)}>Открыть претензию</a></section>;
  if(!info.data.canFile)return <section className="card stack"><b>Качество выполненной услуги</b><p>Подача новой претензии по этой заявке сейчас недоступна.</p><a className="btn ghost" href={'#/support/new?order='+encodeURIComponent(orderId)}>Уточнить в поддержке</a></section>;
  return <section className="card stack"><b>{repair?'Гарантия на работу':'Качество услуги'}</b>
    <p className="note">{repair?'Если та же неисправность вернулась в течение 14 дней, опишите её для проверки гарантии. ':''}
      Претензия не создаёт платный выезд и не запускает возврат автоматически.</p>
    {!open?<button ref={openButton} className="btn ghost" type="button" onClick={()=>{focusIntent.current=true;setOpen(true);}}>{repair?'Проблема вернулась':'Оспорить качество услуги'}</button>:
      <form className="stack" onSubmit={e=>{e.preventDefault();void submit();}}>
        {dirty&&<p className="note" role="status">Черновик не отправлен. При обновлении или уходе со страницы текст может быть потерян.</p>}
        <label className="stack">Опишите проблему<textarea ref={description} onFocus={()=>{focused.current='description';}} onBlur={e=>{if(e.relatedTarget)focused.current=null;}} className="field" value={defect} onChange={e=>setDefect(e.target.value)}
          minLength={10} maxLength={2000} required disabled={busy} aria-describedby="warranty-defect-help"/></label>
        <p id="warranty-defect-help" className="note">10–2000 символов · {defect.trim().length}/2000. Например: что снова не работает, когда это произошло и что уже проверили.</p>
        <label className="stack">Пояснение к доказательствам (необязательно)<textarea ref={evidenceField} onFocus={()=>{focused.current='evidence';}} onBlur={e=>{if(e.relatedTarget)focused.current=null;}} className="field" value={evidence} onChange={e=>setEvidence(e.target.value)} maxLength={2000} disabled={busy}/></label>
        <p className="note">Укажите, какие фото или документы уже есть в исходной заявке. Не вставляйте открытые ссылки на личные документы. После подачи можно дополнить пояснения в самой претензии.</p>
        <label className="stack">Желаемое решение<select ref={remedyField} onFocus={()=>{focused.current='remedy';}} onBlur={e=>{if(e.relatedTarget)focused.current=null;}} className="field" value={remedy} onChange={e=>setRemedy(e.target.value)} disabled={busy}>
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
  return <WarrantyClaimSession key={JSON.stringify([me?.id,mode,id,getToken()])} id={id}/>;
}
function WarrantyClaimSession({id}:{id:string}){
  const {me,mode}=useMe();
  const url='/api/warranty-claims/'+encodeURIComponent(id);
  const info=usePrivateRead<Claim>(async()=>{
    const result=await get<Claim>(url);
    if(!result||result.id!==id||!Array.isArray(result.events))throw Error('Не удалось подтвердить карточку этой претензии');
    return result;
  },'warranty-claim:'+me?.id+':'+id,e=>e.type==='connection_restored'||(e.type==='warranty'&&e.claimId===id),false,
    e=>e instanceof ApiError&&(e.status===0&&e.code==='network'||e.status===408||e.status===429||e.status>=500&&e.status<=599));
  const {busy,run}=useAction();
  const [drafts,setDrafts]=useState<Partial<Record<WarrantyAction,string>>>({}),[position,setPosition]=useState('needs_evidence');
  const [pending,setPending]=useState<Pending|null>(null),[receipt,setReceipt]=useState('');
  const [decision,setDecision]=useState('needs_external_review');
  const [action,setAction]=useState<WarrantyAction>('evidence');
  const c=info.data;
  const noteField=useRef<HTMLTextAreaElement>(null),noteFocused=useRef(false);
  const retryButton=useRef<HTMLButtonElement>(null),claimTitle=useRef<HTMLHeadingElement>(null);
  const retryHadFocus=useRef(false);
  const dirty=Object.values(drafts).some(v=>!!v?.trim());
  useDraftWarning(dirty);
  useLayoutEffect(()=>{
    if(info.error){
      noteFocused.current=false;
      if(!info.retryableError){
        setDrafts({});setPending(null);setReceipt('');setAction('evidence');
        setPosition('needs_evidence');setDecision('needs_external_review');
      }
      return;
    }
    if(c&&noteFocused.current&&document.activeElement===document.body)noteField.current?.focus({preventScroll:true});
  },[c,info.error,info.retryableError]);
  useLayoutEffect(()=>{
    if(info.loading||!retryHadFocus.current)return;
    retryHadFocus.current=false;
    if(document.activeElement!==document.body)return;
    if(info.error){retryButton.current?.focus({preventScroll:true});return;}
    const field=noteField.current;
    if(field&&!field.disabled&&field.value.trim())field.focus();
    else claimTitle.current?.focus();
  },[c,info.error,info.loading]);
  useEffect(()=>{
    if(!pending||!c||!me?.id)return;
    if(eventMatches(c.events,me.id,pending.action,pending.note,pending.choice)>pending.previous){
      setDrafts(old=>({...old,[pending.action]:''}));setPending(null);setReceipt('Запись подтверждена в истории претензии.');
    }
  },[c,pending,me?.id]);
  const staff=mode==='admin'||mode==='moderator';
  const back=mode==='admin'?'admin':mode==='moderator'?'moderation':mode==='performer'?'work/jobs':'orders';
  if(!c)return <main className="stack"><h1>Претензия к качеству</h1><Loading error={info.error}/>
    {info.error&&info.retryableError&&dirty&&<p role="status">Черновик не отправлен. Вернём текст после проверки этой претензии; не закрывайте страницу.</p>}
    {info.error&&<button ref={retryButton} className="btn ghost" onClick={e=>{retryHadFocus.current=document.activeElement===e.currentTarget;void info.reload();}}>Повторить загрузку претензии</button>}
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
    let rejected=false;
    const result=await run(async()=>{
      try{return await post(endpoint,payload);}
      catch(error){rejected=error instanceof ApiError&&error.status===400;throw error;}
    },'Запись сохранена');
    if(result){setDrafts(old=>({...old,[selected]:''}));setAction('evidence');await info.reload();}
    else if(rejected){setReceipt('Запись отклонена. Проверьте поля и повторите отправку.');}
    else{setPending(frozen);await info.reload();}
  };
  return <main className="stack"><a href="#/notifications">← Уведомления</a><a href={'#/'+back}>В рабочий раздел</a><h1 ref={claimTitle} tabIndex={-1}>Претензия №{c.number}</h1>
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
        {e.event==='performer_responded'&&e.data?.position&&<span>{positions[e.data.position]??'Уточняется'}</span>}
        {e.data?.decision&&<span>{decisions[e.data.decision]??'Уточняется'}</span>}
        <p>{e.data?.note??e.data?.reason}</p>
      </article>)}
      <p className="note">Решение не означает, что деньги уже возвращены или повторный ремонт выполнен.</p>
    </section>
    <WarrantyRemedies claim={c}/>
    {staff&&!involved&&c.canReview===true&&['submitted','appealed'].includes(c.status)&&<button className="btn ghost" disabled={busy||!!pending}
      onClick={async()=>{if(await run(()=>post('/api/admin/warranty-claims/'+encodeURIComponent(id)+'/review',{})))await info.reload();}}>Начать проверку</button>}
    {staff&&!involved&&c.status!=='decision_recorded'&&c.canDecide===false&&<p className="note">Решение должен принять другой уполномоченный сотрудник.</p>}
    {receipt&&<p role="status">{receipt}</p>}
    {pending&&<div className="card stack" role="alert"><b>Результат отправки не подтверждён.</b><p>Сверяем историю. Если запись не появилась, проверьте её ещё раз. Автоматического повтора нет; текст сохранён.</p><button className="btn ghost" disabled={busy} onClick={()=>void info.reload()}>Повторить проверку истории</button><button className="btn ghost" disabled={busy||info.loading} onClick={()=>{if(confirm('Вы сверили историю? Снять блокировку без повторной отправки?'))setPending(null);}}>Снять блокировку после сверки</button></div>}
    <form className="card stack" onSubmit={e=>{e.preventDefault();void submit();}}>
      {dirty&&<p className="note" role="status">Черновик не отправлен. При обновлении или уходе со страницы текст может быть потерян.</p>}
      <label className="stack">Действие<select className="field" value={selected} onChange={e=>setAction(e.target.value as WarrantyAction)} disabled={busy||!!pending}>
        {options.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {selected==='respond'&&<label className="stack">Позиция<select className="field" value={position} onChange={e=>setPosition(e.target.value)} disabled={busy||!!pending}>
        {Object.entries(positions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      {selected==='decide'&&<label className="stack">Решение<select className="field" value={decision} onChange={e=>setDecision(e.target.value)} disabled={busy||!!pending}>
        {Object.entries(decisions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      <label className="stack">Пояснение<textarea ref={noteField} onFocus={()=>{noteFocused.current=true;}} onBlur={e=>{if(e.relatedTarget)noteFocused.current=false;}} className="field" value={note} onChange={e=>setDrafts(old=>({...old,[selected]:e.target.value}))} minLength={min} maxLength={max} required disabled={busy||!!pending} aria-describedby="warranty-note-help"/></label>
      <p id="warranty-note-help" className="note">{min}–{max} символов · {note.trim().length}/{max}. {selected==='decide'?'Укажите факты и мотивировку.':selected==='appeal'?'Объясните, с чем не согласны.':'Опишите конкретные обстоятельства.'}</p>
      <button className="btn" disabled={busy||!!pending||note.trim().length<min||note.trim().length>max}>{button}</button>
    </form>
  </main>;
}

/** Corrective work is separate from the claim decision and never a paid SOS order. */
function WarrantyRemedies({claim}:{claim:Claim}){
  const {me,mode}=useMe();
  const url='/api/warranty-claims/'+encodeURIComponent(claim.id)+'/remedies';
  const read=usePrivateRead<any[]>(async()=>{
    const rows=await get<unknown>(url);
    if(!Array.isArray(rows)||rows.some(j=>!j||j.claimId!==claim.id||j.sourceOrderId!==claim.orderId||typeof j.id!=='string'))throw Error('Некорректный ответ по исправлениям');
    return rows;
  },'warranty-remedies:'+me?.id+':'+mode+':'+claim.id,e=>warrantyEventFor(e,claim.orderId,claim.id));
  const {busy,run}=useAction();
  const lock=useRef(false),[checking,setChecking]=useState(false),[uncertain,setUncertain]=useState(false);
  const act=async(job:any,action:'approve'|'confirm',approve=true)=>{
    if(lock.current||busy||read.loading||read.error||remedyClientAction(job,claim,me?.id)!==action)return;
    if(!confirm(action==='confirm'?'Подтвердить, что недостаток действительно исправлен?':approve?'Согласовать бесплатное гарантийное исправление?':'Отклонить этот способ исправления?'))return;
    lock.current=true;setChecking(true);setUncertain(false);
    try{
      const result=await run(()=>post('/api/warranty-remedies/'+encodeURIComponent(job.id)+(action==='confirm'?'/confirm':'/client-approval'),action==='confirm'?{}:{approve}),null);
      setUncertain(!result);
      await read.reload();
    }finally{lock.current=false;setChecking(false);}
  };
  return <section className="card stack" aria-label="Гарантийное исправление">
    <h2>Гарантийное исправление</h2>
    <p className="note">Отдельно от решения по претензии. Назначение не подтверждает, что ремонт уже выполнен, и не создаёт платную заявку.</p>
    {uncertain&&<p role="status">Ответ действия не подтверждён. Сверяйте актуальное состояние ниже; автоматического повтора нет.</p>}
    {read.error?<><p role="alert">Не удалось проверить назначение: {read.error}</p><button className="btn ghost small" onClick={()=>void read.reload()} disabled={checking}>Повторить чтение</button></>:read.loading?<Loading/>:!read.data?.length?<p className="note">Исправление пока не назначено.</p>:read.data.map(job=>{
      const action=mode==='client'?remedyClientAction(job,claim,me?.id):null;
      return <article className="card stack" key={job.id}>
        <b>{remedyState(job)}</b>
        <p>{job.task}</p>
        <span className="note">Стоимость для клиента: {job.clientChargeKopecks===0?'0 ₽':'не подтверждена'}</span>
        {job.report&&<p>Отчёт исполнителя: {job.report}</p>}
        {claim.status!=='decision_recorded'&&<p className="note">Действия приостановлены до актуального решения.</p>}
        {action==='approve'&&<div className="row"><button className="btn small" disabled={busy||checking} onClick={()=>void act(job,'approve')}>Согласовать способ исправления</button><button className="btn ghost small" disabled={busy||checking} onClick={()=>void act(job,'approve',false)}>Отклонить</button></div>}
        {action==='confirm'&&<button className="btn small" disabled={busy||checking} onClick={()=>void act(job,'confirm')}>Подтвердить фактическое исправление</button>}
      </article>;
    })}
    {read.data&&<button className="btn ghost small" disabled={checking||read.loading} onClick={()=>void read.reload()}>Обновить состояние исправления</button>}
  </section>;
}
export function MyWarrantyClaims({onSettled}:{onSettled?:(settled:boolean)=>void}={}){
  const {me}=useMe();
  const claims=usePrivateRead<any[]>(()=>get('/api/warranty-claims'),'my-warranty:'+me?.id,e=>e.type==='warranty'||e.type==='connection_restored');
  useLayoutEffect(()=>{onSettled?.(!claims.loading);},[claims.loading,onSettled]);
  return <section className="card stack" aria-label="Мои претензии">
    <h2>Мои претензии</h2>
    {claims.error?<><span role="alert">Не удалось загрузить претензии.</span><button className="btn ghost small" onClick={()=>void claims.reload()}>Повторить загрузку претензий</button></>:claims.loading?<Loading/>:!claims.data?.length?<p className="note">Претензий пока нет.</p>:claims.data.map(x=><a key={x.id} className="list-item" href={'#/warranty/'+encodeURIComponent(x.id)}><span>Претензия №{x.number} · заявка №{x.orderNumber}</span><span className="pill">{statusText[x.status]??'Уточняется'}</span></a>)}
  </section>;
}
