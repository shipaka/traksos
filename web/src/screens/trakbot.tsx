import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { get, post, del, getSessionEpoch } from '../api.ts';
import { Back, useMe } from '../ui.tsx';
import {TrakBotParts} from './trakbotParts.tsx';
import { prepareTrakbotConsultation } from '../trakbotConsultationHandoff.ts';
import { BOT_REACTIONS, botReactionFor, TrakBotReactionGallery } from '../trakbotMascot.tsx';

interface BotMessage { id: string; role: 'user'|'bot'; body: string; created_at: string; action_path?: string|null; action_label?: string|null; ai_assisted?:boolean; }
import {TrakBotGuideMascot} from '../trakbotGuideMascot.tsx';

const allowedRoutes = new Set(['/orders','/work/jobs','/base','/profile','/shop','/garage',
  '/fleet','/economics','/insurance/request/new','/support','/help','/rules',
  '/help/case/refuses-to-pay','/help/case/no-show','/help/case/bill-changed']);
const advice = 'TrakBot даёт справочные рекомендации, не диагноз. Он может ошибаться: проверяй важное с мастером. При проблемах с тормозами, рулевым или подвеской не продолжай движение.';
type AiQuota={today:number;dayLimit:number;month:number;monthLimit:number;available:boolean};
function usableQuota(raw:AiQuota|null|undefined):AiQuota|null {
  return raw && [raw.today,raw.dayLimit,raw.month,raw.monthLimit].every(n=>Number.isSafeInteger(n)&&n>=0) &&
    raw.dayLimit>0 && raw.monthLimit>0 && typeof raw.available==='boolean' ? raw : null;
}
interface BotHistory { messages: BotMessage[]; nextBefore?: string|null; freePilot: true; aiAvailable?: boolean; aiQuota?: AiQuota|null; aiTransport?: 'api'|'local'; }
type PendingWrite = { kind: 'send'; body: string; knownIds: Set<string> } | { kind: 'clear' };
interface CodeRecord {
  code: string; title_en: string; title_ru: string|null;
  detail_en: string|null; detail_ru: string|null; source_url: string; review_state: string;
}
const initialGreeting = 'Здорово! Что с машиной? Напиши код ошибки или просто расскажи, что происходит. По порядку разберёмся.';

/** Only real bot messages receive the technician character; other chats stay untouched. */
function BotBubble({ message, newest = false, onNavigate, onConsult, canConsult = false, canUseTech = false, canUseFieldDocs = false, canUseInsurance = false }: {
  message: BotMessage; newest?: boolean; onNavigate?: () => void; onConsult?: () => void; canConsult?: boolean; canUseTech?: boolean; canUseFieldDocs?: boolean; canUseInsurance?: boolean;
}) {
  const reaction = botReactionFor(message.body);
  const label = BOT_REACTIONS.find((entry) => entry.id === reaction)?.label || 'Помогу разобраться';
  return <div className={'msg trakbot-message--bot' + (newest ? ' trakbot-message--new' : '')}>
    <div className="trakbot-bot-layout">
      <TrakBotGuideMascot reactTo={reaction} size="small" />
      <div className="trakbot-bot-content">
        <div className="trakbot-bot-head"><strong className="trakbot-bot-name">TrakBot</strong>
          <span className="trakbot-bot-state">{label}</span>
          {message.ai_assisted===true&&<span className="note">Подсказка ИИ</span>}
        </div>
        <span className="b">{message.body}</span>
        {message.action_path && (allowedRoutes.has(message.action_path) ||
          (message.action_path === '/new/consult' && canConsult) ||
          (message.action_path === '/tech/codes' && canUseTech) ||
          (message.action_path === '/work/docs' && canUseFieldDocs) ||
          (message.action_path === '/insurance/requests' && canUseInsurance)) &&
          <a className="btn ghost small trakbot-direction" href={message.action_path === '/new/consult' ? '#/new/consult?from=trakbot' : '#' + message.action_path}
            onClick={event => {
              if (message.action_path === '/new/consult') { event.preventDefault(); onConsult?.(); }
              else onNavigate?.();
            }}>
            {message.action_label || 'Открыть раздел'}
          </a>}
      </div>
    </div>
  </div>;
}

/** Remount private state when the account or its permissions change. */
type TrakBotChatProps={compact?:boolean;onNavigate?:()=>void;onComposerSubmit?:()=>void;inbox?:{count:number;delivered:boolean}};
export function TrakBotChat(props: TrakBotChatProps = {}) {
  const { me } = useMe();
  const identity = [me?.id ?? 'guest', (me?.roles ?? []).join(','), me?.performer?.verification ?? ''].join(':');
  return <TrakBotChatSession key={identity} {...props} />;
}

function TrakBotChatSession({ compact = false, onNavigate, onComposerSubmit, inbox }: TrakBotChatProps = {}) {
  const { me } = useMe();
  // Keep the mobile composer reachable; leave the desktop form open on first visit.
  const [showVehicleInitially]=useState(()=>!compact&&typeof window!=='undefined'&&window.matchMedia('(min-width: 900px)').matches);
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const submissionPending = useRef(false);
  const [nextBefore,setNextBefore]=useState<string|null>(null);
  const [olderLoading,setOlderLoading]=useState(false);
  const [olderResult,setOlderResult]=useState<{text:string;error:boolean}|null>(null);
  const olderPending=useRef(false);
  const olderEpoch=useRef(0);
  const olderFocusFrom=useRef<HTMLButtonElement|null>(null);
  const olderStatus=useRef<HTMLParagraphElement>(null);
  const prependScroll=useRef<{top:number;height:number}|null>(null);
  const [text, setText] = useState('');
  // Keep optional vehicle context only in this tab, for this account, with
  // explicit user consent. Do not retain prompts, tokens or history in storage.
  const contextKey = me?.id ? 'traksos.trakbotVehicle:' + me.id : '';
  const [savedVehicle] = useState(() => {
    try {
      const value = contextKey ? JSON.parse(sessionStorage.getItem(contextKey) || 'null') : null;
      return value && ['make','model','year','ecu'].every(key => typeof value[key] === 'string') ? {
        make: value.make.slice(0,60), model: value.model.slice(0,60),
        year: value.year.replace(/\D/g,'').slice(0,4), ecu: value.ecu.slice(0,60),
      } : null;
    } catch { return null; }
  });
  const [rememberVehicle, setRememberVehicle] = useState(!!savedVehicle);
  const [make, setMake] = useState(savedVehicle?.make ?? '');
  const [ecu, setEcu] = useState(savedVehicle?.ecu ?? '');
  const [model, setModel] = useState(savedVehicle?.model ?? '');
  const [year, setYear] = useState(savedVehicle?.year ?? '');
  const [yearError, setYearError] = useState('');
  const yearInput = useRef<HTMLInputElement>(null);
  const yearErrorId = useId();
  useEffect(() => {
    if (!contextKey) return;
    try {
      if (rememberVehicle) sessionStorage.setItem(contextKey, JSON.stringify({make,model,year,ecu}));
      else sessionStorage.removeItem(contextKey);
    } catch { /* No storage in private mode. */ }
  }, [contextKey, rememberVehicle, make, model, year, ecu]);
  useEffect(() => {
    const clear = () => { try { if (contextKey) sessionStorage.removeItem(contextKey); } catch { /* */ } };
    const events = ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(event => window.addEventListener(event, clear));
    return () => events.forEach(event => window.removeEventListener(event, clear));
  }, [contextKey]);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiTransport, setAiTransport] = useState<'api'|'local'>('api');
  const [aiMode, setAiMode] = useState(false);
  const [aiQuota, setAiQuota] = useState<AiQuota|null>(null);
  const [aiConsent, setAiConsent] = useState(false);
  const [working, setWorking] = useState(false);
  const [justAnsweredId, setJustAnsweredId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const speechRef = useRef<any>(null);
  // Launch gate: voice recognition may send audio to the browser vendor.
  // Enable only after 152-FZ/privacy assessment and configured speech provider.
  const speechAvailable = typeof window !== 'undefined' && (window as any).TRAKSOS_VOICE_INPUT_ENABLED === true &&
    !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  const startDictation = () => {
    // Browser/Android WebView permission happens only after an explicit tap.
    if (!speechAvailable || working) return;
    if (listening) { speechRef.current?.stop(); return; }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new Ctor();
    speechRef.current = recognition;
    recognition.lang = 'ru-RU';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event: any) => {
      const result = String(event.results?.[0]?.[0]?.transcript ?? '').trim();
      if (result) setText((current) => (current ? current + ' ' : '') + result);
    };
    recognition.onerror = () => setError('Голосовой ввод недоступен. Напиши сообщение текстом.');
    recognition.onend = () => { speechRef.current = null; setListening(false); };
    try { setError(''); setListening(true); recognition.start(); }
    catch { setListening(false); setError('Не получилось включить микрофон. Можно написать текстом.'); }
  };
  useEffect(() => () => speechRef.current?.abort(), []);
  const [error, setError] = useState('');
  const [deliveryNotice, setDeliveryNotice] = useState('');
  const [pendingWrite, setPendingWrite] = useState<PendingWrite | null>(null);
  const [retryNotice, setRetryNotice] = useState(false);
  const [recoveryWorking, setRecoveryWorking] = useState(false);
  const recoveryFocus = useRef<HTMLButtonElement | null>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const msgBox = useRef<HTMLDivElement>(null);
  const isTech = !!me?.roles.some((role) => ['master','service','admin','moderator'].includes(role));
  const canUseFieldDocs = !!me?.roles.some(role => role === 'master' || role === 'tow');
  const canUseInsurance = !!me?.roles.includes('insurer');
  const canConsult = !isTech && !!me?.roles.some(role => role === 'client' || role === 'driver');
  const canUseTech = !!me?.roles.some((role) => ['admin','moderator'].includes(role)) ||
    (isTech && me?.performer?.verification === 'approved');
  useEffect(() => {
    let live = true;
    setHistoryLoading(true);
    setHistoryLoaded(false);
    setHistoryError('');
    setMessages([]);
    setNextBefore(null);setOlderResult(null);
    setAiAvailable(false);
    setAiMode(false);
    setAiQuota(null);
    setAiConsent(false);
    get<BotHistory>('/api/trakbot/messages')
      .then((result) => {
        if (!live) return;
        setMessages(Array.isArray(result.messages) ? result.messages : []);
        setNextBefore(result.nextBefore??null);
        setAiAvailable(!!result.aiAvailable);
        setAiQuota(usableQuota(result.aiQuota));
        setAiTransport(result.aiTransport === 'local' ? 'local' : 'api');
        setHistoryLoaded(true);
      })
      .catch((e) => { if (live) setHistoryError(e.message || 'Не удалось загрузить личную переписку'); })
      .finally(() => { if (live) setHistoryLoading(false); });
    return () => { live = false; olderEpoch.current++; olderPending.current=false; };
  }, [historyAttempt]);
  useLayoutEffect(() => {
    const prev=prependScroll.current;
    prependScroll.current=null;
    const box=msgBox.current;
    if(!box)return;
    if(prev){
      box.scrollTop=prev.top+box.scrollHeight-prev.height;
      return;
    }
    // A short mini-chat can only show a few lines at once. Start the newest
    // message at its first line, rather than cutting off the start of a reply.
    if(compact&&!working&&window.matchMedia('(max-width:899px) and (max-height:660px)').matches){
      const bodies=box.querySelectorAll<HTMLElement>('.msg .b');
      const body=bodies.item(bodies.length-1);
      if(body){
        box.scrollTop+=body.getBoundingClientRect().top-box.getBoundingClientRect().top-box.clientTop;
        return;
      }
    }
    box.scrollTop=box.scrollHeight;
  },[compact,messages,working]);
  useLayoutEffect(()=>{
    const from=olderFocusFrom.current;
    if(!from||olderLoading||!olderResult)return;
    olderFocusFrom.current=null;
    if(document.activeElement===document.body||document.activeElement===from)
      olderStatus.current?.focus({preventScroll:true});
  },[olderLoading,olderResult]);

  const loadOlder=async(opener:HTMLButtonElement)=>{
    if(!nextBefore||pendingWrite||olderPending.current||working||submissionPending.current)return;
    olderPending.current=true;olderFocusFrom.current=opener;
    const epoch=olderEpoch.current;
    setOlderLoading(true);setOlderResult(null);
    try{
      const page=await get<BotHistory>('/api/trakbot/messages?before='+encodeURIComponent(nextBefore));
      if(epoch!==olderEpoch.current)return;
      if(!Array.isArray(page.messages)||page.nextBefore===nextBefore)
        throw Error('Некорректная страница переписки');
      const loaded=new Set(messages.map(m=>m.id));
      const unique=page.messages.filter(m=>!loaded.has(m.id));
      if(unique.length&&msgBox.current){
        prependScroll.current={top:msgBox.current.scrollTop,height:msgBox.current.scrollHeight};
        setMessages([...unique,...messages]);
      }
      setNextBefore(page.nextBefore??null);
      setOlderResult({text:unique.length?'Показаны более ранние сообщения.':'Более ранних сообщений нет.',error:false});
    }catch{
      if(epoch===olderEpoch.current)setOlderResult({text:'Не удалось загрузить ранние сообщения. Текущая переписка сохранена.',error:true});
    }finally{
      if(epoch===olderEpoch.current){olderPending.current=false;setOlderLoading(false);}
    }
  };

  const readLatest = async (epoch: number) => {
    const history = await get<BotHistory>('/api/trakbot/messages');
    if (olderEpoch.current !== epoch) return null;
    if (!Array.isArray(history?.messages)) throw new Error('Некорректная история');
    setMessages(history.messages);
    setAiQuota(usableQuota(history.aiQuota));
    setNextBefore(history.nextBefore ?? null);
    setOlderResult(null);
    return history.messages;
  };

  const appearedIn = (refreshed: BotMessage[], attempt: Extract<PendingWrite, {kind:'send'}>) =>
    refreshed.some((entry, index) => entry.role === 'user' && entry.body === attempt.body &&
      !attempt.knownIds.has(entry.id) && refreshed[index + 1]?.role === 'bot' &&
      !attempt.knownIds.has(refreshed[index + 1].id));

  const showMatchingReply = (attempt: Extract<PendingWrite, {kind:'send'}>) => {
    setText(current => current.trim() === attempt.body ? '' : current);
    setError('');
    setRetryNotice(false);
    setDeliveryNotice('В истории появился такой же вопрос и ответ. Проверьте переписку — повторная отправка не нужна.');
  };

  useLayoutEffect(() => {
    const from = recoveryFocus.current;
    if (!from || working || pendingWrite) return;
    recoveryFocus.current = null;
    if (document.activeElement === document.body || document.activeElement === from)
      outcome.current?.focus({preventScroll:true});
  }, [working, pendingWrite]);

  const checkHistory = async (opener: HTMLButtonElement) => {
    const attempt = pendingWrite;
    if (!attempt || submissionPending.current || olderPending.current) return;
    const epoch = olderEpoch.current;
    submissionPending.current = true;
    setWorking(true);
    setRecoveryWorking(true);
    setError('');
    try {
      const refreshed = await readLatest(epoch);
      if (!refreshed) return;
      if (attempt.kind === 'send' && appearedIn(refreshed, attempt)) {
        showMatchingReply(attempt);
      } else if (attempt.kind === 'send') {
        setRetryNotice(true);
        setDeliveryNotice('История обновлена. Такой вопрос с ответом не найден. Проверьте переписку перед повторной отправкой.');
      } else {
        setDeliveryNotice(refreshed.length
          ? 'История обновлена: в ней есть сообщения. Чтобы очистить её сейчас, подтвердите действие заново.'
          : 'История обновлена: сообщений нет.');
      }
      recoveryFocus.current = opener;
      setPendingWrite(null);
    } catch {
      if (olderEpoch.current === epoch)
        setError('Не удалось проверить историю. Текущая переписка и черновик сохранены. Повторите только проверку.');
    } finally {
      submissionPending.current = false;
      setRecoveryWorking(false);
      setWorking(false);
    }
  };

  const send = async () => {
    if (submissionPending.current || olderPending.current || working || pendingWrite || !historyLoaded || !text.trim()) return;
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1980 || Number(year) > 2100)) {
      setYearError('Укажите год от 1980 до 2100 или оставьте поле пустым.');
      const details = yearInput.current?.closest('details');
      if (details) details.open = true;
      yearInput.current?.focus();
      return;
    }
    if (retryNotice && !window.confirm('Предыдущая отправка не подтверждена. Повторить вручную?')) return;
    const body = text.trim();
    const attempt = {kind:'send' as const, body, knownIds:new Set(messages.map(message => message.id))};
    const epoch = olderEpoch.current;
    setDeliveryNotice('');
    setRetryNotice(false);
    submissionPending.current = true;
    setWorking(true);
    setError('');
    onComposerSubmit?.();
    const allowAiProcessing=aiAvailable && aiMode && aiConsent && aiQuota?.available===true;
    setAiConsent(false); // Consent applies only to this explicit submit, never a later one.
    try {
      const result = await post<{ userMessage: BotMessage; message: BotMessage; freePilot: true; handoffSuggested?: boolean; aiQuota?:AiQuota|null }>('/api/trakbot/answer', {
        message: body, allowAiProcessing,
        vehicle: { ...(make.trim() && { make: make.trim() }), ...(model.trim() && { model: model.trim() }),
          ...(year && { year: Number(year) }), ...(ecu.trim() && { ecu: ecu.trim() }) },
      });
      if (olderEpoch.current !== epoch) return;
      if (!result?.userMessage || !result.message) throw new Error('Некорректный ответ');
      setMessages((old) => [...old, result.userMessage, result.message]);
      setAiQuota(usableQuota(result.aiQuota));
      setJustAnsweredId(result.message.id);
      setText('');
    } catch (e: any) {
      if (olderEpoch.current !== epoch || e?.code === 'session_changed') return;
      if (e?.status === 400 && ['validation','invalid_message','trakbot_rate_limit'].includes(e?.code)) {
        setError(e.message || 'Запрос отклонён. Проверьте поля и повторите отправку.');
        return;
      }
      // A fresh matching pair avoids an unsafe resend; it does not prove delivery.
      try {
        const refreshed = await readLatest(epoch);
        if (!refreshed) return;
        if (appearedIn(refreshed, attempt)) {
          showMatchingReply(attempt);
          return;
        }
      } catch { /* Retain the visible history until a successful read. */ }
      if (olderEpoch.current !== epoch) return;
      setPendingWrite(attempt);
      setError('Отправка не подтверждена. Черновик сохранён. Проверьте историю перед повтором.');
    } finally {
      submissionPending.current = false;
      setWorking(false);
    }
  };

  const clearConversation = async () => {
    if (submissionPending.current || olderPending.current || working || pendingWrite || !historyLoaded || !messages.length || !window.confirm('Очистить всю личную переписку с TrakBot? Отменить действие нельзя.')) return;
    const epoch = olderEpoch.current;
    submissionPending.current = true;
    setWorking(true);
    setRecoveryWorking(true);
    setError('');
    setDeliveryNotice('');
    try {
      const result = await del<{cleared: true}>('/api/trakbot/messages');
      if (olderEpoch.current !== epoch) return;
      if (result?.cleared !== true) throw new Error("Очистка не подтверждена");
      setMessages([]);setNextBefore(null);setOlderResult(null);
      setAiMode(false);setAiConsent(false);
      setJustAnsweredId(null);
      setRetryNotice(false);
    } catch (e: any) {
      if (olderEpoch.current !== epoch || e?.code === 'session_changed') return;
      setPendingWrite({kind:'clear'});
      setError('Сервер не подтвердил очистку. Проверьте историю, прежде чем повторять действие.');
    } finally {
      submissionPending.current = false;
      setRecoveryWorking(false);
      setWorking(false);
    }
  };

  const Frame = compact ? 'div' : 'main';
  return <Frame className={compact ? 'trakbot-compact-body' : undefined}>
    {!compact && <Back to="help" />}
    {compact ? <h2 className="trakbot-compact-title">TrakBot</h2> : <div className="trakbot-chat-title"><TrakBotGuideMascot reactTo="hello" size="small" ambient/><h1>TrakBot</h1></div>}
    {!compact&&me&&inbox&&inbox.count>0&&<div className="trakbot-full-inbox">
      {inbox.delivered&&<b>Почту привёз!</b>}
      <a href="#/notifications" aria-label={`Открыть уведомления: ${inbox.count>99?'больше 99':inbox.count} непрочитанных`}>Открыть уведомления <span aria-hidden="true">({inbox.count>99?'99+':inbox.count})</span></a>
    </div>}
    {!compact && <details className="card flat stack">
      <summary>Как работает ТракБот</summary>
      <p><b>Помощник TrakSOS для водителей и мастеров.</b> Подсказывает, где найти нужный раздел, помогает
        разобрать найденную справку и ищет запчасть по названию или артикулу.</p>
      <p className="note">Например: «Датчик скорости на Scania». ТракБот уточнит модель и покажет, что есть
        в справочнике. Если совпадение не подтверждено, он так и скажет.</p>
      <p className="note">Если готового ответа нет, ИИ может помочь с уточнением, когда эта опция доступна.
        Ответы с ИИ помечены. ИИ не подменяет диагностику и не оформляет заказ за вас.</p>
    </details>}
    {!compact && <div className="sub">{isTech ? 'Помощник мастера и СТО.' : 'Помощник для водителя.'} Личный чат, без публикаций в общем эфире.</div>}
    {compact ? <details className="trakbot-advice-compact">
      <summary>Важно: советы справочные, не диагноз</summary>
      <p>{advice} <a href="#/rules" onClick={onNavigate}>Условия</a></p>
    </details> : <p className="trakbot-advice" role="note">{advice} <a href="#/rules" onClick={onNavigate}>Условия</a></p>}
    <details className="card flat trakbot-vehicle" open={showVehicleInitially||undefined}>
      <summary><b>Данные машины (необязательно)</b></summary>
      <div className="stack" style={{ gap: 8 }}>
      <div className="grid2">
        <input className="field" maxLength={60} value={make} onChange={(e) => {setMake(e.target.value);setAiConsent(false);}} placeholder="Марка, например Scania" aria-label="Марка" />
        <input className="field" maxLength={60} value={model} onChange={(e) => {setModel(e.target.value);setAiConsent(false);}} placeholder="Модель" aria-label="Модель" />
        <div className="stack" style={{gap:4}}>
          <input ref={yearInput} className="field" inputMode="numeric" maxLength={4} value={year}
            aria-invalid={!!yearError} aria-describedby={yearError ? yearErrorId : undefined}
            onChange={(e) => { setYear(e.target.value.replace(/\D/g, '').slice(0, 4)); setYearError(''); setAiConsent(false); }}
            placeholder="Год выпуска" aria-label="Год выпуска" />
          {yearError && <span id={yearErrorId} role="alert" className="note">{yearError}</span>}
        </div>
        <input className="field" maxLength={60} value={ecu} onChange={(e) => {setEcu(e.target.value);setAiConsent(false);}} placeholder="Блок, например EDC" aria-label="Блок управления" />
      </div>
      {contextKey && <label className="note"><input type="checkbox" checked={rememberVehicle} onChange={event => setRememberVehicle(event.target.checked)}/> Запомнить эти данные машины только в этой вкладке</label>}
      {messages.length > 0 && !make.trim() && !model.trim() && !year.trim() && !ecu.trim() &&
        <span className="note" role="status">Следующий вопрос будет без привязки к машине. При необходимости заполните данные заново.</span>}
      <span className="note">Общий OBD-II справочник — не заводская диагностика. Если кода или достоверных данных нет, TrakBot скажет об этом прямо.</span>
      </div>
    </details>
    {canConsult&&<TrakBotParts key={JSON.stringify([me?.id,getSessionEpoch()])} onNavigate={onNavigate}/>}
    <section className="card trakbot-dialog">
      {aiAvailable && <div className="stack">
        <label className="row">
          <input type="checkbox" role="switch" checked={aiMode} onChange={event=>{
            setAiMode(event.currentTarget.checked);setAiConsent(false);
          }} />
          <span>Подсказки ИИ</span>
        </label>
        {!aiMode && <span className="note">Выключены: только справочник и ответы TrakBot без ИИ. Лимит не расходуется.</span>}
        <span className="note" role="status">{aiQuota
            ? `Осталось ИИ-запросов: сегодня ${Math.max(0,aiQuota.dayLimit-aiQuota.today)} из ${aiQuota.dayLimit} · в этом месяце ${Math.max(0,aiQuota.monthLimit-aiQuota.month)} из ${aiQuota.monthLimit} (МСК).`
            : 'Лимит ИИ не подтверждён. Сейчас ответит только справочник.'}</span>
        {aiMode && <>
          {aiQuota && !aiQuota.available && <span className="note">ИИ сейчас недоступен. Справочник работает без расхода лимита.</span>}
          {aiQuota?.available && <label className="note">
            <input type="checkbox" checked={aiConsent} onChange={event=>setAiConsent(event.currentTarget.checked)} />
            {aiTransport==='local'
              ? 'Разрешаю локальной модели обработать обезличенные подсказки для этого вопроса, если нет готового ответа.'
              : 'Разрешаю передать внешней модели обезличенные справочные подсказки для этого вопроса, если нет готового ответа.'}
            {' '}Без оплаты. Согласие не сохраняется.
          </label>}
        </>}
      </div>}
      {historyLoaded&&nextBefore&&<button type="button" className="btn ghost small" disabled={working||olderLoading||!!pendingWrite}
        onClick={event=>void loadOlder(event.currentTarget)}>
        {olderLoading?'Загружаем ранние сообщения…':olderResult?.error?'Повторить загрузку ранних сообщений':'Показать более ранние сообщения'}
      </button>}
      {olderResult&&<p ref={olderStatus} tabIndex={-1} role={olderResult.error?'alert':'status'} className="note">{olderResult.text}</p>}
      <div className="msgs" ref={msgBox} aria-live="polite" style={{ minHeight: compact ? 0 : 240, maxHeight: compact ? undefined : '50vh', overflowY: 'auto' }}>
        {historyLoading && <div className="note" role="status">Загружаю личную переписку…</div>}
        {historyLoaded && !messages.length && <BotBubble message={{ id: 'initial', role: 'bot', body: initialGreeting, created_at: '' }} onNavigate={onNavigate} />}
        {historyLoaded && messages.map((message, index) => message.role === 'bot'
          ? <BotBubble key={message.id} message={message} newest={message.id === justAnsweredId} onNavigate={onNavigate}
              onConsult={() => {
                if (!canConsult || !me?.id) return;
                const previous = messages[index - 1];
                const question = previous?.role === 'user' ? previous.body : '';
                if (!window.confirm('Открыть форму консультации? Перенесём исходный вопрос, если он есть в истории. Машину выберите сами. Заявка не будет отправлена.')) return;
                prepareTrakbotConsultation(me.id, question);
                onNavigate?.();
                location.hash = '#/new/consult?from=trakbot';
              }}
              canConsult={canConsult} canUseTech={canUseTech} canUseFieldDocs={canUseFieldDocs} canUseInsurance={canUseInsurance} />
          : <div key={message.id} className="msg me trakbot-message--user">
            <span className="b" style={{ whiteSpace: 'pre-wrap' }}>{message.body}</span>
          </div>)}
        {working && !recoveryWorking && <div className="trakbot-typing" role="status" aria-label="TrakBot готовит ответ">
          <TrakBotGuideMascot reactTo="typing" size="small" />
          <span>Разбираюсь с вопросом</span>
          <span className="trakbot-typing-dots" aria-hidden="true"><i/><i/><i/></span>
        </div>}
        <div ref={end} />
      </div>
      {historyError && <div className="stack" role="alert" style={{ gap: 8 }}>
        <span className="note" style={{ color: 'var(--danger, #b42318)' }}>{historyError}</span>
        <button type="button" className="btn ghost small" disabled={historyLoading || working}
          onClick={() => setHistoryAttempt((n) => n + 1)}>Повторить загрузку переписки</button>
      </div>}
      {error && <div role="alert" className="note" style={{ color: 'var(--danger, #b42318)' }}>{error}</div>}
      {deliveryNotice && <div ref={outcome} tabIndex={-1} role="status" className="note">{deliveryNotice}</div>}
      {pendingWrite && <button type="button" className="btn ghost small"
        aria-disabled={working} onClick={event => void checkHistory(event.currentTarget)}>
        {working ? 'Проверяем историю…' : 'Проверить историю'}
      </button>}
      <form className="compose" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <input className="field" maxLength={700} disabled={!historyLoaded || working} value={text} onChange={(e) => {setText(e.target.value);setAiConsent(false);}} placeholder="Например: Iveco, ошибка P0087..." aria-label="Сообщение TrakBot" />
        {speechAvailable && <button type="button" className="btn ghost small" aria-label={listening ? 'Остановить запись голоса' : 'Надиктовать вопрос'} title="Надиктовать вопрос — ответ придёт текстом" onClick={startDictation}>{listening ? 'Стоп' : '🎙'}</button>}
        <button type="submit" className="trakbot-send" disabled={!historyLoaded || working || olderLoading || !!pendingWrite || !text.trim()}>{working ? '...' : 'Отправить'}</button>
      </form>
    </section>
    {!compact && <TrakBotReactionGallery />}
    {compact
      ? <div className="trakbot-compact-footer">
          <span>Бесплатно · Без автоплатежей</span>
          <a href="#/trakbot" onClick={onNavigate}>Полный чат и настройки</a>
        </div>
      : <span className="note">Сейчас это бесплатный помощник, без автоплатежей. Платные консультации — отдельно, только после явного согласия. Голосовой ввод включается отдельно после проверки устройства и приватности.</span>}
    {!compact && !!messages.length && <button type="button" className="btn ghost small" disabled={working||olderLoading||!!pendingWrite}
      aria-label="Очистить историю TrakBot" onClick={() => void clearConversation()}>Очистить мою переписку</button>}
    {!compact && canUseTech && <a href="#/tech/codes" className="btn ghost" onClick={onNavigate}>Технический справочник кодов для специалистов</a>}
  </Frame>;
}

export function TechCodes() {
  const { me } = useMe();
  const identity = [me?.id ?? 'guest', (me?.roles ?? []).join(','), me?.performer?.verification ?? ''].join(':');
  return <TechCodesSession key={identity} />;
}

function TechCodesSession() {
  const { me } = useMe();
  const permitted = !!me?.roles.some((role) => ['admin','moderator'].includes(role)) ||
    (!!me?.roles.some((role) => ['master','service'].includes(role)) && me?.performer?.verification === 'approved');
  const [term, setTerm] = useState('');
  const [items, setItems] = useState<CodeRecord[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const searchSequence = useRef(0);
  if (!permitted) return <main><Back to="help" /><h1>Доступ ограничен</h1><p>Справочник доступен подтверждённым техническим специалистам и сотрудникам.</p></main>;
  const search = async () => {
    const query = term.trim();
    if (query.length < 2 || busy) return;
    const request = ++searchSequence.current;
    setBusy(true); setSearched(false); setError(''); setItems([]);
    try {
      const result = await get<{items: CodeRecord[]}>(`/api/tech/codes?q=${encodeURIComponent(query)}`);
      if (request === searchSequence.current) {
        setItems(Array.isArray(result.items) ? result.items : []);
        setSearched(true);
      }
    } catch (e: any) {
      if (request === searchSequence.current) setError(e.message || 'Ошибка поиска');
    } finally {
      if (request === searchSequence.current) setBusy(false);
    }
  };
  return <main>
    <Back to="trakbot" />
    <h1>Техническая база TrakSOS</h1>
    <p className="sub">Справочник кодов с происхождением данных и пометками достоверности. Не заменяет заводскую документацию.</p>
    <div className="row" style={{flexWrap:'wrap'}}>
      <a className="btn ghost small" href="#/tech/cases">Реальные случаи ремонта</a>
      {me?.roles.includes('admin') && <a className="btn ghost small" href="#/tech/review">Проверить новые кейсы</a>}
    </div>
    <form className="compose" onSubmit={(e) => {e.preventDefault();void search();}}>
      <input aria-label="Поиск кода" className="field" placeholder="Код или фрагмент названия" value={term}
        onChange={(e) => {
          searchSequence.current += 1;
          setTerm(e.target.value); setItems([]); setSearched(false); setError(''); setBusy(false);
        }} />
      <button className="btn small" disabled={busy || term.trim().length < 2}>Искать</button>
    </form>
    {busy && <p role="status" className="note">Ищу в техническом справочнике…</p>}
    {error && <p role="alert">{error} <button type="button" className="btn ghost small" onClick={() => void search()}>Повторить поиск</button></p>}
    {items.map((it) => <details key={it.code + ':' + it.source_url} className="card">
      <summary><b>{it.code}</b> · {it.title_ru || it.title_en}</summary>
      <div className="stack">
        <p style={{whiteSpace:'pre-wrap'}}>{it.detail_ru || it.detail_en || 'Подробности не проверены'}</p>
        <span className="note">Статус: {it.review_state === 'pilot' ? 'проверка пилотной карточки' : it.review_state === 'external_reviewed' ? 'проверено внешним источником; не заводская верификация' : 'не проверено'}</span>
        {it.source_url.startsWith('https://') && <a href={it.source_url} target="_blank" rel="noopener noreferrer">Источник данных</a>}
      </div>
    </details>)}
    {searched && !busy && !error && items.length === 0 && <span className="note">Совпадений пока нет. Проверь точность кода и блок управления.</span>}
  </main>;
}
