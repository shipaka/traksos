import { useEffect, useRef, useState } from 'react';
import { get, post, del } from '../api.ts';
import { Back, useMe } from '../ui.tsx';
import { prepareTrakbotConsultation } from '../trakbotConsultationHandoff.ts';
import { BOT_REACTIONS, botReactionFor, TrakBotMascot, TrakBotReactionGallery } from '../trakbotMascot.tsx';

interface BotMessage { id: string; role: 'user'|'bot'; body: string; created_at: string; action_path?: string|null; action_label?: string|null; }
const allowedRoutes = new Set(['/orders','/work/jobs','/base','/profile','/shop','/garage',
  '/fleet','/economics','/insurance/request/new','/support','/help','/rules',
  '/help/case/refuses-to-pay','/help/case/no-show','/help/case/bill-changed']);
const advice = 'TrakBot даёт справочные рекомендации, не диагноз. Он может ошибаться: проверяй важное с мастером. При проблемах с тормозами, рулевым или подвеской не продолжай движение.';
interface BotHistory { messages: BotMessage[]; freePilot: true; aiAvailable?: boolean; aiTransport?: 'api'|'local'; nextBefore?: string|null; }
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
      <TrakBotMascot reaction={reaction} size="small" />
      <div className="trakbot-bot-content">
        <div className="trakbot-bot-head"><strong className="trakbot-bot-name">TrackSalesBot</strong>
          <span className="trakbot-bot-state">{label}</span>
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
export function TrakBotChat(props: { compact?: boolean; onNavigate?: () => void; onComposerSubmit?: () => void } = {}) {
  const { me } = useMe();
  const identity = [me?.id ?? 'guest', (me?.roles ?? []).join(','), me?.performer?.verification ?? ''].join(':');
  return <TrakBotChatSession key={identity} {...props} />;
}

function TrakBotChatSession({ compact = false, onNavigate, onComposerSubmit }: { compact?: boolean; onNavigate?: () => void; onComposerSubmit?: () => void } = {}) {
  const { me } = useMe();
  const [messages, setMessages] = useState<BotMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [nextBefore,setNextBefore]=useState<string|null>(null);
  const [olderLoading,setOlderLoading]=useState(false);
  const [olderError,setOlderError]=useState('');
  const olderLock=useRef(false);
  const olderScroll=useRef<{height:number;top:number}|null>(null);
  const unresolved=useRef<{body:string;knownIds:Set<string>}|null>(null);
  const [needsRead,setNeedsRead]=useState(false);
  const [clearUncertain,setClearUncertain]=useState(false);
  const [yearError,setYearError]=useState('');
  const yearField=useRef<HTMLInputElement>(null);
  const submissionPending = useRef(false);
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
  const [uncertainDelivery, setUncertainDelivery] = useState(false);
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
    setNextBefore(null);
    setAiAvailable(false);
    setAiConsent(false);
    get<BotHistory>('/api/trakbot/messages')
      .then((result) => {
        if (!live) return;
        if(!Array.isArray(result.messages))throw Error('Некорректная история');
        setMessages(result.messages);setNextBefore(result.nextBefore??null);
        setAiAvailable(!!result.aiAvailable);
        setAiTransport(result.aiTransport === 'local' ? 'local' : 'api');
        setHistoryLoaded(true);
      })
      .catch((e) => { if (live) setHistoryError(e.message || 'Не удалось загрузить личную переписку'); })
      .finally(() => { if (live) setHistoryLoading(false); });
    return () => { live = false; };
  }, [historyAttempt]);
  useEffect(() => { if(msgBox.current){const old=olderScroll.current;msgBox.current.scrollTop=old?old.top+msgBox.current.scrollHeight-old.height:msgBox.current.scrollHeight;olderScroll.current=null;} }, [messages.length, working]);
  const loadOlder=async()=>{
    if(!nextBefore||working||olderLock.current||submissionPending.current)return;
    olderLock.current=true;setOlderLoading(true);setOlderError('');
    try{
      const page=await get<BotHistory>('/api/trakbot/messages?before='+encodeURIComponent(nextBefore));
      if(!Array.isArray(page.messages))throw Error('Некорректная история');
      if(msgBox.current&&page.messages.length)olderScroll.current={height:msgBox.current.scrollHeight,top:msgBox.current.scrollTop};
      setMessages(old=>{const ids=new Set(old.map(m=>m.id));return [...page.messages.filter(m=>!ids.has(m.id)),...old];});
      setNextBefore(page.nextBefore&&page.nextBefore!==nextBefore?page.nextBefore:null);
    }catch{setOlderError('Не удалось загрузить ранние сообщения. Повторите чтение.');}
    finally{olderLock.current=false;setOlderLoading(false);}
  };
  const reconcile=async()=>{
    const history=await get<BotHistory>('/api/trakbot/messages');
    if(!Array.isArray(history.messages))throw Error('Некорректная история');
    const refreshed=history.messages;
    setMessages(refreshed);setNextBefore(history.nextBefore??null);
    setNeedsRead(false);
    const pending=unresolved.current;
    if(pending){
      const appeared=refreshed.some((entry,index)=>entry.role==='user'&&entry.body===pending.body&&!pending.knownIds.has(entry.id)&&refreshed[index+1]?.role==='bot'&&!pending.knownIds.has(refreshed[index+1].id));
      if(appeared){
        setText(current=>current.trim()===pending.body?'':current);setUncertainDelivery(false);unresolved.current=null;
        setError('');setDeliveryNotice('В истории появился такой же вопрос и ответ. Проверьте переписку — повторная отправка не нужна.');
      }else setError('Отправка не подтверждена. История обновлена; отсутствие вопроса не доказывает, что запрос не сохранился.');
    }
  };
  const checkHistory=async()=>{
    if(submissionPending.current||olderLock.current)return;
    submissionPending.current=true;setWorking(true);
    try{
      await reconcile();
      if(clearUncertain){setClearUncertain(false);setError('');setDeliveryNotice('История перечитана. Показано её текущее состояние.');}
    }catch{setNeedsRead(true);setError('Не удалось перечитать историю. Повторите проверку, не отправляя запрос заново.');}
    finally{submissionPending.current=false;setWorking(false);}
  };

  const send = async () => {
    if (submissionPending.current || olderLock.current || working || needsRead || clearUncertain || !historyLoaded || !text.trim()) return;
    if(year && (year.length!==4 || Number(year)<1980 || Number(year)>2100)){setYearError('Укажите год от 1980 до 2100 или оставьте поле пустым.');if(yearField.current){const details=yearField.current.closest('details');if(details)details.open=true;yearField.current.focus();}return;}
    const body = text.trim();
    if (uncertainDelivery && !window.confirm('Предыдущая отправка не подтверждена. Проверьте переписку. Повторить вручную?')) return;
    const knownIds = new Set(messages.map(message => message.id));
    setDeliveryNotice('');
    setUncertainDelivery(false);unresolved.current=null;
    submissionPending.current = true;
    setWorking(true);
    setError('');
    try {
      const result = await post<{ userMessage: BotMessage; message: BotMessage; freePilot: true; handoffSuggested?: boolean }>('/api/trakbot/answer', {
        message: body, allowAiProcessing: aiAvailable && aiConsent,
        vehicle: { ...(make.trim() && { make: make.trim() }), ...(model.trim() && { model: model.trim() }),
          ...(year.length === 4 && { year: Number(year) }), ...(ecu.trim() && { ecu: ecu.trim() }) },
      });
      setMessages((old) => [...old, result.userMessage, result.message]);
      setJustAnsweredId(result.message.id);
      setText('');
    } catch (e: any) {
      // Explicit validated pre-write refusal is not an ambiguous transport failure.
      if(e?.status===400&&['validation','invalid_message','trakbot_rate_limit'].includes(e?.code)){setError(e.message||'Запрос отклонён. Исправьте данные.');return;}
      unresolved.current={body,knownIds};setUncertainDelivery(true);setNeedsRead(true);
      try{await reconcile();}catch{setError('Не удалось подтвердить отправку и перечитать историю. Черновик сохранён; сначала проверьте историю.');}
    } finally {
      submissionPending.current = false;
      setWorking(false);
    }
  };

  const clearConversation = async () => {
    if (submissionPending.current || olderLock.current || working || needsRead || clearUncertain || !historyLoaded || !messages.length || !window.confirm('Очистить всю личную переписку с TrakBot? Отменить действие нельзя.')) return;
    submissionPending.current = true;
    setWorking(true);
    setError('');
    try {
      await del('/api/trakbot/messages');
      setMessages([]);setNextBefore(null);unresolved.current=null;
      setJustAnsweredId(null);
      setText('');
      setDeliveryNotice('');
      setUncertainDelivery(false);
    } catch (e: any) {
      setClearUncertain(true);setNeedsRead(true);setMessages([]);setNextBefore(null);
      try{await reconcile();setClearUncertain(false);setError('');setDeliveryNotice('История перечитана после неподтверждённой очистки. Показано её текущее состояние.');}
      catch{setError('Результат очистки неизвестен. Сначала перечитайте историю; очистка не повторяется автоматически.');}
    } finally {
      submissionPending.current = false;
      setWorking(false);
    }
  };

  const Frame = compact ? 'div' : 'main';
  return <Frame className={compact ? 'trakbot-compact-body' : undefined}>
    {!compact && <Back to="help" />}
    {compact ? <h2 className="trakbot-compact-title">TrackSalesBot</h2> : <div className="trakbot-chat-title"><TrakBotMascot reaction="hello" size="small" ambient/><h1>TrackSalesBot</h1></div>}
    {!compact && <div className="sub">{isTech ? 'Помощник мастера и СТО.' : 'Помощник для водителя.'} Личный чат, без публикаций в общем эфире.</div>}
    {compact ? <details className="trakbot-advice-compact">
      <summary>Важно: советы справочные, не диагноз</summary>
      <p>{advice} <a href="#/rules" onClick={onNavigate}>Условия</a></p>
    </details> : <p className="trakbot-advice" role="note">{advice} <a href="#/rules" onClick={onNavigate}>Условия</a></p>}
    <details className="card flat trakbot-vehicle" open={!compact || undefined}>
      <summary><b>Данные машины (необязательно)</b></summary>
      <div className="stack" style={{ gap: 8 }}>
      <div className="grid2">
        <input className="field" maxLength={60} value={make} onChange={(e) => setMake(e.target.value)} placeholder="Марка, например Scania" aria-label="Марка" />
        <input className="field" maxLength={60} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Модель" aria-label="Модель" />
        <input ref={yearField} className="field" inputMode="numeric" maxLength={4} value={year} aria-invalid={!!yearError} aria-describedby={yearError?"trakbot-year-error":undefined} onChange={(e) => {setYear(e.target.value.replace(/\D/g, '').slice(0, 4));setYearError('');}} placeholder="Год выпуска" aria-label="Год выпуска" />
        {yearError&&<span id="trakbot-year-error" role="alert">{yearError}</span>}
        <input className="field" maxLength={60} value={ecu} onChange={(e) => setEcu(e.target.value)} placeholder="Блок, например EDC" aria-label="Блок управления" />
      </div>
      {contextKey && <label className="note"><input type="checkbox" checked={rememberVehicle} onChange={event => setRememberVehicle(event.target.checked)}/> Запомнить эти данные машины только в этой вкладке</label>}
      {messages.length > 0 && !make.trim() && !model.trim() && !year.trim() && !ecu.trim() &&
        <span className="note" role="status">Следующий вопрос будет без привязки к машине. При необходимости заполните данные заново.</span>}
      <span className="note">Общий OBD-II справочник — не заводская диагностика. Если кода или достоверных данных нет, TrakBot скажет об этом прямо.</span>
      {aiAvailable && <label className="note" style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} />
        {aiTransport === 'local'
          ? 'Разрешаю обработку текста вопроса и краткого контекста локальной ИИ-моделью TrakSOS. Внешнему ИИ-провайдеру этот режим данные не отправляет.'
          : 'Разрешаю отправить текст вопроса, сведения о машине и краткий контекст внешнему ИИ-провайдеру для составления ответа.'}
        {' '}Телефон и VIN маскируются. Без этого согласия работает только справочник.
      </label>}
      </div>
    </details>
    <section className="card trakbot-dialog">
      <div className="msgs" ref={msgBox} aria-live="polite" style={{ minHeight: compact ? 0 : 240, maxHeight: compact ? undefined : '50vh', overflowY: 'auto' }}>
        {nextBefore&&<button type="button" className="btn ghost small" disabled={olderLoading||working||needsRead||clearUncertain} onClick={()=>void loadOlder()}>{olderLoading?"Загружаем ранние сообщения…":"Показать более ранние сообщения"}</button>}
        {olderError&&<p role="alert">{olderError}</p>}
        {historyLoading && <div className="note" role="status">Загружаю личную переписку…</div>}
        {historyLoaded && !messages.length && !clearUncertain && <BotBubble message={{ id: 'initial', role: 'bot', body: initialGreeting, created_at: '' }} onNavigate={onNavigate} />}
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
        {working && <div className="trakbot-typing" role="status" aria-label="TrakBot готовит ответ">
          <TrakBotMascot reaction="typing" size="small" active />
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
      {deliveryNotice && <div role="status" className="note">{deliveryNotice}</div>}
      {(uncertainDelivery||needsRead||clearUncertain)&&<button type="button" className="btn ghost small" disabled={working||olderLoading} onClick={()=>void checkHistory()}>Проверить отправку / обновить историю</button>}
      <form className="compose" onSubmit={(event) => { event.preventDefault(); void send(); onComposerSubmit?.(); }}>
        <input className="field" maxLength={700} disabled={!historyLoaded || working} value={text} onChange={(e) => setText(e.target.value)} placeholder="Например: Iveco, ошибка P0087..." aria-label="Сообщение TrakBot" />
        {speechAvailable && <button type="button" className="btn ghost small" aria-label={listening ? 'Остановить запись голоса' : 'Надиктовать вопрос'} title="Надиктовать вопрос — ответ придёт текстом" onClick={startDictation}>{listening ? 'Стоп' : '🎙'}</button>}
        <button type="submit" className="btn small" disabled={!historyLoaded || working || olderLoading || needsRead || clearUncertain || !text.trim()}>{working ? '...' : 'Отправить'}</button>
      </form>
    </section>
    {!compact && <TrakBotReactionGallery />}
    {compact
      ? <div className="trakbot-compact-footer">
          <span>Бесплатно · Без автоплатежей</span>
          <a href="#/trakbot" onClick={onNavigate}>Полный чат и настройки</a>
        </div>
      : <span className="note">Сейчас это бесплатный помощник, без автоплатежей. Платные консультации — отдельно, только после явного согласия. Голосовой ввод включается отдельно после проверки устройства и приватности.</span>}
    {!compact && !!messages.length && <button type="button" className="btn ghost small" disabled={working||olderLoading||needsRead||clearUncertain}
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
