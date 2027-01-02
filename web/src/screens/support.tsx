import {canReportCourierPickupIssue,readCourierPickupReason} from './courierPickupSupport20261216.ts';
import { NotificationHistory } from './notificationHistory.tsx';
// Поддержка: список обращений, переписка, новое обращение (по заявке или без). Для сотрудников — то же, плюс «Закрыть».

import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { get, post, fmtTime, fmtPhone, onEvent, rub, getToken, getSessionEpoch, ApiError } from '../api.ts';

const ENTRY_KIND: Record<string, string> = {
  earning: 'Начислено за заявку', payout: 'Выплата', adjustment: 'Корректировка', refund_charge: 'Удержание за возврат',
  cash_commission: 'Комиссия с наличных', cash_commission_paid: 'Комиссия оплачена',
};
import { useLoad, useAction, useMe, useToast, Loading, Back, go } from '../ui.tsx';
import {SupportDiagnosticThreadPanel} from './supportDiagnosticThreadPanel.tsx';
import {readDiagnosticOrigin,diagnosticOriginQuery,type DiagnosticOrigin} from './supportDiagnosticOrigin.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {rememberSupportList,restoredSupportList} from './supportListReturn20261213.ts';

/** Older WebViews may expose getRandomValues but not randomUUID. */
function newSupportReportKey(): string | null {
  const crypto = globalThis.crypto;
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  if (typeof crypto?.getRandomValues !== 'function') return null;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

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
    <span className="note">Обращение сохраняется в личном кабинете. Первый ответ специалиста — в течение часа; если ответ задерживается, администратор получит уведомление о просрочке.</span>
    <a className="btn ghost" href="#/support/new?idea=1">Предложить улучшение</a>
    <SupportPagedList staff={false}/>
  </main>;
}

export function SupportNew() {
  const { me, mode } = useMe();
  const query = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const orderId = query.get('order') ?? undefined;
  const deliveryId = query.get('delivery') ?? undefined;
  const deliveryContext = deliveryId !== undefined;
  const pickupIssue = readCourierPickupReason(query.get('pickupIssue'));
  const invalidPickupIssue = query.has('pickupIssue') && (!deliveryContext || !pickupIssue || query.getAll('pickupIssue').length!==1);
  const validDelivery = deliveryContext && !query.has('order') && mode==='courier' && !!me?.roles.includes('courier') && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deliveryId??'');
  // Reject malformed or mixed context instead of silently creating an unrelated ticket.
  if((deliveryContext&&!validDelivery)||invalidPickupIssue)return <main><Back to="support"/><h1>Написать в поддержку</h1><p role="alert">Не удалось определить доступную доставку. Откройте её карточку повторно.</p><a href="#/courier/jobs">Мои доставки</a></main>;
  const idea = !orderId && !deliveryContext && query.toString()==='idea=1';
  const origin=orderId||deliveryContext?null:readDiagnosticOrigin(location.hash);
  return <SupportNewSession key={(me?.id ?? 'guest') + ':' + mode + ':' + (orderId ?? '') + ':' + (deliveryId ?? '') + ':' + (pickupIssue?.id ?? '') + ':' + (origin ?? '') + ':' + idea} idea={idea} orderId={orderId} deliveryId={deliveryId} pickupDraft={pickupIssue?.draft} origin={origin} />;
}

function SupportNewSession({ orderId,deliveryId,pickupDraft,origin,idea }: { idea:boolean;orderId?: string;deliveryId?: string;pickupDraft?:string;origin:DiagnosticOrigin|null }) {
  const alive = useSupportSessionAlive();
  const topics = useLoad(async () => {
    if (idea) return ['Предложение по TrakSOS'];
    const value = await get<unknown>('/api/support/topics');
    if (!Array.isArray(value) || !value.every(t => typeof t === 'string')) throw Error('Некорректный список тем');
    return value as string[];
  }, []);
  const capability = useLoad(() => idea||orderId||deliveryId ? Promise.resolve({enabled:false}) :
    get<{enabled:boolean}>('/api/support/technical-capability'), [orderId,deliveryId]);
  const delivery=useLoad(()=>deliveryId?get<{id:string;orderNumber:number;status?:string}>('/api/courier/jobs/'+encodeURIComponent(deliveryId)):Promise.resolve(null),[deliveryId]);
  const confirmedDelivery=!!deliveryId&&!delivery.error&&delivery.data?.id===deliveryId&&Number.isSafeInteger(delivery.data?.orderNumber)&&Number(delivery.data?.orderNumber)>0;
  const pickupStageConfirmed = !pickupDraft || canReportCourierPickupIssue(delivery.data?.status,confirmedDelivery&&!delivery.loading);
  const sessionToken = useRef(getToken());
  const pending = useRef<{reportKey:string;text:string}|null>(null);
  const [uncertain,setUncertain] = useState(false);
  const [ordinaryUnconfirmed,setOrdinaryUnconfirmed] = useState(false);
  const [localError,setLocalError] = useState('');
  const { busy, run } = useAction();
  const toast = useToast();
  // Backend deduplicates order-linked tickets, but not standalone requests.
  // A synchronous lock prevents two near-simultaneous taps making two tickets
  // before React's busy state has had a chance to re-render the button.
  const sendingRef = useRef(false);
  const [topic, setTopic] = useState(idea?'Предложение по TrakSOS':deliveryId?'Проблема с доставкой':origin?'Не работает приложение':'');
  const [draftText, setText] = useState<string|null>(null);
  const text = draftText ?? (pickupStageConfirmed?pickupDraft ?? '':'');
  const technical = !orderId && !deliveryId && topic==='Не работает приложение';
  const capabilityKnown = capability.data?.enabled===true || capability.data?.enabled===false;
  return (
    <main>
      {deliveryId?<a className="note" href={'#/courier/jobs/'+encodeURIComponent(deliveryId)}>← Вернуться к доставке</a>:<Back to={orderId ? `order/${orderId}` : 'support'} />}
      <h1>{idea ? 'Предложить улучшение' : orderId ? 'Позвать поддержку' : 'Написать в поддержку'}</h1>
      {deliveryId&&(confirmedDelivery?<p className="note">Обращение по доставке №{delivery.data!.orderNumber}</p>:
        <div className="stack" role={delivery.error||delivery.data?'alert':'status'}>
          <span>{delivery.error||delivery.data?'Не удалось подтвердить доступ к доставке. Отправка недоступна.':'Проверяем доставку…'}</span>
          {(delivery.error||delivery.data)&&<button type="button" className="btn ghost small" onClick={()=>void delivery.reload()}>Повторить проверку доставки</button>}
        </div>)}
      {pickupDraft&&confirmedDelivery&&!pickupStageConfirmed&&!delivery.loading&&<p role="alert">Этап доставки изменился. Вернитесь к карточке и проверьте её статус перед обращением.</p>}
      {topics.error && <div className="stack" role="alert">
        <span className="note">Не удалось загрузить темы обращений: {topics.error}</span>
        <button type="button" className="btn ghost small" onClick={() => void topics.reload()}>Повторить загрузку тем</button>
      </div>}
      {!topics.data && !topics.error && <span className="note" role="status">Получаем доступные темы поддержки…</span>}
      {idea ? <p className="note">Что было неудобно или чего не хватило? Команда рассмотрит предложение. Ответ появится в разделе «Поддержка». Отправка предложения не означает, что оно будет реализовано.</p> :
      <div className="row" role="group" aria-label="Тема обращения">{(topics.data ?? []).map((t: string) =>
        <button type="button" key={t} className="chip" disabled={busy || uncertain || ordinaryUnconfirmed} aria-pressed={topic === t} onClick={() => setTopic(t)}>{t}</button>)}</div>}
      <textarea className="field" aria-label={idea?'Ваше предложение':'Описание проблемы'} disabled={busy || uncertain || ordinaryUnconfirmed || !pickupStageConfirmed} maxLength={2000} placeholder={idea?'Что можно улучшить в TrakSOS?':'Что случилось — коротко'} value={text} onChange={(e) => setText(e.target.value)} />
      {technical && <div className="stack">
        <p className="note">Технические сведения не прикрепляются автоматически.</p>
        {capability.data?.enabled===true && <p className="note">Если функция доступна в созданном обращении, сведения можно отдельно просмотреть и разрешить их отправку.</p>}
        {capability.data?.enabled===false && <p className="note">Сейчас технические сведения недоступны; описание можно отправить без них.</p>}
      </div>}
      {technical && !capabilityKnown && !uncertain && <div className="stack" role="status">
        <span className="note">Проверяем доступность безопасной отправки.</span>
        {capability.error && <button type="button" className="btn ghost small" onClick={()=>void capability.reload()}>Повторить проверку</button>}
      </div>}
      {uncertain && <p className="note" role="alert">Ответ не подтверждён. Повторите отправку этого обращения. Не создавайте новое, пока не проверите список обращений.</p>}
      {ordinaryUnconfirmed && <div className="stack"><p className="note" role="alert">Подтверждение не получено. Проверьте список обращений перед новой отправкой.</p><a className="btn ghost small" href="#/support">К списку обращений</a></div>}
      {localError && <p className="note" role="alert">{localError}</p>}
      <button type="button" className="btn" disabled={busy || ordinaryUnconfirmed || (!!deliveryId&&!confirmedDelivery) || !pickupStageConfirmed || !topics.data?.includes(topic) || text.trim().length < 3 || (technical&&!capabilityKnown&&!uncertain)} onClick={async () => {
        if (sendingRef.current || (deliveryId&&!confirmedDelivery) || !pickupStageConfirmed || !sessionToken.current || getToken()!==sessionToken.current) return;
        if (ordinaryUnconfirmed) return;
        sendingRef.current = true;
        setLocalError('');
        try {
          const useRetry = idea || technical && (pending.current!==null || capability.data?.enabled===true);
          if(technical&&!useRetry&&capability.data?.enabled!==false)return;
          if(useRetry && !pending.current){
            const reportKey = newSupportReportKey();
            if(!reportKey){
              setLocalError('Безопасная отправка недоступна в этом браузере.');
              return;
            }
            pending.current={reportKey,text:text.trim()};
          }
          const payload=pending.current;
          let rejected = false;
          let ordinaryUnknown = true;
          const r = await run(async () => {
            try {
              return await (useRetry && payload
                ? post(idea ? '/api/support/suggestions' : '/api/support/technical-report',payload)
                : post('/api/support',{topic,text:text.trim(),...(orderId ? {orderId} : {}),...(deliveryId ? {deliveryId} : {})}));
            } catch (error) {
              // A validation rejection is definitive; a lost acknowledgement is not.
              rejected = error instanceof ApiError && (error.status === 400 || error.status === 422);
              ordinaryUnknown = !(error instanceof ApiError) || error.status === 0 || error.status >= 500 || [408,409,429].includes(error.status);
              throw error;
            }
          }, null);
          if (!alive.current || getToken()!==sessionToken.current) return;
          if(r && typeof r.id==='string' && /^[0-9a-f-]{36}$/.test(r.id)){
            pending.current=null;
            setUncertain(false);
            toast('Обращение зарегистрировано');
            location.replace(`#/support/${r.id}`+(technical && useRetry?diagnosticOriginQuery(origin):''));
          }else if(useRetry && rejected){
            pending.current=null;
            setUncertain(false);
            setLocalError('Запрос отклонён. Исправьте данные и отправьте снова.');
          }else if(useRetry)setUncertain(true);
          else if(ordinaryUnknown)setOrdinaryUnconfirmed(true);
        } finally { sendingRef.current = false; }
      }}>{uncertain?'Повторить отправку':idea?'Отправить предложение':'Отправить'}</button>
    </main>
  );
}

const supportMessageClock = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short',
});
function supportMessageTimestamp(value: unknown): { iso: string; label: string } | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? { iso: new Date(time).toISOString(), label: supportMessageClock.format(time) + ' МСК' } : null;
}

// The ticket detail endpoint returns these timestamps from the server.
// A message, the device clock or historical breach alone cannot prove SLA status.
function supportFirstReplyState(t: {slaDeadlineAt?:unknown;firstStaffReplyAt?:unknown;slaOverdueAt?:unknown}): {label:string;time:{iso:string;label:string}|null}|null {
  const answered=supportMessageTimestamp(t.firstStaffReplyAt);
  if(answered)return {label:'Первый ответ специалиста получен',time:answered};
  const deadline=supportMessageTimestamp(t.slaDeadlineAt);
  if(t.firstStaffReplyAt!==null||!deadline)return null;
  const overdue=supportMessageTimestamp(t.slaOverdueAt);
  if(overdue&&overdue.iso>=deadline.iso)return {label:'Срок первого ответа превышен',time:deadline};
  return {label:'Ожидаем первый ответ специалиста до',time:deadline};
}

export function SupportThread({ id }: { id: string }) {
  const { me, mode } = useMe();
  // Old GET/POST and sensitive drafts remain in an unmounted session only.
  return <SupportThreadSession key={(me?.id ?? 'guest') + ':' + mode + ':' + id} id={id} />;
}

function SupportThreadSession({ id }: { id: string }) {
  const alive = useSupportSessionAlive();
  const { me, mode } = useMe();
  const readThread = async () => {
    const value = await get(`/api/support/${encodeURIComponent(id)}`);
    if (!value || (value.id!=null&&value.id!==id) || !Array.isArray(value.messages) ||
      !value.messages.every((m: any) => m && typeof m.body === 'string') || !['open','closed'].includes(value.status))
      throw Error('Некорректный ответ переписки');
    return value;
  };
  const th = useLoad(readThread, [id], (e) => (e.type === 'support' && e.ticketId === id) || e.type === 'connection_restored');
  useEffect(() => {
    const refresh = () => void th.reload();
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [th.reload]);
  const { busy, run } = useAction();
  const [text, setText] = useState('');
  const messageAttempts=useRef(new Map<string,string>());
  const [sendNote,setSendNote]=useState('');
  const sendingRef = useRef(false);
  const closingRef = useRef(false);
  const closedRef = useRef(false);
  const [closedConfirmed, setClosedConfirmed] = useState(false);
  const sessionToken = useRef(getToken()), sessionEpoch=useRef(getSessionEpoch());
  const current = () => alive.current && !!sessionToken.current && getToken() === sessionToken.current&&getSessionEpoch()===sessionEpoch.current;
  const [closePhase,setClosePhase]=useState<'idle'|'posting'|'verify'|'checking'>('idle');
  const [closeNote,setCloseNote]=useState('');
  const closeBlocked=closePhase!=='idle';
  const closeTrigger=useRef<HTMLButtonElement>(null),verifyTrigger=useRef<HTMLButtonElement>(null);
  const closeFeedback=useRef<HTMLParagraphElement>(null);
  const closeFocusOrigin=useRef<HTMLButtonElement|null>(null);
  const rememberCloseFocus=(event:MouseEvent<HTMLButtonElement>)=>{
    const button=event.currentTarget;
    closeFocusOrigin.current=event.detail===0&&document.activeElement===button?button:null;
  };
  useEffect(()=>{
    const cancel=(e:FocusEvent)=>{
      if(closeFocusOrigin.current&&e.target!==closeFocusOrigin.current)closeFocusOrigin.current=null;
    };
    document.addEventListener('focusin',cancel);
    return ()=>document.removeEventListener('focusin',cancel);
  },[]);
  useLayoutEffect(()=>{
    const source=closeFocusOrigin.current;
    if(!source)return;
    if(closePhase==='posting'||closePhase==='checking'){
      // The focused action stays mounted while pending, but its label and
      // surrounding layout change. Keep it above mobile chrome after that
      // render, including when native focus did not scroll it fully.
      if(document.activeElement===source)keepQueueControlVisible(source);
      return;
    }
    closeFocusOrigin.current=null;
    const active=document.activeElement;
    if(active!==source&&!(active===document.body&&(!source.isConnected||source.disabled)))return;
    const target=closePhase==='verify'?verifyTrigger.current
      :closedConfirmed||th.data?.status==='closed'?closeFeedback.current
      :closeTrigger.current?.disabled?closeFeedback.current:closeTrigger.current;
    if(!target?.isConnected)return;
    target.focus({preventScroll:true});
    keepQueueControlVisible(target);
  },[closePhase,closedConfirmed,th.data?.status,closeNote]);
  useEffect(()=>{
    // Closure is terminal. A normal reconnect may also confirm the result.
    if(th.data?.status==='closed'&&(closePhase==='verify'||closePhase==='checking')&&current()){
      const verify=verifyTrigger.current;
      if(verify&&document.activeElement===verify&&verify.matches(':focus-visible'))closeFocusOrigin.current=verify;
      closedRef.current=true;setClosedConfirmed(true);setClosePhase('idle');setCloseNote('Состояние подтверждено: обращение закрыто.');
    }
  },[th.data,closePhase]);
  async function closeTicket(event:MouseEvent<HTMLButtonElement>){
    if(closingRef.current||sendingRef.current||closedRef.current||!current()||busy||th.error||text.trim()||closeBlocked)return;
    rememberCloseFocus(event);
    closingRef.current=true;setClosePhase('posting');setCloseNote('');
    try{
      const answer=await post(`/api/support/${encodeURIComponent(id)}/close`);
      if(!current())return;
      if(answer?.status!=='closed'||(answer.id!=null&&answer.id!==id)){
        setClosePhase('verify');setCloseNote('Закрытие не подтверждено. Проверьте состояние обращения перед повтором.');return;
      }
      closedRef.current=true;setClosedConfirmed(true);setClosePhase('idle');setCloseNote('Обращение закрыто.');
      void th.reload();
    }catch(error){
      if(!current())return;
      const uncertain=!(error instanceof ApiError)||error.status===0||error.status>=500||error.status===408||error.status===409||error.status===429;
      setClosePhase(uncertain?'verify':'idle');
      setCloseNote(uncertain?'Закрытие не подтверждено. Проверьте состояние обращения перед повтором.':
        'Обращение не закрыто: '+(error instanceof Error?error.message:'операция отклонена'));
    }finally{closingRef.current=false;}
  }
  async function verifyClose(event:MouseEvent<HTMLButtonElement>){
    if(closingRef.current||!current()||closePhase!=='verify')return;
    rememberCloseFocus(event);
    closingRef.current=true;setClosePhase('checking');
    try{
      const actual=await readThread();
      if(!current()||closedRef.current)return;
      if(actual.status==='closed'){
        closedRef.current=true;setClosedConfirmed(true);setCloseNote('Состояние подтверждено: обращение закрыто.');
      }else{
        setCloseNote('Обращение ещё открыто. Теперь можно закрыть его вручную.');
      }
      setClosePhase('idle');void th.reload();
    }catch{
      if(current()&&!closedRef.current){setClosePhase('verify');setCloseNote('Не удалось проверить состояние обращения. Закрытие по-прежнему не подтверждено.');}
    }finally{closingRef.current=false;}
  }
  const box = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const lastMessageCount = useRef(0);
  const [unreadBelow, setUnreadBelow] = useState(false);
  const scrollLatest = () => {
    followLatest.current = true;
    box.current?.scrollTo(0, box.current.scrollHeight);
    setUnreadBelow(false);
  };
  useEffect(() => {
    const count = th.data?.messages.length ?? 0;
    if (count > lastMessageCount.current) {
      if (followLatest.current) scrollLatest();
      else setUnreadBelow(true);
    }
    lastMessageCount.current = count;
  }, [th.data?.messages.length]);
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
  const ideaDiscussion=!staff&&t.topic==='Предложение по TrakSOS'&&!t.order&&!t.delivery&&!t.entry;
  const isOpen = t.status === 'open' && !closedConfirmed;
  const firstReply=!staff&&isOpen&&!closeBlocked?supportFirstReplyState(t):null;
  const courierDelivery=t.delivery?.id&&mode==='courier'&&me?.roles.includes('courier')&&!staff?t.delivery.id:null;
  return (
    <main className="support-thread">
      <Back to={backTo} />
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1>№{t.number} · {t.topic}</h1>
          <div className="sub">{fmtTime(t.createdAt)}{t.order ? ` · заявка №${t.order.number}` : ''}{t.delivery?.number != null ? ` · доставка №${t.delivery.number}` : ''}</div>
        </div>
        <span className={`pill ${!isOpen?'':closeBlocked?'warn':'accent'}`}>{!isOpen?'Закрыто':closeBlocked?'Статус уточняется':'Открыто'}</span>
      </div>
      {th.error && <div role="alert" className="stack">
        <span className="note">Не удалось обновить переписку. Показаны последние полученные сообщения.</span>
        <button type="button" className="btn ghost small" onClick={()=>void th.reload()}>Повторить обновление переписки</button>
      </div>}
      {ideaDiscussion&&<p className="note">Это обсуждение предложения. Закрытие обращения не означает, что идея принята или реализована.</p>}
      {firstReply&&<p className="note" role="status" data-support-first-reply>
        {th.error?'Последнее полученное состояние: ':''}{firstReply.label}
        {firstReply.time&&<> · <time dateTime={firstReply.time.iso}>{firstReply.time.label}</time></>}
      </p>}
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
        <div className="msgs" ref={box} onScroll={e=>{const el=e.currentTarget;followLatest.current=el.scrollHeight-el.scrollTop-el.clientHeight<48;if(followLatest.current)setUnreadBelow(false);}}>
          {t.messages.map((m: any) => {
            const sys = !m.sender_id;
            const mine = m.sender_id === me?.id;
            const sentAt = supportMessageTimestamp(m.created_at);
            return (
              <div key={m.id} className={`msg ${sys ? 'sys' : mine ? 'me' : ''}`}>
                {!sys && !mine && <span className="n">{m.from_staff ? 'Поддержка' : m.sender_name ?? 'Пользователь'}</span>}
                <span className="b">{m.body}</span>
                {sentAt && <time className="n" dateTime={sentAt.iso}>{sentAt.label}</time>}
              </div>
            );
          })}
        </div>
        {unreadBelow && <button type="button" className="btn ghost small" onClick={scrollLatest}>Новые сообщения — к последнему</button>}
        {isOpen && (
          <form className="compose" onSubmit={async (e) => {
            e.preventDefault();
            if (sendingRef.current || closingRef.current || closedRef.current || !current() || busy || closeBlocked || !text.trim() || text.length > 2000) return;
            const submitted = text;
            const body=submitted.trim();
            let attemptId=messageAttempts.current.get(body);
            if(!attemptId){
              if(messageAttempts.current.size>=16||!globalThis.crypto?.randomUUID){
                setSendNote('Новые попытки пока недоступны. Проверьте переписку или повторите неподтверждённое сообщение.');
                return;
              }
              attemptId=globalThis.crypto.randomUUID();
              messageAttempts.current.set(body,attemptId);
            }
            sendingRef.current = true;
            setSendNote('');
            const request={body,attemptId};
            try {
              const result = await run(() => post<{accepted?:boolean;attemptId?:string}>(`/api/support/${encodeURIComponent(id)}/message-attempts`, request), null);
              if(!current())return;
              if(result?.accepted===true&&result.attemptId===attemptId){
                messageAttempts.current.delete(body);
                setText(draft => draft === submitted ? '' : draft);
                followLatest.current = true;
                void th.reload();
              }else{
                setSendNote('Подтверждение не получено. Проверьте переписку или повторите тот же текст: дубликат не создастся.');
              }
            } finally { sendingRef.current = false; }
          }}>
            <input className="field" aria-label="Сообщение поддержке" aria-describedby="support-message-limit" placeholder="Сообщение" maxLength={2000} disabled={closeBlocked} value={text} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn small" aria-label="Отправить сообщение" disabled={busy || closeBlocked || !text.trim() || text.length > 2000}>➤</button>
          </form>
        )}
        {isOpen && <span id="support-message-limit" className="note">{text.length} / 2000 символов</span>}
        {isOpen && sendNote && <p className="note" role="status">{sendNote}</p>}
        {busy && sendingRef.current && <span role="status" className="note">Отправляем сообщение…</span>}
        {!isOpen && text && <div className="stack"><p role="status">Обращение закрыто. Неотправленный текст можно скопировать для нового обращения.</p><textarea className="field" aria-label="Неотправленный черновик" readOnly value={text}/></div>}
      </div>
      {t.diagnosticCapability?.read === true && mode !== 'moderator' &&
        <SupportDiagnosticThreadPanel key={readDiagnosticOrigin(location.hash)??'support'} id={id} origin={readDiagnosticOrigin(location.hash)??undefined} canAttach={t.diagnosticCapability.attach === true && isOpen && !closeBlocked}/>}
      {isOpen && text.trim() && <p className="note">Перед закрытием отправьте или очистите черновик сообщения.</p>}
      {isOpen && th.error && <p className="note">Перед закрытием обновите переписку и проверьте её статус.</p>}
      {closeNote&&<p ref={closeFeedback} tabIndex={-1} role={closePhase==='verify'?'alert':'status'} className="note support-thread-close-feedback">{closeNote}</p>}
      {(closePhase==='verify'||closePhase==='checking')&&<button type="button" ref={verifyTrigger} className="btn ghost small"
        aria-disabled={closePhase==='checking'||undefined} onClick={e=>void verifyClose(e)}>Проверить состояние обращения</button>}
      {closePhase==='checking'&&<p role="status">Проверяем состояние обращения…</p>}
      {isOpen && <button type="button" ref={closeTrigger} className="btn ghost"
        aria-disabled={closePhase==='posting'||undefined} disabled={closePhase==='verify'||closePhase==='checking'||busy||!!th.error||!!text.trim()}
        onClick={e=>void closeTicket(e)}>
        {closePhase==='posting'?'Закрываем…':staff ? 'Закрыть обращение' : ideaDiscussion ? 'Закрыть обсуждение' : 'Вопрос решён — закрыть'}
      </button>}
      {(t.status === 'closed' || closedConfirmed) && <button type="button" className="btn ghost support-thread-new-action" onClick={() => go(t.order ? `support/new?order=${t.order.id}` : courierDelivery?'support/new?delivery='+encodeURIComponent(courierDelivery):'support/new')}>Новое обращение</button>}
    </main>
  );
}

/** Очередь обращений для сотрудников */
export function SupportQueue() {
  const {me,mode}=useMe();
  return <SupportPagedList key={(me?.id??'guest')+':'+mode} staff/>;
}

type SupportStatus='open'|'closed';
type SupportAssignment='all'|'mine'|'unassigned';
type SupportRow={id:string;number:number;topic:string;status:SupportStatus;order_number?:number;
  delivery_number?:number;name?:string;phone?:string;assignee_name?:string;last?:string;
  created_at:string;updated_at:string;sla_deadline_at?:string;first_pending:boolean;overdue:boolean;waiting?:boolean};
type SupportPage={status:SupportStatus;page:number;pageSize:number;total:number;items:SupportRow[];serverNow:string;staffFilters?:{assignment:SupportAssignment;assigneeName:string}};

const supportSlaTime = new Intl.DateTimeFormat('ru-RU',{
  timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',
});

function SupportPagedList({staff}:{staff:boolean}){
  const {me,mode}=useMe();
  const scope=JSON.stringify([me?.id,mode,staff,getSessionEpoch()]);
  return <SupportPagedListSession key={scope} staff={staff} scope={scope}/>;
}
function SupportPagedListSession({staff,scope}:{staff:boolean;scope:string}){
  const [restored]=useState(()=>restoredSupportList(scope));
  const [status,setStatus]=useState<SupportStatus>(restored?.status??'open');
  const [page,setPage]=useState(restored?.page??1);
  const [draft,setDraft]=useState(restored?.draft??'');
  const [number,setNumber]=useState(restored?.number??'');
  const [overdue,setOverdue]=useState(restored?.overdue??false);
  const [assignment,setAssignment]=useState<SupportAssignment>(restored?.assignment??'all');
  const [assigneeName,setAssigneeName]=useState(restored?.assigneeName??'');
  const [assigneeDraft,setAssigneeDraft]=useState(restored?.assigneeDraft??'');
  const filterChanged=()=>{setReturnHref(null);setPageFocus(false);setPage(1);};
  const [returnHref,setReturnHref]=useState(restored?.href??null);
  const [pageFocus,setPageFocus]=useState(false);
  useEffect(()=>{
    if(!pageFocus)return;
    // The paging button disappears while its new page loads. A subsequent
    // intentional focus move belongs to the user, not to the result status.
    const cancel=()=>setPageFocus(false);
    document.addEventListener('focusin',cancel);
    return ()=>document.removeEventListener('focusin',cancel);
  },[pageFocus]);
  const searchRef=useRef<HTMLInputElement>(null);
  const assigneeSearchRef=useRef<HTMLInputElement>(null);
  const searchErrorId=useId();
  const parseNumber=(value:string)=>{
    const trimmed=value.trim();
    if(!trimmed)return '';
    const match=/^(?:№\s*)?([0-9]{1,10})$/.exec(trimmed);
    return match?match[1].replace(/^0+(?=\d)/,''):null;
  };
  const parsedNumber=parseNumber(draft);
  const apply=(value:string)=>{setReturnHref(null);setPageFocus(false);setNumber(value);setPage(1);};
  const select=(next:SupportStatus)=>{if(next===status)return;setReturnHref(null);setPageFocus(false);setStatus(next);setPage(1);setOverdue(false);};
  const move=(next:number)=>{if(next===page)return;setReturnHref(null);setPageFocus(true);setPage(next);};
  return <div className="stack support-ticket-queue">
    <div className="grid2" role="group" aria-label="Статус обращений">
      <button type="button" className="seg support-list-filter" aria-pressed={status==='open'} onClick={()=>select('open')}>Открытые</button>
      <button type="button" className="seg support-list-filter" aria-pressed={status==='closed'} onClick={()=>select('closed')}>Закрытые</button>
    </div>
    {status==='open'&&<label className="row"><input type="checkbox" checked={overdue}
      onChange={e=>{setReturnHref(null);setPageFocus(false);setOverdue(e.target.checked);setPage(1);}}/> Только просроченные</label>}
    <form className="stack" onSubmit={e=>{e.preventDefault();if(parsedNumber===null){searchRef.current?.focus();return;}apply(parsedNumber);}}>
      <label className="stack">Номер обращения, заявки или доставки
        <input ref={searchRef} className="field" type="search" inputMode="numeric" value={draft}
          aria-invalid={parsedNumber===null||undefined} aria-describedby={parsedNumber===null?searchErrorId:undefined}
          onChange={e=>{const next=e.target.value;setDraft(next);if(!next)apply('');}}/>
      </label>
      <div className="row"><button type="submit" className="btn ghost small">Найти</button>
        {(draft||number)&&<button type="button" className="btn ghost small" onClick={()=>{
          searchRef.current?.focus();setDraft('');apply('');
        }}>Сбросить</button>}</div>
      {number&&<span className="note">Применён номер: {number}</span>}
      {parsedNumber===null?<span id={searchErrorId} className="note" role="alert">Введите от 1 до 10 цифр номера (знак № в начале допускается).</span>:parsedNumber!==number&&<span className="note" role="status">Новый номер ещё не применён. Нажмите «Найти».</span>}
    </form>
    {staff&&<div className="card stack">
      <label className="stack">Ответственный
        <select className="field" aria-label="Ответственный" value={assignment} onChange={e=>{
          const next=e.target.value==='mine'?'mine':e.target.value==='unassigned'?'unassigned':'all';
          filterChanged();setAssignment(next);
          if(next==='unassigned'){setAssigneeName('');setAssigneeDraft('');}
        }}>
          <option value="all">Все обращения</option><option value="mine">Мои</option><option value="unassigned">Без ответственного</option>
        </select>
      </label>
      {assignment!=='unassigned'&&<form className="stack" onSubmit={e=>{e.preventDefault();filterChanged();setAssigneeName(assigneeDraft.trim());}}>
        <label className="stack">Имя ответственного
          <input ref={assigneeSearchRef} className="field" type="search" maxLength={120} value={assigneeDraft}
            onChange={e=>{setAssigneeDraft(e.target.value);if(!e.target.value){filterChanged();setAssigneeName('');}}}/>
        </label>
        <div className="row">
          <button type="submit" className="btn ghost small">Найти по имени</button>
          {(assigneeDraft||assigneeName)&&<button type="button" className="btn ghost small" onClick={()=>{assigneeSearchRef.current?.focus();filterChanged();setAssigneeDraft('');setAssigneeName('');}}>Сбросить имя</button>}
        </div>
        {assigneeName&&<span className="note">Применено имя: {assigneeName}</span>}
        {assigneeDraft.trim()!==assigneeName&&<span className="note" role="status">Новое имя ещё не применено. Нажмите «Найти по имени».</span>}
      </form>}
    </div>}
    <SupportPageResults key={JSON.stringify([staff,status,page,number,overdue,assignment,assigneeName])}
      staff={staff} status={status} page={page} number={number} overdue={overdue}
      assignment={assignment} assigneeName={assigneeName} move={move} focusOnLoad={pageFocus} onFocused={()=>setPageFocus(false)}
      returnHref={returnHref} onReturnHandled={()=>setReturnHref(null)}
      remember={href=>rememberSupportList(scope,{status,page,draft:parsedNumber===null?number:draft,number,overdue,href,...(staff?{assignment,assigneeName,assigneeDraft}:{})})}/>
  </div>;
}

function SupportPageResults({staff,status,page,number,overdue,assignment,assigneeName,move,focusOnLoad,onFocused,returnHref,onReturnHandled,remember}:{
  staff:boolean;status:SupportStatus;page:number;number:string;overdue:boolean;assignment:SupportAssignment;assigneeName:string;move:(n:number)=>void;
  focusOnLoad:boolean;onFocused:()=>void;returnHref:string|null;onReturnHandled:()=>void;remember:(href:string)=>void
}){
  const rowHost=useRef<HTMLDivElement>(null);
  const [previousMissing,setPreviousMissing]=useState(false);
  const [revision,setRevision]=useState(0);
  const [result,setResult]=useState<{revision:number;data:SupportPage|null;error:boolean}|null>(null);
  const statusRef=useRef<HTMLParagraphElement>(null);
  const retryRef=useRef<HTMLButtonElement>(null);
  const retryOrigin=useRef<HTMLButtonElement|null>(null);
  const retry=(origin:HTMLButtonElement)=>{
    if(retryOrigin.current)return;
    retryOrigin.current=origin;setRevision(r=>r+1);
  };
  const path=(staff?'/api/admin/support/page':'/api/support/page')+'?'+new URLSearchParams({status,page:String(page),q:number,overdue:overdue?'1':'0',...(staff&&(assignment!=='all'||assigneeName)?{assignment,assigneeName}:{})});
  useEffect(()=>{
    let live=true;
    get<SupportPage>(path).then(data=>{
      if(!data||data.status!==status||data.page!==page||data.pageSize!==30||
         !Number.isSafeInteger(data.total)||data.total<0||!Array.isArray(data.items)||
         data.items.length>30||data.items.length>data.total||!Number.isFinite(Date.parse(data.serverNow)))
        throw Error('Invalid support page');
      if(staff&&(assignment!=='all'||assigneeName)&&
         (data.staffFilters?.assignment!==assignment||data.staffFilters?.assigneeName!==assigneeName))
        throw Error('Support filters unavailable');
      if(live)setResult({revision,data,error:false});
    }).catch(()=>{if(live)setResult(old=>({revision,data:old?.data??null,error:true}));});
    return ()=>{live=false;};
  },[path,revision]);
  useEffect(()=>{
    const refresh=()=>setRevision(r=>r+1);
    const stop=onEvent(e=>{if(e.type==='support'||e.type==='connection_restored')refresh();});
    // Time alone can make a ticket overdue, even before escalation broadcasts.
    const timer=status==='open'?window.setInterval(refresh,60000):undefined;
    window.addEventListener('online',refresh);
    return ()=>{stop();window.removeEventListener('online',refresh);if(timer!==undefined)window.clearInterval(timer);};
  },[status]);
  const refreshing=result?.revision!==revision;
  useEffect(()=>{
    if(!result||refreshing)return;
    const origin=retryOrigin.current;
    if(origin)retryOrigin.current=null;
    if(returnHref&&!result.error&&result.data){
      const row=Array.from(rowHost.current?.querySelectorAll<HTMLAnchorElement>('a')??[]).find(a=>a.getAttribute('href')===returnHref);
      if(!row)setPreviousMissing(true);
      if(document.activeElement===document.body||document.activeElement===origin){
        const target=row??statusRef.current;
        target?.focus();
        if(target)keepQueueControlVisible(target);
      }
      onReturnHandled();return;
    }
    if(origin&&(document.activeElement===origin||document.activeElement===document.body))
      (result.error?retryRef.current:statusRef.current)?.focus();
    if(focusOnLoad){
      if(document.activeElement===document.body)statusRef.current?.focus();
      onFocused();
    }
  },[focusOnLoad,refreshing,onFocused,result,returnHref,onReturnHandled]);
  if(!result)return <Loading/>;
  if(!result.data)return <div className="stack">
    <p ref={statusRef} tabIndex={-1} role="alert">Не удалось загрузить обращения</p>
    <button ref={retryRef} type="button" className="btn ghost small" onClick={e=>retry(e.currentTarget)}>Повторить загрузку {staff?'очереди':'обращений'}</button>
    {page>1&&<button type="button" className="btn ghost small" onClick={()=>move(page-1)}>Предыдущая страница</button>}
  </div>;
  const {total,items,pageSize,serverNow}=result.data;
  const pages=Math.max(1,Math.ceil(total/pageSize));
  const outOfRange=page>pages;
  const now=Date.parse(serverNow);
  return <>
    <p ref={statusRef} tabIndex={-1} className="note" role="status">{outOfRange
      ? <>Страница {page} больше недоступна. Найдено: {total}.</>
      : <>Найдено: {total} · страница {page} из {pages}</>}{previousMissing&&' Ранее открытое обращение больше не в этой выдаче.'}</p>
    {refreshing&&<span className="note" role="status">Обновляем список…</span>}
    {!refreshing&&result.error&&<div className="stack" role="alert"><span>Не удалось обновить список. Показаны последние полученные обращения.</span><button ref={retryRef} type="button" className="btn ghost small" onClick={e=>retry(e.currentTarget)}>Повторить обновление</button></div>}
    {!outOfRange&&items.length?<div className="rows" ref={rowHost}>{items.map(t=>{
      const created=Date.parse(t.created_at);
      const minutes=Number.isFinite(created)?Math.max(0,Math.floor((now-created)/60000)):null;
      const wait=t.first_pending&&t.status==='open'&&minutes!==null;
      const deadline=Date.parse(t.sla_deadline_at??'');
      const href='#/support/'+encodeURIComponent(t.id);
      return <a key={t.id} href={href} className="list-item" onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={()=>remember(href)}>
        <div className="stack" style={{gap:2}}>
          <b>№{t.number} · {t.topic}{t.order_number? ` · заявка №${t.order_number}`:''}{t.delivery_number!=null?` · доставка №${t.delivery_number}`:''}</b>
          <span className="note">{staff&&(t.name??fmtPhone(t.phone??''))}{staff?' · ':''}{fmtTime(t.updated_at)} · {t.last?.slice(0,60)}</span>
          {wait&&<span className="note">Первый ответ: ожидание {Math.floor(minutes/60)} ч {minutes%60} мин</span>}
          {wait&&Number.isFinite(deadline)&&<span className="note">Срок ответа: <time dateTime={t.sla_deadline_at}>{supportSlaTime.format(deadline)} МСК</time></span>}
        </div>
        <div className="stack" style={{gap:2}}>
          {t.overdue?<span className="pill warn">Просрочено</span>:t.status==='open'&&(t.first_pending||t.waiting)?
            <span className="pill warn">Ждёт ответа</span>:<span className="pill">{t.status==='open'?'Открыто':'Закрыто'}</span>}
          {staff&&t.assignee_name&&<span className="note">{t.assignee_name}</span>}
        </div>
      </a>;
    })}</div>:!outOfRange&&<div className="empty">Обращений по выбранным условиям нет</div>}
    <div className="row">{outOfRange
      ? <button type="button" className="btn ghost small" onClick={()=>move(1)}>К первой доступной странице</button>
      : <>
        <button type="button" className="btn ghost small" disabled={page===1} onClick={()=>move(page-1)}>Предыдущая страница</button>
        <button type="button" className="btn ghost small" disabled={page>=pages} onClick={()=>move(page+1)}>Следующая страница</button>
      </>}
    </div>
  </>;
}

// Уведомления -----------------------------------------------------------------

export function Notifications() {
  const { me } = useMe();
  return <NotificationsSession key={me?.id ?? 'guest'} />;
}

function NotificationsSession() {
  return <NotificationHistory />;
}
