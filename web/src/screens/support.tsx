import { NotificationHistory } from './notificationHistory.tsx';
// Поддержка: список обращений, переписка, новое обращение (по заявке или без). Для сотрудников — то же, плюс «Закрыть».

import { useEffect, useRef, useState } from 'react';
import { get, post, fmtTime, fmtPhone, onEvent, rub, getToken } from '../api.ts';

const ENTRY_KIND: Record<string, string> = {
  earning: 'Начислено за заявку', payout: 'Выплата', adjustment: 'Корректировка', refund_charge: 'Удержание за возврат',
  cash_commission: 'Комиссия с наличных', cash_commission_paid: 'Комиссия оплачена',
};
import { useLoad, useAction, useMe, Loading, Back, go } from '../ui.tsx';
import {SupportDiagnosticThreadPanel} from './supportDiagnosticThreadPanel.tsx';
import {readDiagnosticOrigin,diagnosticOriginQuery,type DiagnosticOrigin} from './supportDiagnosticOrigin.ts';

/** A completed old-session request may not navigate or broadcast in a new one. */
function useSupportSessionAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  return alive;
}

export function SupportList() {
  const { me } = useMe();
  return <SupportListSession key={me?.id ?? 'guest'} />;
}

function SupportListSession() {
  return <main className="support-list-page">
    <Back to="profile" />
    <div className="between support-list-header"><h1>Поддержка</h1><button type="button" className="btn small" onClick={()=>go('support/new')}>Написать</button></div>
    <span className="note">Обращение сохраняется в личном кабинете. Первый ответ специалиста — в течение часа; если ответ задерживается, обращение передаётся администратору.</span>
    <SupportPagedList staff={false}/>
  </main>;
}

export function SupportNew() {
  const { me, mode } = useMe();
  const query = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const orderId = query.get('order') ?? undefined;
  const deliveryId = query.get('delivery') ?? undefined;
  const deliveryContext = deliveryId !== undefined;
  const validDelivery = deliveryContext && !query.has('order') && mode==='courier' && !!me?.roles.includes('courier') && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deliveryId??'');
  // Reject malformed or mixed context instead of silently creating an unrelated ticket.
  if(deliveryContext&&!validDelivery)return <main><Back to="support"/><h1>Написать в поддержку</h1><p role="alert">Не удалось определить доступную доставку. Откройте её карточку повторно.</p><a href="#/courier/jobs">Мои доставки</a></main>;
  const origin=orderId||deliveryContext?null:readDiagnosticOrigin(location.hash);
  return <SupportNewSession key={(me?.id ?? 'guest') + ':' + mode + ':' + (orderId ?? '') + ':' + (deliveryId ?? '') + ':' + (origin ?? '')} orderId={orderId} deliveryId={deliveryId} origin={origin} />;
}

function SupportNewSession({ orderId,deliveryId,origin }: { orderId?: string;deliveryId?: string;origin:DiagnosticOrigin|null }) {
  const alive = useSupportSessionAlive();
  const topics = useLoad(() => get('/api/support/topics'), []);
  const capability = useLoad(() => orderId||deliveryId ? Promise.resolve({enabled:false}) :
    get<{enabled:boolean}>('/api/support/technical-capability'), [orderId,deliveryId]);
  const delivery=useLoad(()=>deliveryId?get<{id:string;orderNumber:number}>('/api/courier/jobs/'+encodeURIComponent(deliveryId)):Promise.resolve(null),[deliveryId]);
  const confirmedDelivery=!!deliveryId&&!delivery.error&&delivery.data?.id===deliveryId&&Number.isSafeInteger(delivery.data?.orderNumber)&&Number(delivery.data?.orderNumber)>0;
  const sessionToken = useRef(getToken());
  const pending = useRef<{reportKey:string;text:string}|null>(null);
  const [uncertain,setUncertain] = useState(false);
  const [localError,setLocalError] = useState('');
  const { busy, run } = useAction();
  // Backend deduplicates order-linked tickets, but not standalone requests.
  // A synchronous lock prevents two near-simultaneous taps making two tickets
  // before React's busy state has had a chance to re-render the button.
  const sendingRef = useRef(false);
  const [topic, setTopic] = useState(deliveryId?'Проблема с доставкой':origin?'Не работает приложение':'');
  const [text, setText] = useState('');
  const technical = !orderId && !deliveryId && topic==='Не работает приложение';
  const capabilityKnown = capability.data?.enabled===true || capability.data?.enabled===false;
  return (
    <main>
      {deliveryId?<a className="note" href={'#/courier/jobs/'+encodeURIComponent(deliveryId)}>← Вернуться к доставке</a>:<Back to={orderId ? `order/${orderId}` : 'support'} />}
      <h1>{orderId ? 'Позвать поддержку' : 'Написать в поддержку'}</h1>
      {deliveryId&&(confirmedDelivery?<p className="note">Обращение по доставке №{delivery.data!.orderNumber}</p>:
        <div className="stack" role={delivery.error||delivery.data?'alert':'status'}>
          <span>{delivery.error||delivery.data?'Не удалось подтвердить доступ к доставке. Отправка недоступна.':'Проверяем доставку…'}</span>
          {(delivery.error||delivery.data)&&<button type="button" className="btn ghost small" onClick={()=>void delivery.reload()}>Повторить проверку доставки</button>}
        </div>)}
      {(topics.error || (topics.data && (!Array.isArray(topics.data) || topics.data.length === 0))) && <div className="stack" role="alert">
        <span className="note">{topics.error ? `Не удалось загрузить темы обращений: ${topics.error}` : 'Доступных тем обращения пока нет. Попробуйте обновить список.'}</span>
        <button type="button" className="btn ghost small" onClick={() => void topics.reload()}>Повторить загрузку тем</button>
      </div>}
      {!topics.data && !topics.error && <span className="note" role="status">Получаем доступные темы поддержки…</span>}
      <div className="row" role="group" aria-label="Тема обращения">{(Array.isArray(topics.data) ? topics.data : []).map((t: string) =>
        <button type="button" key={t} className="chip" disabled={busy || uncertain} aria-pressed={topic === t} onClick={() => setTopic(t)}>{t}</button>)}</div>
      <textarea className="field" aria-label="Описание проблемы" disabled={busy || uncertain} maxLength={2000} placeholder="Что случилось — коротко" value={text} onChange={(e) => setText(e.target.value)} />
      {technical && !capabilityKnown && !uncertain && <div className="stack" role="status">
        <span className="note">Проверяем доступность безопасной отправки.</span>
        {capability.error && <button type="button" className="btn ghost small" onClick={()=>void capability.reload()}>Повторить проверку</button>}
      </div>}
      {uncertain && <p className="note" role="alert">Ответ не подтверждён. Повторите отправку этого обращения. Не создавайте новое, пока не проверите список обращений.</p>}
      {localError && <p className="note" role="alert">{localError}</p>}
      <button type="button" className="btn" disabled={busy || (!!deliveryId&&!confirmedDelivery) || !Array.isArray(topics.data) || !topics.data.includes(topic) || text.trim().length < 3 || (technical&&!capabilityKnown&&!uncertain)} onClick={async () => {
        if (sendingRef.current || (deliveryId&&!confirmedDelivery) || !sessionToken.current || getToken()!==sessionToken.current) return;
        sendingRef.current = true;
        setLocalError('');
        try {
          const useRetry = technical && (pending.current!==null || capability.data?.enabled===true);
          if(technical&&!useRetry&&capability.data?.enabled!==false)return;
          if(useRetry && !pending.current){
            if(typeof globalThis.crypto?.randomUUID!=='function'){
              setLocalError('Безопасная отправка недоступна в этом браузере.');
              return;
            }
            pending.current={reportKey:globalThis.crypto.randomUUID(),text:text.trim()};
          }
          const payload=pending.current;
          const r = await run(() => useRetry && payload
            ? post('/api/support/technical-report',payload)
            : post('/api/support',{topic,text:text.trim(),...(orderId ? {orderId} : {}),...(deliveryId ? {deliveryId} : {})}), 'Обращение зарегистрировано');
          if (!alive.current || getToken()!==sessionToken.current) return;
          if(r && typeof r.id==='string' && /^[0-9a-f-]{36}$/.test(r.id)){
            pending.current=null;
            setUncertain(false);
            location.replace(`#/support/${r.id}`+(useRetry?diagnosticOriginQuery(origin):''));
          }else if(useRetry)setUncertain(true);
        } finally { sendingRef.current = false; }
      }}>{uncertain?'Повторить отправку':'Отправить'}</button>
    </main>
  );
}

export function SupportThread({ id }: { id: string }) {
  const { me, mode } = useMe();
  // Old GET/POST and sensitive drafts remain in an unmounted session only.
  return <SupportThreadSession key={(me?.id ?? 'guest') + ':' + mode + ':' + id} id={id} />;
}

function SupportThreadSession({ id }: { id: string }) {
  const alive = useSupportSessionAlive();
  const { me, mode } = useMe();
  const th = useLoad(() => get(`/api/support/${id}`), [id], (e) => e.type === 'support' && e.ticketId === id);
  const { busy, run } = useAction();
  const [text, setText] = useState('');
  const sendingRef = useRef(false);
  const closingRef = useRef(false);
  const closedRef = useRef(false);
  const [closedConfirmed, setClosedConfirmed] = useState(false);
  const sessionToken = useRef(getToken());
  const current = () => alive.current && !!sessionToken.current && getToken() === sessionToken.current;
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastMessageCount = useRef(0);
  const [newReply, setNewReply] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [closeUncertain, setCloseUncertain] = useState(false);
  const [sendUncertain, setSendUncertain] = useState(false);
  const [reviewedSend, setReviewedSend] = useState(false);
  const messageCount = th.data?.messages?.length ?? 0;
  useEffect(() => {
    if (!box.current) return;
    if (following.current || lastMessageCount.current === 0) {
      box.current.scrollTo(0, box.current.scrollHeight);
      setNewReply(false);
    } else if (messageCount > lastMessageCount.current) {
      setNewReply(true);
    }
    lastMessageCount.current = messageCount;
  }, [messageCount]);
  // useLoad already owns the matching support event subscription. A second
  // subscription used to launch two competing GETs for each single event.
  const staff = mode === 'admin' || mode === 'moderator';
  const backTo = mode === 'moderator' ? 'moderation/support' : staff ? 'admin/section/support' : 'support';
  if (!th.data) return <main><Back to={backTo} /><div className="stack">
    <Loading error={th.error} />
    {th.error && <button type="button" className="btn ghost small"
      onClick={() => void th.reload()}>Повторить загрузку переписки</button>}
  </div></main>;
  const t = th.data;
  const isOpen = t.status === 'open' && !closedConfirmed;
  const courierDelivery=t.delivery?.id&&mode==='courier'&&me?.roles.includes('courier')&&!staff?t.delivery.id:null;
  return (
    <main>
      <Back to={backTo} />
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1>№{t.number} · {t.topic}</h1>
          <div className="sub">{fmtTime(t.createdAt)}{t.order ? ` · заявка №${t.order.number}` : ''}{t.delivery?.number != null ? ` · доставка №${t.delivery.number}` : ''}</div>
        </div>
        <span className={`pill ${isOpen ? 'accent' : ''}`}>{isOpen ? 'Открыто' : 'Закрыто'}</span>
      </div>
      {staff && <div className="stack" style={{gap:4}}>
        <span className="note">Ответственный: {t.assignee?.name || (t.assignee?.id ? 'Сотрудник поддержки' : 'Не назначен')}</span>
        {t.firstStaffReplyAt ? <span className="note">Первый ответ: {fmtTime(t.firstStaffReplyAt)}</span> : isOpen && t.slaDeadlineAt ? <span className="note">Срок первого ответа: {fmtTime(t.slaDeadlineAt)}{t.slaOverdueAt ? ' · просрочен' : ''}</span> : null}
      </div>}
      {th.error && <div role="alert" className="stack">
        <span className="note">Не удалось обновить переписку. Показаны последние полученные сообщения.</span>
        <button type="button" className="btn ghost small" onClick={()=>void th.reload()}>Повторить обновление переписки</button>
      </div>}
      <div className="row">
        {t.order && <a className="btn ghost small" href={`#/order/${t.order.id}`}>Открыть заявку</a>}
        {courierDelivery&&<a className="btn ghost small" href={'#/courier/jobs/'+encodeURIComponent(courierDelivery)}>Вернуться к доставке</a>}
        {mode === 'admin' && t.author && <a className="btn ghost small" href={`#/admin/user/${t.author.id}`}>{t.author.name ?? fmtPhone(t.author.phone)} — карточка</a>}
      </div>
      {t.entry && mode !== 'moderator' && (
        <div className="card flat" style={{ gap: 4 }}>
          <span className="label">Операция №{t.entry.id}{t.entry.order_number ? ` · заявка №${t.entry.order_number}` : ''}</span>
          <div className="between"><b>{ENTRY_KIND[t.entry.kind] ?? t.entry.kind}</b><b>{t.entry.amount >= 0 ? '+' : '−'}{rub(Math.abs(t.entry.amount))}</b></div>
          <span className="note">{fmtTime(t.entry.created_at)}{t.entry.note ? ` · ${t.entry.note}` : ''}</span>
          {staff && <span className="note">Исправить — в карточке исполнителя: «Начислить» или «Списать» с причиной.</span>}
        </div>
      )}
      <div className="card">
        <div className="msgs" ref={box} onScroll={()=>{const el=box.current;if(!el)return;following.current=el.scrollHeight-el.scrollTop-el.clientHeight<48;if(following.current)setNewReply(false);}}>
          {t.messages.map((m: any) => {
            const sys = !m.sender_id;
            const mine = m.sender_id === me?.id;
            return (
              <div key={m.id} className={`msg ${sys ? 'sys' : mine ? 'me' : ''}`}>
                {!sys && !mine && <span className="n">{m.from_staff ? 'Поддержка' : m.sender_name ?? 'Пользователь'}</span>}
                <span className="b">{m.body}</span>
                {m.created_at && <time className="note" dateTime={m.created_at}>{fmtTime(m.created_at)}</time>}
              </div>
            );
          })}
        </div>
        {newReply && <button type="button" className="btn ghost small" onClick={()=>{following.current=true;box.current?.scrollTo(0,box.current.scrollHeight);setNewReply(false);}}>Новый ответ — перейти вниз</button>}
        {isOpen && (
          <form className="compose" onSubmit={async (e) => {
            e.preventDefault();
            if (sendingRef.current || closingRef.current || closedRef.current || !current() || busy || (sendUncertain && !reviewedSend) || closeUncertain || !text.trim()) return;
            sendingRef.current = true;
            const submitted = text;
            try {
              const posted = await run(() => post(`/api/support/${id}/messages`, { body: submitted }), null);
              if (posted && current()) {
                setSendUncertain(false);
                setReviewedSend(false);
                following.current=true;
                setText(draft => draft === submitted ? '' : draft);
                void th.reload();
              } else if(current()) {
                setSendUncertain(true);
                setReviewedSend(false);
              }
              // On an uncertain timeout the original draft remains visible;
              // never auto-POST the same message a second time.
            } finally { sendingRef.current = false; }
          }}>
            <input className="field" aria-label="Сообщение поддержке" placeholder="Сообщение" value={text} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn small" aria-label="Отправить сообщение" disabled={busy || closeUncertain || (sendUncertain && !reviewedSend) || !text.trim()}>➤</button>
          </form>
        )}
        {isOpen && sendUncertain && <div className="stack" role="alert">
          <span className="note">Отправка не подтверждена. Сверьте переписку: если сообщение уже есть, не отправляйте его повторно.</span>
          <button type="button" className="btn ghost small" disabled={busy} onClick={async()=>{const fresh=await run(()=>get(`/api/support/${id}`),null);if(fresh&&current()){th.setData(fresh);setReviewedSend(true);}}}>Сверить переписку</button>
          {reviewedSend && <span className="note">Проверьте ленту перед повтором. Автоматического повтора нет.</span>}
        </div>}
      </div>
      {t.diagnosticCapability?.read === true && mode !== 'moderator' &&
        <SupportDiagnosticThreadPanel key={readDiagnosticOrigin(location.hash)??'support'} id={id} origin={readDiagnosticOrigin(location.hash)??undefined} canAttach={t.diagnosticCapability.attach === true && isOpen}/>}
      {isOpen && !confirmClose && !closeUncertain && <button type="button" className="btn ghost" disabled={busy} onClick={()=>setConfirmClose(true)}>{staff ? 'Закрыть обращение' : 'Вопрос решён — закрыть'}</button>}
      {isOpen && confirmClose && <div className="stack" role="group" aria-label="Подтверждение закрытия">
      <span className="note">Закрыть обращение? Новые сообщения в нём станут недоступны.</span>
      <button type="button" className="btn ghost" disabled={busy} onClick={()=>setConfirmClose(false)}>Отмена</button>
      <button type="button" className="btn ghost" disabled={busy} onClick={async () => {
        if (closingRef.current || sendingRef.current || closedRef.current || !current() || busy) return;
        closingRef.current = true;
        try {
          const closed = await run(() => post(`/api/support/${id}/close`), 'Обращение закрыто');
          if (closed && current()) {
            closedRef.current = true;
            setClosedConfirmed(true);
            void th.reload();
          } else if(current()) {
            setCloseUncertain(true);
            setConfirmClose(false);
          }
        } finally { closingRef.current = false; }
      }}>Подтвердить закрытие</button></div>}
      {isOpen && closeUncertain && <div className="stack" role="alert"><span className="note">Закрытие не подтверждено. Сначала проверьте актуальное состояние.</span><button type="button" className="btn ghost small" disabled={busy} onClick={async()=>{const fresh=await run(()=>get(`/api/support/${id}`),null);if(fresh&&current()){th.setData(fresh);if(fresh.status==='closed'){closedRef.current=true;setClosedConfirmed(true);}setCloseUncertain(false);}}}>Проверить состояние обращения</button></div>}
      {(t.status === 'closed' || closedConfirmed) && <button className="btn" onClick={() => go(t.order ? `support/new?order=${t.order.id}` : courierDelivery?'support/new?delivery='+encodeURIComponent(courierDelivery):'support/new')}>Новое обращение</button>}
    </main>
  );
}

/** Очередь обращений для сотрудников */
export function SupportQueue() {
  const {me,mode}=useMe();
  return <SupportPagedList key={(me?.id??'guest')+':'+mode} staff/>;
}

type SupportStatus='open'|'closed';
type SupportRow={id:string;number:number;topic:string;status:SupportStatus;order_number?:number;
  delivery_number?:number;name?:string;phone?:string;assignee_name?:string;last?:string;
  created_at:string;updated_at:string;sla_deadline_at?:string;first_pending:boolean;overdue:boolean;waiting?:boolean};
type SupportPage={status:SupportStatus;page:number;pageSize:number;total:number;items:SupportRow[];serverNow:string};

function SupportPagedList({staff}:{staff:boolean}){
  const {me}=useMe();
  // Back/forward restores only the list entry for the same signed-in actor.
  const saved = !staff && me?.id && history.state?.supportList?.actor===me.id ? history.state.supportList : null;
  const [status,setStatus]=useState<SupportStatus>(saved?.status==='closed'?'closed':'open');
  const [page,setPage]=useState(Number.isSafeInteger(saved?.page)&&saved.page>0?saved.page:1);
  const [draft,setDraft]=useState(typeof saved?.draft==='string'?saved.draft:'');
  const [number,setNumber]=useState(typeof saved?.number==='string'?saved.number:'');
  const [overdue,setOverdue]=useState(saved?.overdue===true);
  const [assignment,setAssignment]=useState<'all'|'mine'|'unassigned'>('all');
  const [assigneeDraft,setAssigneeDraft]=useState('');
  const [assigneeName,setAssigneeName]=useState('');
  useEffect(()=>{
    if(staff||!me?.id||!/^#\/support(?:\?|$)/.test(location.hash))return;
    history.replaceState({...history.state,supportList:{actor:me.id,status,page,draft,number,overdue}},'');
  },[staff,me?.id,status,page,draft,number,overdue]);
  const select=(next:SupportStatus)=>{setStatus(next);setPage(1);setOverdue(false);};
  return <div className="stack">
    <div className="grid2">
      <button type="button" className="seg" aria-pressed={status==='open'} onClick={()=>select('open')}>Открытые</button>
      <button type="button" className="seg" aria-pressed={status==='closed'} onClick={()=>select('closed')}>Закрытые</button>
    </div>
    {status==='open'&&<label className="row"><input type="checkbox" checked={overdue}
      onChange={e=>{setOverdue(e.target.checked);setPage(1);}}/> Просрочен первый ответ</label>}
    {staff && <label className="stack">Ответственный<select className="field" value={assignment} onChange={e=>{setAssignment(e.target.value as typeof assignment);setPage(1);}}><option value="all">Все обращения</option><option value="mine">Мои</option><option value="unassigned">Без ответственного</option></select></label>}
    <form className="stack" onSubmit={e=>{e.preventDefault();setNumber(draft);setAssigneeName(assigneeDraft.trim());setPage(1);}}>
      <label className="stack">Номер обращения, заявки или доставки
        <input className="field" type="search" inputMode="numeric" value={draft}
          onChange={e=>setDraft(e.target.value.replace(/\D/g,'').slice(0,10))}/>
      </label>
      {staff&&<label className="stack">Имя ответственного<input className="field" type="search" maxLength={120} value={assigneeDraft} onChange={e=>setAssigneeDraft(e.target.value)}/></label>}
      <div className="row"><button type="submit" className="btn ghost small">Найти</button>
        {(draft||number||assigneeDraft||assigneeName)&&<button type="button" className="btn ghost small" onClick={()=>{setDraft('');setNumber('');setAssigneeDraft('');setAssigneeName('');setPage(1);}}>Сбросить</button>}</div>
    </form>
    <SupportPageResults key={JSON.stringify([staff,status,page,number,overdue,assignment,assigneeName])}
      staff={staff} status={status} page={page} number={number} overdue={overdue} assignment={assignment} assigneeName={assigneeName} move={setPage}/>
  </div>;
}

function SupportPageResults({staff,status,page,number,overdue,assignment,assigneeName,move}:{staff:boolean;status:SupportStatus;page:number;number:string;overdue:boolean;assignment:'all'|'mine'|'unassigned';assigneeName:string;move:(n:number)=>void}){
  const [revision,setRevision]=useState(0);
  const [result,setResult]=useState<{revision:number;data:SupportPage|null;error:boolean}|null>(null);
  const path=(staff?'/api/admin/support/page':'/api/support/page')+'?'+new URLSearchParams({status,page:String(page),q:number,overdue:overdue?'1':'0',...(staff&&assignment!=='all'?{assignment}:{}),...(staff&&assigneeName?{assigneeName}:{})});
  useEffect(()=>{
    let live=true;
    get<SupportPage>(path).then(data=>{
      if(!data||data.status!==status||data.page!==page||data.pageSize!==30||
         !Number.isSafeInteger(data.total)||data.total<0||!Array.isArray(data.items)||
         data.items.length>30||data.items.length>data.total||!Number.isFinite(Date.parse(data.serverNow)))
        throw Error('Invalid support page');
      if(live)setResult({revision,data,error:false});
    }).catch(()=>{if(live)setResult({revision,data:null,error:true});});
    return ()=>{live=false;};
  },[path,revision]);
  useEffect(()=>{
    const refresh=()=>setRevision(r=>r+1);
    const stop=onEvent(e=>{if(e.type==='support'||e.type==='connection_restored')refresh();});
    // Time alone can make a ticket overdue, even before escalation broadcasts.
    const timer=status==='open'?window.setInterval(refresh,60000):undefined;
    return ()=>{stop();if(timer!==undefined)window.clearInterval(timer);};
  },[status]);
  const current=result?.revision===revision?result:null;
  const lastPage=current?.data?Math.max(1,Math.ceil(current.data.total/current.data.pageSize)):null;
  useEffect(()=>{if(lastPage!==null&&page>lastPage)move(lastPage);},[lastPage,page,move]);
  if(!current)return <Loading/>;
  if(current.error||!current.data)return <div className="stack" role="alert">
    Не удалось загрузить обращения
    <button type="button" className="btn ghost small" onClick={()=>setRevision(r=>r+1)}>Повторить загрузку {staff?'очереди':'обращений'}</button>
  </div>;
  const {total,items,pageSize,serverNow}=current.data;
  const pages=Math.max(1,Math.ceil(total/pageSize));
  const now=Date.parse(serverNow);
  if(page>pages)return <p className="note" role="status">Список изменился. Открываем последнюю доступную страницу…</p>;
  return <>
    <p className="note" role="status">Найдено: {total} · страница {page} из {pages}</p>
    {items.length?<div className="rows">{items.map(t=>{
      const created=Date.parse(t.created_at);
      const minutes=Number.isFinite(created)?Math.max(0,Math.floor((now-created)/60000)):null;
      const wait=t.first_pending&&t.status==='open'&&minutes!==null;
      return <a key={t.id} href={'#/support/'+encodeURIComponent(t.id)} className="list-item">
        <div className="stack" style={{gap:2}}>
          <b>№{t.number} · {t.topic}{t.order_number? ` · заявка №${t.order_number}`:''}{t.delivery_number!=null?` · доставка №${t.delivery_number}`:''}</b>
          <span className="note">{staff&&(t.name??fmtPhone(t.phone??''))}{staff?' · ':''}{fmtTime(t.updated_at)} · {t.last?.slice(0,60)}</span>
          {wait&&<span className="note">Первый ответ: ожидание {Math.floor(minutes/60)} ч {minutes%60} мин</span>}
          {wait&&t.sla_deadline_at&&<span className="note">Срок ответа: {fmtTime(t.sla_deadline_at)}</span>}
        </div>
        <div className="stack" style={{gap:2}}>
          {t.overdue?<span className="pill warn">Просрочено</span>:t.status==='open'&&(t.first_pending||t.waiting)?
            <span className="pill warn">Ждёт ответа</span>:<span className="pill">{t.status==='open'?'Открыто':'Закрыто'}</span>}
          {staff&&t.assignee_name&&<span className="note">{t.assignee_name}</span>}
        </div>
      </a>;
    })}</div>:<div className="empty">{page>pages?'Страница больше недоступна. Вернитесь к началу списка.':'Обращений по выбранным условиям нет'}</div>}
    <div className="row">
      <button type="button" className="btn ghost small" disabled={page===1} onClick={()=>move(Math.min(pages,page-1))}>Предыдущая страница</button>
      <button type="button" className="btn ghost small" disabled={page>=pages} onClick={()=>move(page+1)}>Следующая страница</button>
    </div>
  </>;
}

// Уведомления -----------------------------------------------------------------

export function useUnread() {
  const { me } = useMe();
  const actor=me?.id??null;
  const [count,setCount]=useState<{actor:string|null;n:number}>({actor:null,n:0});
  useEffect(() => {
    let active=true;
    let generation=0;
    let timer:number|undefined;
    setCount({actor,n:0});
    if(!actor)return ()=>{active=false;};
    const load=()=>{
      if(!active)return;
      const current=++generation;
      // Only the global unread count is needed by the header. Older
      // servers ignore limit; the cursor API returns at most one row.
      void get('/api/me/notifications?limit=1')
        .then((result:{unread:number})=>{
          if(active&&current===generation&&Number.isSafeInteger(result.unread))
            setCount({actor,n:Math.max(0,result.unread)});
        }).catch(()=>{/* Keep the last confirmed count for this account. */});
    };
    const schedule=()=>{
      if(!active||timer!==undefined)return;
      timer=window.setTimeout(()=>{timer=undefined;load();},250);
    };
    load();
    const stop=onEvent(schedule);
    window.addEventListener('traksos:notifications-read',schedule);
    window.addEventListener('online',schedule);
    window.addEventListener('focus',schedule);
    return ()=>{
      active=false;stop();
      if(timer!==undefined)window.clearTimeout(timer);
      window.removeEventListener('traksos:notifications-read',schedule);
      window.removeEventListener('online',schedule);
      window.removeEventListener('focus',schedule);
    };
  },[actor]);
  return count.actor===actor?count.n:0;
}

export function Notifications() {
  const { me } = useMe();
  return <NotificationsSession key={me?.id ?? 'guest'} />;
}

function NotificationsSession() {
  return <NotificationHistory />;
}
