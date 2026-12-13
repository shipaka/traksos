// Модератор: очередь споров, обжалований и отзывов, решения, журнал. Пользователь: оспорить нарушение, отзывы обо мне.
import './moderationOwnAppeal20261213.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, post, rub, fmtTime, getSessionEpoch, getToken, ApiError } from '../api.ts';
import { SERVICES } from '../dict.ts';
import { useAction, useMe, go, Loading, Back } from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {useQueueRefreshFocus} from './queueRefreshFocus20261211.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {matchesCaseState,freezeAppeal,appealEvidence,reviewEvidence,type CaseMutation,type AppealAttempt} from './moderationRecovery20261209.ts';
const refreshEvent=(e:any)=>e.type==='mod_case'||e.type==='connection_restored';
const sessionKey=(id:string|undefined,mode:string)=>JSON.stringify([id??'guest',mode,getSessionEpoch(),getToken()]);
function useWriteFence(){
  const epoch=useRef(getSessionEpoch()),token=useRef(getToken()),alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  return {lock,current:()=>alive.current&&epoch.current===getSessionEpoch()&&token.current===getToken()};
}
function uncertainWrite(error:unknown){return !(error instanceof ApiError)||error.status===0||error.status>=500||error.status===429||error.status===409;}
function rejectedContentWrite(error:unknown):error is ApiError{
  return error instanceof ApiError&&[400,403,404,422].includes(error.status);
}


const KINDS: [string, string][] = [['dispute', 'Споры'], ['appeal', 'Обжалования'], ['review', 'Отзывы и отметки']];
const PRI: Record<number, [string, string]> = { 1: ['Срочно', 'bad'], 2: ['Обычно', 'warn'], 3: ['Не горит', ''] };

const decisionMoscowTime=new Intl.DateTimeFormat('ru-RU',{
  timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',
});
function decisionTime(value:string|undefined){
  const stamp=Date.parse(value??'');
  return Number.isFinite(stamp)?<time dateTime={value}>{decisionMoscowTime.format(stamp)} МСК</time>:'Время решения не указано';
}
export function ModQueue({initialKind='dispute'}:{initialKind?:'dispute'|'log'}={}) {
  const {me,mode}=useMe();
  return <ModQueueSession key={sessionKey(me?.id,mode)} initialKind={initialKind}/>;
}
function ModQueueSession({initialKind}:{initialKind:string}){
  const [kind, setKind] = useState<string>(initialKind);
  const log = kind === 'log';
  const read=usePrivateRead(async()=>({value:await get<any>(`/api/mod/cases?${log ? 'status=resolved' : `kind=${kind}`}`),at:Date.now()}),kind,refreshEvent);
  const q={...read,data:read.data?.value??null};
  const counts = q.data?.counts ?? {};
  const total = Object.values(counts as Record<string, number>).reduce((a, b) => a + b, 0);
  const urgent = log ? null : (q.data?.items ?? []).filter((c: any) => c.priority === 1).length;
  const focusHost=useQueueRefreshFocus(kind,'moderator-queue',q.loading,!!q.error);
  return (
    <div className="stack" ref={focusHost}>
      <div className="grid2">
        <div className="card tile"><span className="label">{log?'Решений показано':'Открытых дел во всей очереди'}</span><span className="tile-value">{q.data?(log?q.data.items.length:total):'—'}</span></div>
        {!log&&<div className="card tile"><span className="label">Срочно</span><span className="tile-value" style={{ color: urgent ? 'var(--bad)' : undefined }}>{q.data?urgent:'—'}</span><span className="note">в показанной части вкладки</span></div>}
      </div>
      <span className="note">{log?'Журнал решений: сначала последние решения.':'Срочные — сверху. Проверка исполнителей и подозрительное — в соседних разделах кабинета.'}</span>
      <div className="scroll-x moderator-queue-filters" role="group" aria-label="Типы обращений">
        {KINDS.map(([k, n]) => <button type="button" key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{n}{counts[k] ? ` · ${counts[k]}` : ''}</button>)}
        <button type="button" className="chip" aria-pressed={log} onClick={() => setKind('log')}>Журнал решений</button>
      </div>
      <p role="status" className="note" tabIndex={-1} data-refresh-status="moderator-queue">{q.loading?'Проверяем актуальную очередь…':read.data?<>Подтверждённый снимок: {decisionTime(new Date(read.data.at).toISOString())}</>:'Актуальная очередь недоступна'}</p>
      {!q.data ? <div className="stack"><Loading error={q.error}/>{q.error&&<button type="button" className="btn ghost small" data-refresh-retry="moderator-queue" onClick={()=>void q.reload()}>Повторить загрузку очереди</button>}</div> : !q.data.items.length ? <div className="empty">{log ? 'Решений пока нет' : 'Очередь пуста'}</div> : (
        <div className="rows">
          {q.data.items.map((c: any) => (
            <a key={c.id} href={`#/admin/case/${c.id}`} className="list-item moderator-queue-row" data-refresh-row="moderator-queue"
              onFocus={e=>keepQueueControlVisible(e.currentTarget)}>
              <div className="stack moderator-queue-copy" style={{gap:2,flex:"1 1 auto",minWidth:0,overflowWrap:"anywhere"}}>
                <b>№{c.number} · {c.title}</b>
                <span className="note">{log?decisionTime(c.decidedAt):fmtTime(c.createdAt)} · {c.openedBy ?? '—'}{c.target ? ` → ${c.target}` : ''}{log ? ` · ${c.decisionName}${c.decidedBy ? ` · ${c.decidedBy}` : ''}` : ''}</span>
              </div>
              <span className={log ? "pill" : `pill ${PRI[c.priority]?.[1]}`}
                style={{flex:"0 0 auto",maxWidth:"40%",whiteSpace:"normal",overflowWrap:"anywhere"}}>
                {log ? c.kindName : PRI[c.priority]?.[0]}
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function ModCase({ id }: { id: string }) {
  const {mode,me}=useMe();
  return <ModCaseForSession key={sessionKey(me?.id,mode)+':'+id} id={id} mode={mode}/>;
}
function decodeModerationCase(raw:unknown,id:string){
  const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
  if(!record(raw)||raw.id!==id||(raw.status!=='open'&&raw.status!=='resolved')
    ||typeof raw.kindName!=='string'||typeof raw.title!=='string'
    ||!record(raw.decisions)||!Object.values(raw.decisions).every(v=>typeof v==='string')
    ||!Array.isArray(raw.log)||!raw.log.every(record)
    ||(raw.order!=null&&(!Array.isArray(raw.chat)||!raw.chat.every(record)))
    ||(raw.booking?.works!=null&&(!Array.isArray(raw.booking.works)||!raw.booking.works.every((v:unknown)=>typeof v==='string')))
    ||(raw.review!=null&&(!Number.isInteger(raw.review.stars)||raw.review.stars<0||raw.review.stars>5
      ||(raw.review.tags!=null&&!Array.isArray(raw.review.tags))))
    ||(raw.target?.rating!=null&&typeof raw.target.rating!=='number')){
    throw new Error('Получены неполные данные дела. Повторите загрузку.');
  }
  return raw;
}
function ModCaseForSession({id,mode}:{id:string;mode:string}){
  const backTo = mode === 'moderator' ? 'moderation/cases' : 'admin';
  const c=usePrivateRead(
    async()=>decodeModerationCase(await get('/api/mod/cases/'+encodeURIComponent(id)),id),
    id,e=>e.type==='mod_case'?e.caseId===id:e.type==='connection_restored'&&e.reconnected===true,true);
  const {busy:chatBusy,run}=useAction();
  const fence=useWriteFence();
  const [note,setNote]=useState(''),[selected,setSelected]=useState<string|null>(null);
  const [pending,setPending]=useState<CaseMutation|null>(null),[sending,setSending]=useState(false),[message,setMessage]=useState('');
  const [verified,setVerified]=useState(false);
  const [decisionError,setDecisionError]=useState('');
  const [reopenConfirm,setReopenConfirm]=useState(false);
  const noteField=useRef<HTMLTextAreaElement>(null),returnToNote=useRef(false);
  const previewTitle=useRef<HTMLElement>(null);
  const previewFocus=useRef<{target:'preview'|'note';origin:HTMLElement}|null>(null);
  const movePreview=(value:string|null,origin:HTMLElement)=>{
    if(document.activeElement===origin)previewFocus.current={target:value===null?'note':'preview',origin};
    setSelected(value);
  };
  const noteValid=note.length<=1000;
  // Drafts stay in this case/session. The hash router listens in the bubble
  // phase; cancel a rejected route change before it can replace the screen.
  useLayoutEffect(()=>{
    if(!note.trim()&&selected===null)return;
    const origin=location.hash;
    const originalState=history.state;
    const warning='Уйти из дела? Несохранённое решение и пояснение будут потеряны.';
    const unload=(event:BeforeUnloadEvent)=>{
      if(!fence.current())return;
      event.preventDefault();event.returnValue='';
    };
    const routeChange=(event:HashChangeEvent)=>{
      if(!fence.current()||location.hash===origin)return;
      if(window.confirm(warning))return;
      try{
        history.pushState(originalState,'',origin);
        event.stopImmediatePropagation();
      }catch{/* Browser could not restore the route; do not claim a saved draft. */}
    };
    window.addEventListener('beforeunload',unload);
    window.addEventListener('hashchange',routeChange,true);
    return()=>{
      window.removeEventListener('beforeunload',unload);
      window.removeEventListener('hashchange',routeChange,true);
    };
  },[note,selected]);
  const retryFocus=useRef(false),retryButton=useRef<HTMLButtonElement>(null),caseTitle=useRef<HTMLHeadingElement>(null);
  const d=c.data?.id===id?c.data:null;
  const writeBusy=sending||chatBusy||!!pending;
  const busy=writeBusy||c.loading;
  useLayoutEffect(()=>{
    const move=previewFocus.current;
    if(!move)return;
    previewFocus.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==move.origin)return;
    const target=move.target==='preview'?previewTitle.current:noteField.current;
    target?.focus();
    if(target&&window.CSS?.supports?.('selector(:focus-visible)'))keepQueueControlVisible(target);
  },[selected]);
  useEffect(()=>{
    if(!c.loading&&d?.status==='open'&&selected!==null
      &&!Object.prototype.hasOwnProperty.call(d.decisions,selected)){
      setSelected(null);setMessage('Список решений изменился. Выберите действие заново; ничего не отправлено.');
    }
  },[c.loading,d,selected]);
  useLayoutEffect(()=>{
    if(returnToNote.current&&!busy&&d?.status==='open'){
      returnToNote.current=false;noteField.current?.focus();
    }
  },[busy,d]);
  useEffect(()=>{if(d?.status==='open')setReopenConfirm(false);},[d?.status]);
  useLayoutEffect(()=>{
    if(!retryFocus.current||c.loading)return;
    retryFocus.current=false;
    // The failed-read button unmounts while reading. Restore only its own
    // lost focus, never take it back from a control the person moved to.
    if(document.activeElement!==document.body&&document.activeElement!==retryButton.current)return;
    const target=d?caseTitle.current:retryButton.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
  },[c.loading,c.error,d]);
  useEffect(()=>{
    if(!pending||sending||c.loading||!d)return;
    if(matchesCaseState(id,d,pending)){
      setMessage('Актуальное состояние дела совпадает с запрошенным действием. Проверьте журнал, если требуется подтвердить автора.');
      if(pending.kind==='decide'){setSelected(null);setNote('');}
      setPending(null);setVerified(false);
    }else{setVerified(true);setMessage('Актуальное состояние отличается от отправленного действия. Проверьте дело и журнал; автоматического повтора нет.');}
  },[pending,sending,c.loading,d,id]);
  async function mutate(mutation:CaseMutation){
    if(fence.lock.current||!fence.current()||pending||!d||c.loading||navigator.onLine===false)return;
    if(mutation.kind==='decide'&&(d.status!=='open'||mutation.note.length>1000||
      !Object.prototype.hasOwnProperty.call(d.decisions,mutation.decision)))return;
    if(mutation.kind==='reopen'&&(!reopenConfirm||d.status!=='resolved'))return;
    fence.lock.current=true;setSending(true);setPending(mutation);setVerified(false);setMessage('');setDecisionError('');
    const body=mutation.kind==='decide'?{decision:mutation.decision,note:mutation.note||undefined}:mutation.kind==='priority'?{priority:mutation.priority}:{};
    try{
      const reply=await post('/api/mod/cases/'+encodeURIComponent(id)+'/'+mutation.kind,body);
      if(!fence.current())return;
      if(matchesCaseState(id,reply,mutation)){
        setMessage(mutation.kind==='decide'?'Решение сохранено. Уведомления добавлены в кабинеты; внешняя доставка не подтверждена.':'Действие подтверждено сервером.');
        if(mutation.kind==='decide'){setSelected(null);setNote('');}
        setPending(null);
      }else setMessage('Ответ не подтверждает отправленное действие. Проверяем дело.');
    }catch(error){if(fence.current()){
      if(mutation.kind==='decide'&&error instanceof ApiError&&error.status===400){
        setPending(null);setSelected(null);setDecisionError(error.message||'Сервер отклонил пояснение. Проверьте ввод.');
        returnToNote.current=true;
      }else setMessage(uncertainWrite(error)?'Результат действия неизвестен. Проверяем дело, не повторяем запись.':'Запрос не подтверждён сервером. Проверьте дело перед дальнейшими действиями.');
    }}finally{
      if(fence.current()){await c.reload();if(fence.current())setSending(false);}
      fence.lock.current=false;
    }
  }
  const recovery=<>{message&&<p role="status">{message}</p>}{pending&&!sending&&<div className="card stack">
    <b>Требуется сверка действия</b><button type="button" className="btn ghost small" disabled={c.loading} onClick={()=>void c.reload()}>Проверить дело без повтора</button>
    {verified&&d&&!c.loading&&<button type="button" className="btn ghost small" onClick={()=>{if(window.confirm('Вы проверили актуальное дело и журнал? Это не подтверждает результат исходного запроса.')){setPending(null);setVerified(false);setSelected(null);setMessage('Исходное действие не подтверждено. Новое решение потребует отдельного подтверждения.');}}}>Снять блокировку после проверки</button>}
  </div>}</>;
  if(!d)return <main><Back to={backTo} label="Очередь"/>{recovery}<Loading error={c.error}/>{c.error&&!pending&&<button ref={retryButton} type="button" className="btn ghost small" onClick={event=>{retryFocus.current=document.activeElement===event.currentTarget;void c.reload();}}>Повторить загрузку случая</button>}</main>;
  return (
    <main>
      <Back to={backTo} label="Очередь" />
      {recovery}
      {c.loading&&<p role="status" className="note">Сверяем дело. {d.status==='open'&&!writeBusy&&selected===null?'Можно продолжить пояснение; действия пока недоступны.':'Действия пока недоступны.'}</p>}
      <div>
        <h1 ref={caseTitle} tabIndex={-1}>{d.kindName} №{d.number}</h1>
        <div className="sub">{d.title} · {fmtTime(d.createdAt)}</div>
      </div>
      {d.text && <div className="card"><span className="label">Что пишут</span><span style={{ whiteSpace: 'pre-wrap' }}>{d.text}</span></div>}
      {d.status === 'open' && (
        <div className="scroll-x">
          {[1, 2, 3].map((p) => <button key={p} className="chip" aria-pressed={d.priority === p} disabled={busy} onClick={()=>void mutate({kind:'priority',priority:p})}>{PRI[p][0]}</button>)}
        </div>
      )}
      {d.order && (
        <div className="card">
          <span className="label">Заявка</span>
          <a href={`#/order/${d.order.id}`}><b>№{d.order.number} · {SERVICES[d.order.service]?.name ?? d.order.service}</b></a>
          <dl className="kv">
            <dt>Клиент</dt><dd>{d.order.client_name ?? '—'}</dd>
            <dt>Исполнитель</dt><dd>{d.order.performer_name ?? '—'}</dd>
            <dt>Выезд</dt><dd>{rub(d.order.call_out_amount)}</dd>
            <dt>Работа</dt><dd>{rub(d.order.work_amount)}</dd>
            {d.order.result_note && <><dt>Мастер</dt><dd>{d.order.result_note}</dd></>}
          </dl>
          {d.chat.length > 0 && (
            <details>
              <summary className="note">Чат заявки · {d.chat.length} сообщ.</summary>
              <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                {d.chat.map((m: any, i: number) => <span key={i} className="note"><b>{m.sender ?? 'TrakSOS'}</b> · {fmtTime(m.created_at)}: {m.body}</span>)}
              </div>
            </details>
          )}
          <button className="btn ghost small" disabled={busy} onClick={async () => { const r=await run(()=>post('/api/mod/cases/'+encodeURIComponent(id)+'/enter-chat',{}),'Вы в чате — это записано в журнал');if(r&&fence.current())go('order/'+r.orderId); }}>Войти в чат заявки</button>
        </div>
      )}
      {d.booking && (
        <div className="card">
          <span className="label">Ремонт в сервисе</span>
          <b>«{d.booking.center}» · счёт №{d.booking.number}</b>
          <span className="note">Работы: {(d.booking.works ?? []).join(', ') || '—'} · {rub(d.booking.amount)}{d.booking.discount ? ` · скидка ${rub(d.booking.discount)}` : ''}</span>
        </div>
      )}
      {d.review && (
        <div className="card">
          <span className="label">Отзыв</span>
          <b>{'★'.repeat(d.review.stars)}{'☆'.repeat(5 - d.review.stars)}</b>
          {d.review.text && <span>«{d.review.text}»</span>}
          {d.review.tags?.length > 0 && <span className="note">{d.review.tags.join(', ')}</span>}
          <span className="note">{d.review.hidden ? 'Скрыт' : d.review.disputed ? 'Оспорен — в рейтинг пока не идёт' : 'Виден'}</span>
        </div>
      )}
      {d.target && (
        <div className="card">
          <span className="label">О ком</span>
          {mode === 'admin' ? <a href={`#/admin/user/${d.target.id}`}><b>{d.target.name ?? d.target.phone}</b></a> : <b>{d.target.name ?? d.target.phone}</b>}
          <span className="note">{d.target.status === 'blocked' ? 'Заблокирован' : 'Активен'}{d.target.rating ? ` · ★ ${d.target.rating.toFixed(2)}` : ''}</span>
        </div>
      )}
      {d.ticketId && <a className="btn ghost" href={`#/support/${d.ticketId}`}>Открыть обращение в поддержку</a>}

      {d.status === 'open' ? (
        <div className="card hi">
          <b>Решение</b>
          <label htmlFor="mod-case-note" className="label">Пояснение к решению</label>
          <p id="mod-note-visibility" className="note">Стороны увидят это пояснение после сохранения решения.</p>
          <textarea ref={noteField} id="mod-case-note" className="field" placeholder="Коротко — стороны увидят" maxLength={1000} value={note}
            aria-invalid={!noteValid||!!decisionError} aria-describedby="mod-note-visibility mod-note-limit"
            disabled={writeBusy||selected!==null} onChange={e=>{setNote(e.target.value);setDecisionError('');}}/>
          <p id="mod-note-limit" className="note">{note.length}/1000 символов</p>
          {(!noteValid||decisionError)&&<p role="alert" className="note">{decisionError||'Пояснение не должно превышать 1000 символов.'}</p>}
          <div className="stack">
            {Object.entries(d.decisions as Record<string, string>).map(([k, n]) => (
              <button key={k} className="opt" disabled={busy||selected!==null||!noteValid} onClick={e=>movePreview(k,e.currentTarget)}><b>{n}</b></button>
            ))}
          </div>
          {selected!==null&&Object.prototype.hasOwnProperty.call(d.decisions,selected)&&<div className="card stack"><h2 ref={previewTitle} tabIndex={-1} aria-describedby="mod-note-visibility">Проверьте решение: {d.decisions[selected]}</h2><span style={{whiteSpace:'pre-wrap'}}>{note.trim()||'Без пояснения'}</span><button type="button" className="btn moderator-case-confirm" disabled={busy||!noteValid} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={()=>void mutate({kind:'decide',decision:selected,note:note.trim()})}>Подтвердить и сохранить решение</button><button type="button" className="btn ghost small" disabled={busy} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>movePreview(null,e.currentTarget)}>Вернуться к редактированию</button></div>}
          {d.kind === 'dispute' && <span className="note">Деньги по решению — возврат или доплата — делаются в карточке оплаты заявки.</span>}
        </div>
      ) : (
        <div className="card">
          <b>{d.decisionName}</b>
          {d.decisionNote && <span>{d.decisionNote}</span>}
          <span className="note">{fmtTime(d.decidedAt)}</span>
          {!reopenConfirm?<button type="button" className="btn ghost small" disabled={busy} onClick={()=>setReopenConfirm(true)}>Вернуть в очередь</button>:
            <div className="card stack">
              <b>Вернуть дело №{d.number} в очередь?</b>
              <p>Закрытое дело снова станет открытым. Действие будет внесено в журнал.</p>
              <button type="button" className="btn" disabled={busy} onClick={()=>void mutate({kind:'reopen'})}>Подтвердить повторное открытие</button>
              <button type="button" className="btn ghost small" disabled={busy} onClick={()=>setReopenConfirm(false)}>Отмена</button>
            </div>}
        </div>
      )}
      {d.log.length > 0 && (
        <div className="card">
          <span className="label">Журнал</span>
          {d.log.map((l: any, i: number) => <span key={i} className="note">{fmtTime(l.created_at)} · {({ 'mod.decide': 'решение', 'mod.reopen': 'вернули в очередь', 'mod.priority': 'приоритет', 'mod.chat_open': 'модератор вошёл в чат' } as Record<string, string>)[l.action] ?? l.action}{l.data?.decision ? `: ${d.decisions[l.data.decision] ?? l.data.decision}` : ''}</span>)}
        </div>
      )}
    </main>
  );
}

/** «Оспорить нарушение или блокировку» — открыто всегда; и мои обращения к модератору */
export function Appeal() {
  const {me,mode}=useMe();return <AppealSession key={sessionKey(me?.id,mode)}/>;
}
function AppealSession(){
  const mineRead=usePrivateRead(async()=>({rows:await get<any[]>('/api/my-cases'),at:Date.now()}),'appeals',refreshEvent);
  const mine={...mineRead,data:mineRead.data?.rows??null};
  const fence=useWriteFence();
  const [text,setText]=useState(''),[why,setWhy]=useState('');
  const [sending,setSending]=useState(false),[pending,setPending]=useState<AppealAttempt|null>(null),[message,setMessage]=useState('');
  const busy=sending||!!pending||mine.loading||!!mine.error;
  const full=(why?why+'. '+text:text).trim();
  const limitError=full.length>2000?'Уменьшите текст: с причиной можно отправить не больше 2000 символов.':
    text.trim().length<10?'Добавьте не менее 10 символов описания.':'';
  useEffect(()=>{
    if(!text.trim()||pending||sending)return;
    const beforeUnload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',beforeUnload);
    return ()=>window.removeEventListener('beforeunload',beforeUnload);
  },[text,pending,sending]);
  useEffect(()=>{
    if(!pending||sending||mine.loading||!mine.data)return;
    if(appealEvidence(pending,mine.data)){
      setMessage('В списке появилось обращение или дополнение с таким текстом. Проверьте запись; повтор не требуется.');
      setPending(null);setText('');setWhy('');
    }else setMessage('В последних 50 обращениях подтверждение не найдено. Это не доказывает, что запрос не принят. Не отправляйте его повторно без проверки.');
  },[pending,sending,mine.loading,mine.data]);
  async function send(){
    if(fence.lock.current||!fence.current()||busy||!mine.data||navigator.onLine===false||text.trim().length<10)return;
    const exact=freezeAppeal(why?why+'. '+text:text,mine.data);
    if(exact.text.length>2000)return;
    fence.lock.current=true;setSending(true);setPending(exact);setMessage('');
    let reread=true;
    try{
      const response=await post('/api/appeals',{text:exact.text});
      if(fence.current()&&response?.kind==='appeal'&&typeof response.id==='string'&&typeof response.text==='string'&&(response.text===exact.text||response.text.endsWith('\n— '+exact.text))){
        setPending(null);setText('');setWhy('');setMessage('Обращение сохранено.');
      }
    }catch(error){
      if(fence.current()){
        if(rejectedContentWrite(error)){reread=false;setPending(null);setMessage(error.message||'Обращение отклонено. Уточните описание.');}
        else setMessage('Ответ не получен или не подтверждён. Проверяем список без повторной отправки.');
      }
    }finally{if(fence.current()){if(reread)await mine.reload();if(fence.current())setSending(false);}fence.lock.current=false;}
  }
  const REASONS = ['ДТП', 'Сломалась машина', 'Здоровье', 'Задержали на прошлом заказе', 'Клиент не на месте', 'Не согласен с отзывом', 'Другое'];
  return (
    <main>
      <Back to="profile" label="Назад" />
      <div><h1>Оспорить нарушение</h1><div className="sub">Не согласны с нарушением, ограничением или решением — опишите, что произошло. Модератор разберётся и ответит.</div></div>
      <div className="card" onFocus={e=>keepQueueControlVisible(e.target)}>
        <span className="label">Что произошло</span>
        <div className="row" style={{ gap: 6 }}>{REASONS.map((r) => <button key={r} type="button" className="chip" aria-pressed={why === r} disabled={busy} onClick={() => setWhy(why === r ? '' : r)}>{r}</button>)}</div>
        <label className="stack"><span className="label">Описание обращения</span>
          <textarea className="field" value={text} disabled={busy} maxLength={2000} aria-describedby="appeal-text-limit" onChange={e=>{setText(e.target.value);setMessage('');}} placeholder="Коротко, как было: где, когда, номер заявки, почему не смогли предупредить"/>
        </label>
        <p id="appeal-text-limit" className="note">{full.length} / 2000 (включая выбранную причину){limitError?' · '+limitError:''}</p>
        <button className="btn moderation-own-submit" disabled={busy||!mine.data||!!limitError} onClick={()=>void send()}>Отправить модератору</button>
        {message&&<p role="status">{message}</p>}
        {pending&&!sending&&<button type="button" className="btn ghost small" disabled={mine.loading} onClick={()=>void mine.reload()}>Проверить обращение без повтора</button>}
        <span className="note">Считаются только нарушения, подтверждённые модератором. Неподтверждённые споры никому не идут в минус.</span>
      </div>
      <p className="note" role="status">{mine.loading?'Проверяем мои обращения…':mineRead.data?'Последний подтверждённый список: '+fmtTime(new Date(mineRead.data.at).toISOString()):'Список обращений недоступен'}</p>
      {mine.error&&<div role="alert" className="stack"><span>Не удалось загрузить обращения. Отправка временно заблокирована.</span><button type="button" className="btn ghost small" onClick={()=>void mine.reload()}>Повторить загрузку обращений</button></div>}
      {mine.data?.length===0&&<p>Обращений пока нет.</p>}
      {mine.data && mine.data.length > 0 && (
        <div className="stack">
          <span className="label">Мои обращения к модератору</span>
          {mine.data.map((c: any) => (
            <div key={c.id} className="card">
              <div className="between"><b>{c.kindName} №{c.number}</b><span className={`pill ${c.status === 'open' ? 'warn' : 'good'}`}>{c.status === 'open' ? 'на рассмотрении' : 'решено'}</span></div>
              <span className="note">{c.title} · {fmtTime(c.createdAt)}</span>
              {typeof c.text==='string'&&c.text.trim()&&<details>
                <summary>Текст обращения №{c.number}</summary>
                <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{c.text}</p>
              </details>}
              {c.decisionName && <span>{c.decisionName}{c.decisionNote ? ` — ${c.decisionNote}` : ''}</span>}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}

/** Отзывы обо мне — с «Оспорить отзыв» */
export function MyReviews() {
  const {me,mode}=useMe();return <MyReviewsSession key={sessionKey(me?.id,mode)}/>;
}
function MyReviewsSession(){
  const l=usePrivateRead<any[]>(()=>get('/api/me/reviews'),'reviews',refreshEvent);
  const fence=useWriteFence();
  const [open,setOpen]=useState<string|null>(null),[text,setText]=useState('');
  const [pending,setPending]=useState<{id:string;text:string}|null>(null),[sending,setSending]=useState(false),[message,setMessage]=useState('');
  const [rejection,setRejection]=useState<{id:string;message:string}|null>(null);
  const reviewButtons=useRef(new Map<string,HTMLButtonElement>()),editorRef=useRef<HTMLTextAreaElement>(null);
  const reviewCheckRef=useRef<HTMLButtonElement>(null),reviewStatusRef=useRef<HTMLParagraphElement>(null);
  const focusIntent=useRef<{goal:'editor'|'entry'|'check'|'status';id:string;from:HTMLElement}|null>(null);
  const markFocus=(goal:'editor'|'entry'|'check'|'status',id:string,from:HTMLElement)=>{
    if(document.activeElement===from)focusIntent.current={goal,id,from};
  };
  useEffect(()=>{
    const respect=(e:FocusEvent)=>{
      if(focusIntent.current&&e.target!==focusIntent.current.from&&e.target!==document.body)focusIntent.current=null;
    };
    document.addEventListener('focusin',respect);
    return ()=>document.removeEventListener('focusin',respect);
  },[]);
  useLayoutEffect(()=>{
    const focus=focusIntent.current;
    if(!focus||sending||l.loading)return;
    const target=focus.goal==='editor'?editorRef.current:focus.goal==='entry'?reviewButtons.current.get(focus.id):
      focus.goal==='check'?reviewCheckRef.current:reviewStatusRef.current;
    if(!target||document.activeElement!==focus.from&&document.activeElement!==document.body)return;
    focusIntent.current=null;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest',behavior:'instant'});keepQueueControlVisible(target);
  },[open,rejection,sending,message,l.loading]);
  const busy=sending||!!pending||l.loading||!!l.error;
  useEffect(()=>{
    if(!pending||sending||l.loading||!l.data)return;
    if(reviewEvidence(pending.id,l.data)){
      if(focusIntent.current?.id===pending.id)focusIntent.current.goal='status';
      setMessage('У отзыва подтверждён статус «оспорен». Текст исходной отправки отдельно не подтверждён.');
      setPending(null);setOpen(null);setText('');
    }else{
      if(focusIntent.current?.id===pending.id)focusIntent.current.goal='check';
      setMessage('Оспаривание не подтверждено текущим списком. Не повторяйте автоматически; проверьте мои обращения.');
    }
  },[pending,sending,l.loading,l.data]);
  async function contest(id:string,origin:HTMLElement){
    if(fence.lock.current||!fence.current()||busy||navigator.onLine===false||open!==id||!l.data?.some(r=>r.id===id&&!r.disputed)||text.trim().length<5)return;
    const exact={id,text:text.trim()};
    fence.lock.current=true;markFocus('status',id,origin);
    setSending(true);setPending(exact);setMessage('');setRejection(null);
    let reread=true;
    try{
      await post('/api/reviews/'+encodeURIComponent(id)+'/contest',{text:exact.text});
      if(fence.current())setMessage('Ответ получен. Проверяем статус исходного отзыва.');
    }catch(error){
      if(fence.current()){
        if(rejectedContentWrite(error)){
          reread=false;setPending(null);setRejection({id,message:error.message||'Оспаривание отклонено. Уточните текст.'});
          if(focusIntent.current?.id===id)focusIntent.current.goal='editor';
        }else setMessage('Результат неизвестен. Проверяем отзыв без повторной отправки.');
      }
    }finally{if(fence.current()){if(reread)await l.reload();if(fence.current()){
      if(reread&&!l.data&&focusIntent.current?.id===id)focusIntent.current.goal='check';
      setSending(false);
    }}fence.lock.current=false;}
  }
  return (
    <main>
      <Back to="profile" label="Назад" />
      <div><h1>Отзывы обо мне</h1><div className="sub">Вес отзыва зависит от рейтинга автора. Оспоренный отзыв не идёт в рейтинг, пока модератор не решит.</div></div>
      {message&&<p ref={reviewStatusRef} tabIndex={-1} role="status">{message}</p>}
      {pending&&!sending&&<div className="stack"><button ref={reviewCheckRef} type="button" className="btn ghost small" aria-disabled={l.loading} onClick={e=>{if(!l.loading){markFocus('status',pending.id,e.currentTarget);void l.reload();}}}>Проверить отзыв без повтора</button><a className="note" href="#/appeal">Мои обращения</a></div>}
      {!l.data ? <div className="stack"><Loading error={l.error}/>{l.error&&<button type="button" className="btn ghost small" onClick={()=>void l.reload()}>Повторить загрузку отзывов</button>}</div> : !l.data.length ? <div className="empty">Отзывов пока нет</div> : l.data.map((r: any) => (
        <div key={r.id} className="card" onFocus={e=>keepQueueControlVisible(e.target)}>
          <div className="between"><b>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</b><span className="note">{fmtTime(r.created_at)}</span></div>
          {r.text && <span>«{r.text}»</span>}
          {r.tags?.length > 0 && <span className="note">{r.tags.join(', ')}</span>}
          <span className="note">{r.author_name ?? 'Автор'}{r.disputed ? ' · оспорен, ждёт модератора' : ''}</span>
          {!r.disputed && (open === r.id ? (
            <div className="stack">
              <label className="stack"><span className="label">Причина оспаривания отзыва</span>
                <textarea ref={editorRef} className="field" value={text} disabled={busy} maxLength={1000}
                  aria-describedby={rejection?.id===r.id?'review-contest-error':undefined} onChange={e=>{setText(e.target.value);setRejection(null);}} placeholder="Почему отзыв несправедлив"/>
              </label>
              {rejection?.id===r.id&&<p id="review-contest-error" role="alert">{rejection.message}</p>}
              <div className="grid2">
                <button className="btn small moderation-own-submit" disabled={busy||text.trim().length<5} onClick={e=>void contest(r.id,e.currentTarget)}>Оспорить</button>
                <button className="btn ghost small" disabled={busy} onClick={e=>{markFocus('entry',r.id,e.currentTarget);setOpen(null);setText('');setRejection(null);}}>Отмена</button>
              </div>
            </div>
          ) : <button ref={node=>{if(node)reviewButtons.current.set(r.id,node);else reviewButtons.current.delete(r.id);}}
            className="btn ghost small" disabled={busy} onClick={e=>{markFocus('editor',r.id,e.currentTarget);setText('');setRejection(null);setOpen(r.id);}}>Оспорить отзыв</button>)}
        </div>
      ))}
    </main>
  );
}
