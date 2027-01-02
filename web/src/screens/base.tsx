// Рембаза (сервис-партнёр): кабинет сервиса и запись клиента в сервис.
import {STO_QUESTION_LIMIT,validStoClock,validStoQuestion,stoBookingClock,stoReplyClock} from './stoBookingReply20261212.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, post, put, rub, fmtTime, onEvent, getToken, getSessionEpoch, ApiError } from '../api.ts';
import { BRANDS, FEE_PURPOSE, PLACES } from '../dict.ts';
import { useAction, useMe, useToast, go, Loading, Field, Back, RubInput } from '../ui.tsx';
import { WorkerNotices } from './ops.tsx';
import { RoadsideMap } from './roadsideMap.tsx';
import { DestinationCard } from './DestinationCard.tsx';
import { destinationActions } from './destinationPoint.ts';
import { VerifiedBadge } from '../verifiedBadge.tsx';
import { VehicleModelPhoto } from '../vehicleVisual.tsx';
import { StoNightAgreementPanel } from './stoNightAgreementPanel.tsx';
import {useStoRecentHistory} from './stoRecentHistory.tsx';
import {native} from '../native.ts';
import {readClientBooking,clientBookingReceipt,type BookingAction,type BookingIntent} from './bookingClientReceipt20261213.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {STO_DELIVERY_STATES,STO_DELIVERY_LABELS,STO_DELIVERY_NEXT,stoDeliveryState,stoDeliveryRows,type StoDeliveryState} from '../stoDeliveryStatus.ts';
// The station workplace always calls the real API. Authorized sandbox accounts
// use the same code on a separate origin and isolated database.
const baseGet = get;
const basePost = post;
const basePut = put;
const baseRoutePath = (path:string) => path.replace(/^\/+/, '');
const baseRouteHref = (path:string) => '#/' + baseRoutePath(path);

export const NEEDS: Record<string, string> = {
  electric: 'Электрика', air: 'Пневматика', engine: 'Двигатель', gearbox: 'КПП', brakes: 'Тормоза',
  chassis: 'Ходовая', tires: 'Шины', hydraulics: 'Гидравлика', ecu: 'Блоки управления', heater: 'Автономка',
  refrigeration: 'Рефрижераторы и холодильные установки', truck_wash: 'Грузовая автомойка', other: 'Другое',
};
const CONDITIONS: Record<string, string> = { parking: 'Стоянка для фуры', pit: 'Яма', lift: 'Подъёмник', night: 'Ночная работа' };
const ACCEPTS: Record<string, [string, string]> = {
  quick: ['Быстрый ремонт', 'в течение 1–2 часов'], day: ['В течение суток', 'поставим в очередь'], long: ['Длительный ремонт', 'машина может стоять у нас'],
};
const STAFF: Record<string, string> = { own: 'Есть у нас', invite: 'Приглашаем', none: 'Нет' };
const REPAIR: [string, string][] = [['arrived', 'Машина приехала'], ['diagnostics', 'Диагностика'], ['in_work', 'В работе'], ['waiting_part', 'Ждём запчасть'], ['agreeing', 'Согласуем с клиентом']];
const WORKS = ['Диагностика', 'Электрика', 'Пневматика', 'Двигатель', 'КПП', 'Тормоза', 'Ходовая', 'Шины', 'Гидравлика', 'Сварка', 'Замена масла и фильтров', 'Рефрижераторы и холодильные установки', 'Грузовая автомойка'];
const DECLINE = ['Нет такого специалиста', 'Нет мест', 'Не работаем с этой маркой'];
const CLARIFY = ['Нужно подробнее о поломке', 'Своим ходом или на эвакуаторе?', 'Нужен госномер прицепа'];
const TONE: Record<string, string> = {
  new: 'accent', clarify: 'warn', declined: 'bad', expected: 'accent', arrived: 'accent', diagnostics: 'accent', in_work: 'accent',
  waiting_part: 'warn', agreeing: 'warn', ready: 'good', invoiced: 'good', closed: '', disputed: 'bad', cancelled: '',
};
const POP: Record<string, string> = { top: 'Обращаются чаще всех', often: 'Обращаются часто', rare: 'Обращаются реже', new: 'Новый на TrakSOS' };

const query = () => new URLSearchParams(location.hash.split('?')[1] ?? '');
const mskDay = (shift = 0) => new Date(Date.now() + 3 * 3600_000 + shift * 86400_000).toISOString().slice(0, 10);
const fmtDay = (d?: string | null, includeYear=false) => {
  const day = typeof d === 'string' ? d.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'Дата уточняется';
  const [y, m, dd] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, dd));
  if (date.toISOString().slice(0, 10) !== day) return 'Дата уточняется';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(includeYear?{year:'numeric' as const}:{}), timeZone: 'UTC' });
};
const carName = (v: any) => [v?.brand, v?.model, v?.year].filter(Boolean).join(' ') || 'Машина';
const toggle = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
const isBookingEvent = (e: any) => e.type === 'booking';

// A station's orders, payout amounts, vehicles and staff actions are private.
// The generic useLoad can keep data after an error and lets an older request
// overwrite newer results. This scoped query makes every render depend on the
// *current account* and the *current query*, even before effects run.
function useBaseLoad<T = any>(
  read: () => Promise<T>, deps: unknown[], reloadOn?: (event: any) => boolean, retainQueue=false
) {
  const { me } = useMe();
  const key = JSON.stringify([me?.id ?? null, ...deps]);
  const activeKey = useRef(key);
  activeKey.current = key;
  const nextRequest = useRef(0), readyRef=useRef(false);
  const readRef = useRef(read);
  readRef.current = read;
  const [state, setState] = useState<{
    key: string; data: T | null; error: string | null; loading: boolean; checkedAt?: string|null
  }>({ key: '', data: null, error: null, loading: true });
  const reload = useCallback(async () => {
    // Keep the last confirmed queue for this account visible during a routine
    // booking event too. Replacing it would unmount drafts for unrelated rows.
    // The freshness gate below still disables all queue replies until readback.
    const keepPrevious=retainQueue;
    const request = ++nextRequest.current;
    const requestKey = activeKey.current;
    readyRef.current=false;
    setState(old=>({key:requestKey,data:keepPrevious&&old.key===requestKey?old.data:null,
      error:keepPrevious&&old.key===requestKey?old.error:null,loading:true,checkedAt:old.key===requestKey?old.checkedAt:null}));
    try {
      const data = await readRef.current();
      if (nextRequest.current === request && activeKey.current === requestKey) {
        readyRef.current=true;
        setState({ key: requestKey, data, error: null, loading: false, checkedAt:new Date().toISOString() });
        return data;
      }
    } catch (reason) {
      if (nextRequest.current === request && activeKey.current === requestKey) {
        const hide=reason instanceof ApiError&&(reason.code==='session_changed'||(reason.status>=400&&reason.status<500&&reason.status!==429));
        setState(old=>({key:requestKey,data:keepPrevious&&!hide&&old.key===requestKey?old.data:null,
          checkedAt:keepPrevious&&!hide&&old.key===requestKey?old.checkedAt:null,
          error:reason instanceof Error?reason.message:'Не удалось загрузить данные',loading:false}));
      }
    }
  }, [retainQueue]);
  useEffect(() => {
    void reload();
    return () => { ++nextRequest.current;readyRef.current=false; };
  }, [key, reload]);
  const eventRef = useRef(reloadOn);
  eventRef.current = reloadOn;
  useEffect(() => {
    if (!eventRef.current) return;
    return onEvent(event => {
      if (eventRef.current?.(event)) void reload();
    });
  }, [key, reload]);
  const current = state.key === key ? state : null;
  const setData = useCallback((next: T | null) => {
    // A confirmed mutation wins over an older in-flight GET. Otherwise a
    // delayed refresh could display the pre-invoice or pre-confirm state.
    ++nextRequest.current;
    setState(existing => existing.key === activeKey.current
      ? { key: existing.key, data: next, error: null, loading: false } : existing);
  }, []);
  return {
    data: current?.data ?? null,
    checkedAt:current?.checkedAt??null,
    canUseQueue:()=>readyRef.current&&!!current&&current.key===activeKey.current&&!current.loading&&!current.error,
    error: current?.error ?? null,
    loading: current?.loading ?? true,
    reload, setData,
  };
}

export function useStationQueue(){
  return useBaseLoad(async()=>{
    const data=await baseGet('/api/base');
    if(!data||!Object.prototype.hasOwnProperty.call(data,'center')||(data.center!==null&&(!data.groups||
      !['requests','expected','repair','ready','done'].every(key=>Array.isArray(data.groups[key])))))
      throw Error('Получен неполный ответ очереди.');
    return data;
  },[getSessionEpoch()],event=>isBookingEvent(event)||event.type==='connection_restored',true);
}

export function StationQueueFreshness({loading,error,checkedAt,reload}:{
  loading:boolean;error:string|null;checkedAt:string|null;reload:()=>void;
}){
  const anchor=useRef<HTMLButtonElement|null>(null);
  const success=useRef<HTMLParagraphElement>(null);
  const [explicitRetry,setExplicitRetry]=useState(false);
  useLayoutEffect(()=>{
    const from=anchor.current;
    if(!from||loading||error)return;
    anchor.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==from)return;
    success.current?.focus({preventScroll:true});
    success.current?.scrollIntoView({block:'center',behavior:'instant'});
  },[loading,error,checkedAt]);
  if(!loading&&!error)return explicitRetry?<p ref={success} className="note" tabIndex={-1} role="status">
    Очередь СТО обновлена.
  </p>:null;
  return <div className={'banner col '+(error?'warn':'')}>
    <span role="status">{loading?'Проверяем актуальность заявок СТО…':'Очередь СТО не обновилась. Ответы недоступны до успешной проверки.'}</span>
    {checkedAt&&<span className="note">Последняя успешная проверка: {fmtTime(checkedAt)}.</span>}
    {error&&<button type="button" className="btn ghost small" aria-disabled={loading}
      onClick={e=>{
        if(loading)return;
        anchor.current=e.currentTarget;setExplicitRetry(true);reload();
      }}>{loading?'Перечитываем очередь…':'Обновить очередь СТО'}</button>}
  </div>;
}

function StationLoading({error,reload,retryButton}: {error:string|null;reload:()=>void;retryButton?:React.Ref<HTMLButtonElement>}) {
  if (!error) return <Loading />;
  return <div className="card stack" role="alert">
    <b>Не удалось получить актуальные данные</b>
    <span className="note">{error}</span>
    <button ref={retryButton} className="btn ghost small" type="button" onClick={reload}>
      Повторить загрузку
    </button>
  </div>;
}

// ═══════════════════════ Кабинет рембазы ═══════════════════════

/** Счёт рембазы: по желанию погасить баллами часть комиссии TrakSOS (не больше половины) */
function InvoicePoints({ amount, value, onChange, disabled=false }: { amount: number | null; value: number | null; onChange: (v: number | null) => void; disabled?:boolean }) {
  const a = useBaseLoad(() => (amount ? baseGet(`/api/base/points?amount=${amount}`) : Promise.resolve(null)), [amount]);
  const max: number = a.data?.max ?? 0;
  if (!amount) return null;
  if (a.error) return <div className="note" role="alert">
    Не удалось проверить доступные баллы для этого счёта.
    <button className="btn ghost small" type="button" onClick={a.reload}>Повторить проверку баллов</button>
  </div>;
  if (max <= 0) return null;
  const on = value != null && value > 0;
  return (
    <div className="card flat" style={{ gap: 6 }}>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}><input type="checkbox" disabled={disabled} checked={on} onChange={(e) => onChange(e.target.checked ? max : null)} style={{ marginTop: 3 }} />
        <span>Погасить комиссию баллами — у вас {Math.round(a.data.balance / 100).toLocaleString('ru-RU')}, в этом счёте можно до {Math.round(max / 100).toLocaleString('ru-RU')}</span></label>
      {on && <Field label="Сколько баллов"><RubInput disabled={disabled} value={value} onChange={(v) => onChange(v == null ? null : Math.min(v, max))} /></Field>}
    </div>
  );
}

export function StationAvailability(){
  const {me}=useMe();
  const token=getToken();
  return <StationAvailabilitySession key={JSON.stringify([me?.id,token])} token={token}/>;
}
type StationAdmission = {paused:boolean;verification:string;hours:string|null};
function decodeStationAdmission(value:unknown):StationAdmission {
  if(!value||typeof value!=='object')throw new Error('Получен неполный статус приёма СТО');
  const data=value as Record<string,unknown>;
  if(typeof data.paused!=='boolean'||typeof data.verification!=='string'||!data.verification.trim())
    throw new Error('Получен неполный статус приёма СТО');
  return {paused:data.paused, verification:data.verification,
    hours:typeof data.hours==='string'&&data.hours.trim()?data.hours.trim():null};
}
function StationAvailabilitySession({token}:{token:string|null}){
  const pending=useRef(false),manualPending=useRef(false),mounted=useRef(true);
  const state=useBaseLoad<StationAdmission>(
    async()=>decodeStationAdmission(await baseGet('/api/base/availability')),[token],
    e=>!pending.current&&!manualPending.current
      &&(e.type==='service_availability_changed'||(e.type==='connection_restored'&&e.reconnected===true)));
  const [open,setOpen]=useState(false);
  const [saving,setSaving]=useState(false);
  const statusButton=useRef<HTMLButtonElement>(null),retryButton=useRef<HTMLButtonElement>(null);
  const focusOrigin=useRef<Element|null>(null);
  const requestedStatus=useRef<boolean|null>(null);
  const [notice,setNotice]=useState<{text:string;paused:boolean;verification:string}|null>(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const current=()=>mounted.current&&getToken()===token;
  useEffect(()=>{
    const refresh=()=>{if(current()&&!pending.current&&!manualPending.current)void state.reload();};
    const visible=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('online',refresh);
    document.addEventListener('visibilitychange',visible);
    return()=>{window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',visible);};
  },[state.reload,token]);
  const confirmed=!state.loading&&!state.error&&state.data!==null;
  const approved=confirmed&&state.data!.verification==='approved';
  useLayoutEffect(()=>{
    if(state.loading||saving)return;
    const origin=focusOrigin.current;
    focusOrigin.current=null;
    if(confirmed&&requestedStatus.current!==null){
      const expected=requestedStatus.current;
      requestedStatus.current=null;
      const actual=state.data!.paused;
      const verification=state.data!.verification;
      const text=actual===expected?(actual?'Приём приостановлен. Статус подтверждён сервером.':verification==='approved'?'Приём разрешён. Статус подтверждён сервером.':'Настройка сохранена. Приём недоступен до проверки СТО.')
        :'Запрошенный статус не подтверждён. Показано текущее состояние.';
      setNotice({text,paused:actual,verification});
      if(actual===expected)setOpen(false);
    }
    const active=document.activeElement;
    if(origin&&(active===document.body||active===origin)){
      const target=confirmed?statusButton.current:retryButton.current;
      target?.focus();
      if(target&&window.CSS?.supports?.('selector(:focus-visible)'))keepQueueControlVisible(target);
    }
  },[confirmed,state.loading,state.data,saving]);
  async function retry(trigger:HTMLButtonElement){
    if(manualPending.current||pending.current||!current())return;
    if(document.activeElement===trigger)focusOrigin.current=trigger;
    manualPending.current=true;
    try{await state.reload();}finally{manualPending.current=false;}
  }
  async function choose(paused:boolean){
    if(!confirmed||pending.current||manualPending.current||!current())return;
    setNotice(null);
    if(state.data!.paused===paused){setOpen(false);statusButton.current?.focus({preventScroll:true});return;}
    focusOrigin.current=document.activeElement!==document.body?document.activeElement:null;
    requestedStatus.current=paused;
    pending.current=true;setSaving(true);
    try{await basePut('/api/base/availability',{paused});}
    catch{/* A lost receipt does not decide whether the update took effect. */}
    finally{
      if(current()){
        await state.reload();
        if(current())setSaving(false);
      }
      pending.current=false;
    }
  }
  return <div className="stack" aria-label="Доступность СТО для новых записей">
    <button ref={statusButton} className="opt" type="button" disabled={!confirmed||saving} aria-expanded={open&&confirmed}
      onClick={()=>{setOpen(v=>!v);setNotice(null);}}>
      <span className={'dot '+(approved&&!state.data!.paused?'on':'')} aria-hidden="true"/>
      Статус · {confirmed?(state.data!.paused?'Приём приостановлен':approved?'Приём разрешён':'Недоступен до проверки'):'Уточняется'} ⌄
    </button>
    {confirmed&&!approved&&<small>Приём клиентов доступен только после проверки СТО.</small>}
    {confirmed&&<small>Часы работы: {state.data!.hours??'не указаны'}. Запись зависит также от графика.</small>}
    {state.error&&!saving&&<div className="stack">
      <small role="alert">{requestedStatus.current!==null?'Изменение не подтверждено: не удалось проверить статус.':'Не удалось проверить статус.'}</small>
      <button ref={retryButton} type="button" className="btn ghost small" style={{minHeight:44}} onClick={e=>void retry(e.currentTarget)}>Повторить</button>
    </div>}
    {saving&&<small role="status">Проверяем сохранённый статус…</small>}
    {confirmed&&!saving&&notice?.paused===state.data!.paused&&notice.verification===state.data!.verification&&<small role="status">{notice.text}</small>}
    {open&&confirmed&&<div className="stack">
      <button className="opt" type="button" disabled={saving} aria-pressed={!state.data!.paused} onClick={()=>void choose(false)}>{approved?'Разрешить новые записи':'Разрешить записи после проверки'}</button>
      <button className="opt" type="button" disabled={saving} aria-pressed={state.data!.paused} onClick={()=>void choose(true)}>Приостановить приём</button>
      <small>Текущие записи и ремонты сохраняются.</small>
    </div>}
    <a className="note" href="#/base/me">Настройки графика и приёма →</a>
  </div>;
}

type StationTab = 'req' | 'cars' | 'expected' | 'ready' | 'done';
type StoHistoryReturn={marker:number;scope:string;route:string;id:string;query:string;page:number};
let historyVisit=0;
// The search may contain a name or plate: keep it in memory, never in the URL
// or persistent browser history. Only an opaque matching marker is stored there.
let recentHistoryReturn:StoHistoryReturn|null=null;
function readHistoryReturn(scope:string){
  const state=window.history.state;
  return recentHistoryReturn?.scope===scope&&recentHistoryReturn.route===location.hash&&
    recentHistoryReturn.marker===state?.stoHistoryReturn?recentHistoryReturn:null;
}
export function BaseHome({ initialTab='req' }: { initialTab?: StationTab } = {}) {
  const { me } = useMe();
  const returnId=query().get('returnId');
  const tab=query().get('tab')==='expected'?'expected':initialTab;
  const scope=(me?.id??'guest')+':'+getSessionEpoch();
  return <BaseHomePanel key={scope+':'+tab+':'+(returnId??'')} initialTab={tab} returnId={returnId} scope={scope} />;
}
function BaseHomePanel({ initialTab,returnId,scope }: { initialTab: StationTab;returnId:string|null;scope:string }) {
  const { me } = useMe();
  const cab=useStationQueue();
  const queueBlocked=cab.loading||!!cab.error;
  const queueHeading=useRef<HTMLHeadingElement>(null),queueRetry=useRef<HTMLButtonElement>(null);
  const retryFrom=useRef<HTMLButtonElement|null>(null);
  useLayoutEffect(()=>{
    const from=retryFrom.current;
    if(!from||cab.loading)return;
    retryFrom.current=null;
    // Don't steal focus if the user already moved to navigation while waiting.
    if(document.activeElement!==document.body&&document.activeElement!==from)return;
    (cab.data?queueHeading.current:queueRetry.current)?.focus();
  },[cab.loading,cab.data,cab.error]);

  const [backToHistory]=useState(()=>readHistoryReturn(scope));
  const [tab, setTab] = useState<StationTab>(backToHistory?'done':initialTab);
  const [delivery,setDelivery]=useState<StoDeliveryState>('ready');
  const historyItems=cab.data?.groups?.done;
  const historyReadSettled=Array.isArray(historyItems)&&!!cab.checkedAt&&!cab.loading&&!cab.error;
  const history=useStoRecentHistory<any>(historyItems??[],undefined,backToHistory,historyReadSettled);
  const restored=useRef(false),historyRestored=useRef(false);
  const [missingHistoryEntry,setMissingHistoryEntry]=useState(false);
  const missingNotice=useRef<HTMLParagraphElement>(null);
  const restorePage=backToHistory?history.pageFor(row=>row.id===backToHistory.id):null;
  useLayoutEffect(()=>{
    if(!backToHistory||!cab.data||historyRestored.current||tab!=='done')return;
    if(restorePage!==null&&restorePage!==history.current){history.restorePage(restorePage);return;}
    historyRestored.current=true;
    const el=document.getElementById('sto-history-'+backToHistory.id);
    if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'center',behavior:'auto'});}
    else setMissingHistoryEntry(true);
  },[backToHistory,cab.data,tab,restorePage,history.current,history.restorePage]);
  useLayoutEffect(()=>{if(missingHistoryEntry&&tab==='done')missingNotice.current?.focus();},[missingHistoryEntry,tab]);
  useEffect(()=>{if(!returnId||restored.current||tab!=='expected'||!cab.data)return;const frame=requestAnimationFrame(()=>{const el=document.getElementById('sto-expected-'+returnId);if(el){restored.current=true;el.focus({preventScroll:true});el.scrollIntoView({block:'center'});}});return ()=>cancelAnimationFrame(frame);},[returnId,tab,cab.data]);
  const { busy, run } = useAction();
  if (!cab.data) return <main>{<WorkerNotices audience="service" />}<StationLoading error={cab.error} retryButton={queueRetry} reload={()=>{
    retryFrom.current=queueRetry.current;void cab.reload();
  }} /></main>;
  const { center, groups } = cab.data;
  // Новая рембаза: на главной — что будет дальше, сама карточка — во вкладке «Карточка»
  if (!center) return (
    <main className="base-workspace service-onboarding">{<WorkerNotices audience="service" />}
      <div className="base-onboarding-hero">
        <h1 ref={queueHeading} tabIndex={-1}>{queueBlocked?'Подключение рембазы уточняется':'Подключите рембазу'}</h1>
        <div className="sub">Три шага — и клиенты TrakSOS начнут записываться к вам, а мастера советовать вас после диагностики</div>
        {!native.isApp&&<div className="base-command-actions"><a className="btn ghost small" href="#/trakbot">Открыть TrakBot</a></div>}
      </div>
      {queueBlocked&&<div className="banner col" role="status"><span>{cab.loading?'Проверяем подключение рембазы…':'Не удалось проверить подключение рембазы.'} Пока показан результат последней успешной проверки.</span>{cab.error&&<button type="button" className="btn ghost small" disabled={cab.loading} onClick={cab.reload}>Повторить проверку подключения</button>}</div>}
      <div className="card col">
        <b>1. Заполните карточку сервиса</b>
        <span className="note">Название, адрес, часы, какие марки и работы берёте, есть ли стоянка и яма.</span>
        <a className="btn" href={baseRouteHref('base/me')}>Заполнить карточку</a>
      </div>
      <div className="card col">
        <b>2. Пройдите проверку</b>
        <span className="note">Модератор сверит ИНН, вывеску и въезд, ремзону. Обычно в течение дня.</span>
      </div>
      <div className="card col">
        <b>3. Принимайте записи</b>
        <span className="note">Заявки появятся здесь, на главной.</span>
      </div>
    </main>
  );
  const cars = [...groups.repair, ...groups.ready];
  const deliveryRows=stoDeliveryRows<any>(groups.ready,delivery);
  const focus = groups.repair[0] ?? groups.ready[0] ?? groups.expected[0] ?? null;
  return (
    <main className="base-workspace">
{<WorkerNotices audience="service" />}
      <section className="base-command-hero">
        <span className="base-command-eyebrow">TRAKSOS · КАБИНЕТ СЕРВИСНОГО ПАРТНЁРА</span>
        <h1 ref={queueHeading} tabIndex={-1}>Рембаза «{center.name}»</h1>
        <p>{center.address} · {center.hours}</p>
        {!native.isApp&&<div className="base-command-actions"><a className="btn ghost small" href="#/trakbot">Открыть TrakBot</a></div>}
      </section>
      <StationQueueFreshness loading={cab.loading} error={cab.error} checkedAt={cab.checkedAt} reload={cab.reload}/>
      <div className="scroll-x" role="group" aria-label="Разделы заявок рембазы">
        {([['req', `Входящие · ${groups.requests.length}`], ['cars', `Машины у вас · ${cars.length}`], ['expected', `Записи · ${groups.expected.length}`], ['ready', `Выдача и расчёт · ${groups.ready.length}`], ['done', 'История']] as const).map(([k, n]) => (
          <button key={k} className="chip" type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{n}</button>
        ))}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <span className="pill">{center.rating ? `★ ${center.rating.toFixed(1)} · ${center.reviews} отзывов` : 'отзывов пока нет'}</span>
        <VerifiedBadge verified={center.verification === 'approved'} kind="service" compact />
      </div>
      {center.verification !== 'approved' && (
        <div className="banner warn col">
          <b>{center.verification === 'rejected' ? 'Проверка не пройдена' : 'Пройдите проверку TrakSOS'}</b>
          <span className="note">ИНН компании, вывеска и въезд, ремзона, ответственное лицо. Пока проверка не пройдена, клиенты вас на карте не видят.</span>
          <a className="btn ghost small" href="#/support/new">Написать модератору</a>
        </div>
      )}
      <StationAvailability/>
      {center.closedToday && <div className="banner col"><b>Сегодня вы закрыты</b><span className="note">Записаться на сегодня нельзя — только на другие дни.</span></div>}
      {center.confirmDue && (
        <div className="card">
          <b>Раз в неделю: приём всё так же, как отмечено?</b>
          <span className="note">{center.accepts.map((a: string) => ACCEPTS[a]?.[0]).join(' · ') || 'не отмечено'}</span>
          <div className="grid2">
            <button className="btn" disabled={busy||queueBlocked} onClick={async () => { if(!cab.canUseQueue())return; if (await run(() => basePost('/api/base/confirm-accepts',{expected:center.accepts}), 'Спасибо, следующий вопрос — через неделю')) cab.reload(); else cab.reload(); }}>Да, всё так</button>
            <button className="btn ghost" onClick={() => go(baseRoutePath('base/me'))}>Изменить</button>
          </div>
        </div>
      )}
      {focus&&<section className="and20-sto-focus" aria-label="Текущий ремонт или ближайшая запись">
        <div className="and20-sto-focus-heading">
          <strong>{groups.repair.length?'Текущий ремонт':stoDeliveryState(focus.status)?STO_DELIVERY_LABELS[stoDeliveryState(focus.status)!]:(focus.whenDay&&focus.whenDay<mskDay()?'Просроченная запись':'Ближайшая запись')}</strong>
          <span className="and20-state">{focus.statusName||'В работе'}</span>
        </div>
        <div className="and20-sto-focus-vehicle">
          <VehicleModelPhoto brand={focus.vehicle?.brand} model={focus.vehicle?.model}
            year={focus.vehicle?.year} className="and20-sto-photo"/>
          <div><strong>{carName(focus.vehicle)}</strong>
            <p>{focus.needName||'Работы по заявке'}</p>{focus.status==='expected'&&<small>{focus.whenDay?fmtDay(focus.whenDay):'Дата уточняется'}{stoReplyClock(focus,true)}</small>}
            <small>{focus.client?.name||'Клиент из заявки'}</small>
          </div>
        </div>
        <div className="and20-sto-focus-actions">
          <a href={baseRouteHref(`base/car/${focus.id}`)}>Открыть заказ</a>
          {<a href={'#/shop?bookingId='+encodeURIComponent(focus.id)}>Подобрать запчасти</a>}
        </div>
        <small>Расчёт и согласование работ — в карточке этого ремонта.</small>
      </section>}
      {tab === 'req' && (groups.requests.length
        ? groups.requests.map((b: any) => <RequestCard key={b.id} b={b} onDone={cab.reload} blocked={queueBlocked} canRespond={cab.canUseQueue}/>)
        : <div className="empty">Новых запросов пока нет.</div>)}
      {tab === 'expected' && (groups.expected.length ? <div className="rows">
        {groups.expected.map((b:any)=><a key={b.id} id={'sto-expected-'+b.id} className="list-item"
          href={baseRouteHref(`base/car/${b.id}?returnExpected=1`)}>
          <div className="stack" style={{gap:2}}>
            <b>{carName(b.vehicle)}</b>
            <span className="note">{b.client?.name||'Клиент'} · {b.needName||'Осмотр'}
              {' · '}{b.whenDay ? fmtDay(b.whenDay) : 'Дата уточняется'}
              {stoReplyClock(b,true)}</span>
          </div>
          <span className="pill">Открыть ›</span>
        </a>)}
      </div> : <div className="empty">Записей на ремонт пока нет</div>)}
      {tab === 'cars' && (cars.length ? (
        <div className="rows">
          {cars.map((b: any) => (
            <a key={b.id} href={baseRouteHref(`base/car/${b.id}`)} className="list-item">
              <div className="stack" style={{ gap: 2 }}>
                <b>{carName(b.vehicle)} · {b.vehicle?.plate ?? 'без номера'}</b>
                <span className="note">{b.client?.name} · {b.needName} · {b.status === 'expected' ? `ожидаем ${fmtDay(b.whenDay)}${stoReplyClock(b,true)}` : b.daysInRepair ? `в ремонте ${b.daysInRepair} дн.` : ''}</span>
                {b.stillHereDue && <span className="note" style={{ color: 'var(--warn)' }}>Отметьте: машина ещё у вас?</span>}
              </div>
              <span className={`pill ${TONE[b.status]}`}>{b.statusName}</span>
            </a>
          ))}
          <span className="note">Нажмите на машину — откроется её карточка: статус, заметки, компания, история.</span>
        </div>
      ) : <div className="empty">Машин у вас пока нет. Принятые записи до приезда доступны в разделе «Записи».</div>)}
      {tab === 'ready' && <>
        <div className="scroll-x" role="group" aria-label="Состояние выдачи и расчёта">
          {STO_DELIVERY_STATES.map(state=><button key={state} className="chip" type="button" aria-pressed={delivery===state}
            onClick={()=>setDelivery(state)}>{STO_DELIVERY_LABELS[state]} · {stoDeliveryRows<any>(groups.ready,state).length}</button>)}
        </div>
        <p className="note">{STO_DELIVERY_NEXT[delivery]}</p>
        {deliveryRows.length ? <div className="rows">
          {deliveryRows.map((b: any) => (
            <a key={b.id} href={baseRouteHref(`base/car/${b.id}`)} className="list-item">
              <div className="stack" style={{gap:2}}>
                <b>{carName(b.vehicle)} · {b.vehicle?.plate ?? 'без номера'}</b>
                <span className="note">{b.client?.name} · {b.needName} · {b.statusName}</span>
              </div>
              <span className={'pill '+TONE[b.status]}>{STO_DELIVERY_LABELS[delivery]} ›</span>
            </a>
          ))}
        </div> : <div className="empty">В выбранном состоянии машин пока нет.</div>}
      </>}
      {tab === 'done' && <>
        {missingHistoryEntry&&<p ref={missingNotice} className="note" role="status" tabIndex={-1}>Открытой записи больше нет в недавней истории с этим поиском.</p>}
        {history.controls}
        {history.rows.length ? (
        <div className="rows">
          {history.rows.map((b: any) => (
            <a key={b.id} id={'sto-history-'+b.id} href={baseRouteHref(`base/car/${b.id}`)} className="list-item sto-recent-history-entry"
              onClick={e=>{
                if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
                const marker=++historyVisit;
                recentHistoryReturn={marker,scope,route:location.hash,id:b.id,query:history.query,page:history.current};
                window.history.replaceState({...window.history.state,stoHistoryReturn:marker},'');
              }}>
              <div className="stack" style={{ gap: 2 }}><b>{carName(b.vehicle)} · {b.vehicle?.plate ?? ''}</b><span className="note">{fmtTime(b.createdAt)} · {b.needName}{b.amount ? ` · ${rub(b.amount)}` : ''}</span></div>
              <span className={`pill ${TONE[b.status]}`}>{b.statusName}</span>
            </a>
          ))}
        </div>
      ) : <div className="empty">{history.query?'По этому запросу в недавней истории ничего не найдено.':'За 30 дней закрытых записей нет'}</div>}
      </>}
      {!me?.roles.includes('master') && (
        <a className="btn ghost small" href="#/work/profile">Подключить выездного мастера — отдельный рабочий кабинет</a>
      )}
      {me?.roles.includes('master') && (
        <a className="btn ghost small" href="#/work">Перейти к выездным заявкам</a>
      )}
    </main>
  );
}

type StoHandoff={sourceNumber?:number|string;suggestedBy?:string;summary:string};
function BookingHandoff({handoff,preview=false,customer=false}:{handoff?:StoHandoff|null;preview?:boolean;customer?:boolean}){
  if(typeof handoff?.summary!=='string'||!handoff.summary.trim())return null;
  const showSource=(customer||preview)&&['string','number'].includes(typeof handoff.sourceNumber);
  return <section className="card stack" aria-label="Техническое заключение">
    <b>Техническое заключение предыдущего исполнителя</b>
    {showSource&&<span className="note">Из заявки №{handoff.sourceNumber}{typeof handoff.suggestedBy==='string'&&handoff.suggestedBy?' · '+handoff.suggestedBy:''}</span>}
    <p style={{overflowWrap:'anywhere'}}>{handoff.summary}</p>
    <span className="note">{preview
      ? 'При отправке запроса СТО получит это заключение. Работы и стоимость согласуются отдельно.'
      : 'Это рекомендации для подготовки ремонта, не согласование дополнительных работ и не подтверждение прибытия автомобиля.'}</span>
  </section>;
}

export function RequestCard({ b,onDone,blocked=false,canRespond }: { b:any;onDone:()=>void;blocked?:boolean;canRespond?:()=>boolean }) {
  // A new booking or sign-in must not inherit a previous booking's intent.
  return <RequestCardSession key={JSON.stringify([b.id,getSessionEpoch()])} b={b} onDone={onDone} blocked={blocked} canRespond={canRespond}/>;
}
function RequestCardSession({ b,onDone,blocked,canRespond }: { b:any;onDone:()=>void;blocked:boolean;canRespond?:()=>boolean }) {
  const { busy, run } = useAction();
  const toast=useToast();
  const active=useRef(true);
  const replyEpoch=useRef(getSessionEpoch());
  const replyToken=useRef(getToken());
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const current=()=>active.current&&getSessionEpoch()===replyEpoch.current&&getToken()===replyToken.current;
  const snapshot=(r:any)=>JSON.stringify([r.status,r.clarifyQ??null,r.clientAnswer??null,r.acceptTime??null,r.declineReason??null]);
  const pending=useRef<{before:string;confirmed?:string}|null>(null);
  const [notice,setNotice]=useState('');
  const [checking,setChecking]=useState(false);
  const checkLock=useRef(false);
  const bookingSnapshot=snapshot(b);
  useEffect(()=>{
    if(pending.current?.confirmed===bookingSnapshot){pending.current=null;setNotice('');}
  },[bookingSnapshot,notice]);

  async function checkReply(){
    if(!current()||!pending.current||checkLock.current)return;
    const attempt=pending.current;
    checkLock.current=true;setChecking(true);
    setNotice('Сверяем состояние записи. Повторный ответ не отправляется.');
    try{
      const fresh=await baseGet(`/api/bookings/${encodeURIComponent(String(b.id))}`);
      if(!current()||pending.current!==attempt)return;
      if(!fresh||fresh.id!==b.id||fresh.mine!==true||!Object.prototype.hasOwnProperty.call(TONE,fresh.status)||snapshot(fresh)===attempt.before){
        setNotice('Изменение не подтверждено. Повторная отправка заблокирована; можно перечитать запись.');
        return;
      }
      attempt.confirmed=snapshot(fresh);
      setNotice('Сервер подтвердил новое состояние записи. Это не подтверждение доставки уведомления.');
      toast('Состояние записи сверено. Проверьте текущий этап.');
      setMode('');
      onDone();
    }catch(e){
      if(!current()||pending.current!==attempt)return;
      setNotice('Не удалось сверить запись. Повторная отправка заблокирована; можно перечитать запись.');
      if(e instanceof ApiError&&[401,403,404].includes(e.status))onDone();
    }finally{
      checkLock.current=false;
      if(current())setChecking(false);
    }
  }
  const replyBlocked=blocked||busy||checking||pending.current!==null;
  const [mode, setMode] = useState<'' | 'accept' | 'clarify' | 'decline'>('');
  const [time, setTime] = useState(b.whenTime ?? '');
  const [q, setQ] = useState('');
  const timeInvalid=time.trim()? !validStoClock(time.trim()):Boolean(b.whenTimeInvalid||b.whenTime&&!validStoClock(b.whenTime));
  const responding = useRef(false);
  type ReplyMode = Exclude<typeof mode,''>;
  const replyButtons=useRef<Partial<Record<ReplyMode,HTMLButtonElement|null>>>({});
  const replyHeading=useRef<HTMLElement|null>(null);
  const bookingHeading=useRef<HTMLElement|null>(null);
  const returnReply=useRef<ReplyMode|null>(null);
  const bindReplyHeading=(el:HTMLElement|null)=>{replyHeading.current=el;};
  function cancelReply(){
    if(mode!=='')returnReply.current=mode;
    setMode('');
  }
  useEffect(()=>{
    const from=returnReply.current;
    returnReply.current=null;
    // Closing a form must not take focus from a control chosen meanwhile.
    if(document.activeElement!==document.body)return;
    const trigger=from?replyButtons.current[from]:null;
    const target=mode!==''?replyHeading.current:from?(trigger&&!trigger.disabled?trigger:bookingHeading.current):null;
    target?.focus();
    if(target&&window.CSS?.supports?.('selector(:focus-visible)'))keepQueueControlVisible(target);
  },[mode]);
  const repeatedQuestion=(value:string)=>b.status==='clarify'&&String(b.clarifyQ??'').trim()===value.trim();
  const respond = async (body: any, okText: string) => {
    if (!current()||responding.current||replyBlocked||pending.current||(canRespond&&!canRespond())) return;
    if((body.action==='accept'&&timeInvalid)||(body.action==='clarify'&&!validStoQuestion(body.q)))return;
    responding.current = true;
    setNotice('');
    try {
      await run(async()=>{
        try{
          const result=await basePost(`/api/base/bookings/${encodeURIComponent(String(b.id))}/respond`,body);
          if(!current())return;
          // A successful HTTP response without this booking is inconclusive.
          if(!result||result.id!==b.id||!Object.prototype.hasOwnProperty.call(TONE,result.status))throw Error('Не подтверждена запись');
          toast(okText);setMode('');onDone();
        }catch(e){
          if(!current())return;
          if(e instanceof ApiError&&e.status>=400&&e.status<500&&![409,429].includes(e.status))throw e;
          pending.current={before:bookingSnapshot};
          await checkReply();
        }
      },null);
    } finally { responding.current = false; }
  };
  return (
    <div className="card hi">
      <div className="between"><b tabIndex={-1} ref={bookingHeading}>{b.status==='clarify'&&!b.clientAnswer?'Ждём ответ клиента':b.status==='clarify'?'Ответ клиента получен':'Новый запрос'}{b.number!=null?` · №${b.number}`:''} · поступил {fmtTime(b.createdAt)}</b><span className={`pill ${TONE[b.status]}`}>{b.status==='clarify'&&!b.clientAnswer?'Ожидание':b.statusName}</span></div>
      <dl className="kv">
        {b.trailer&&<><dt>Прицеп</dt><dd>{carName(b.trailer)} · {b.trailer.plate||'без номера'}</dd></>}
        <dt>Машина</dt><dd>{carName(b.vehicle)}{b.vehicle?.plate ? ` · ${b.vehicle.plate}` : ''}{b.vehicle?.trailerPlate ? ` · прицеп ${b.vehicle.trailerPlate}` : ''}</dd>
        <dt>Нужно</dt><dd>{b.needName}</dd>
        <dt>Когда</dt><dd>{fmtDay(b.whenDay)}{stoBookingClock(b.whenTime,b.whenTimeInvalid)}</dd>
        <dt>Как приедет</dt><dd>{b.arrival === 'tow' ? 'На эвакуаторе' : 'Своим ходом'}</dd>
        <dt>Клиент</dt><dd>{b.client?.name}{b.client?.rating ? ` · ★ ${b.client.rating.toFixed(1)}` : ''}</dd>
        {b.fromOrder && <><dt>Откуда</dt><dd>По совету мастера TrakSOS</dd></>}
      </dl>
      {b.comment && <span className="note">«{b.comment}»</span>}
      <BookingHandoff handoff={b.handoff}/>
      {b.status === 'clarify' && <span className="note">Вы спросили: «{b.clarifyQ}» — ждём ответа клиента</span>}
      {b.clientAnswer && <span className="note" style={{ color: 'var(--fg)' }}>Клиент ответил: «{b.clientAnswer}»</span>}
      {blocked&&<p className="note">Ответы временно недоступны: нужно обновить очередь СТО.</p>}
      {notice&&<p role="status">{notice}</p>}
      {pending.current&&<button type="button" className="btn ghost small" disabled={busy||checking} onClick={()=>void checkReply()}>Сверить состояние записи</button>}
      {mode === '' && (
        <div className="grid3">
          <button type="button" className="btn" disabled={replyBlocked} ref={el=>{replyButtons.current.accept=el;}} onClick={() => setMode('accept')}>Готовы принять</button>
          <button type="button" className="btn ghost" disabled={replyBlocked} ref={el=>{replyButtons.current.clarify=el;}} onClick={() => setMode('clarify')}>Уточнить</button>
          <button type="button" className="btn ghost" disabled={replyBlocked} ref={el=>{replyButtons.current.decline=el;}} onClick={() => setMode('decline')}>Не можем</button>
        </div>
      )}
      {mode === 'accept' && (
        <div className="stack" role="group" aria-label="Подтвердить запись" tabIndex={-1} ref={bindReplyHeading}>
          <Field label="Во сколько ждёте" hint="ЧЧ:ММ, 00:00–23:59. Клиенту придут адрес и маршрут."><input className="field" inputMode="text" placeholder="например, 15:00" value={time} aria-invalid={timeInvalid} onChange={(e) => setTime(e.target.value)} /></Field>
          {timeInvalid&&<p className="err" role="alert">Укажите действительное время в формате ЧЧ:ММ.</p>}
          <div className="grid2">
            <button className="btn" disabled={replyBlocked||timeInvalid} onClick={() => respond({ action: 'accept', time: time.trim() || undefined }, 'Машина добавлена в «Ожидаем»')}>Отправить клиенту</button>
            <button type="button" className="btn ghost" onClick={cancelReply}>Назад</button>
          </div>
        </div>
      )}
      {mode === 'clarify' && (
        <div className="stack">
          <span className="label" ref={bindReplyHeading} tabIndex={-1}>Что уточнить у клиента?</span>
          {CLARIFY.map((x) => <button key={x} className="opt" disabled={replyBlocked||repeatedQuestion(x)} onClick={() => respond({ action: 'clarify', q: x }, `Клиенту отправлено: «${x}»`)}>{x}{repeatedQuestion(x)?' — уже задан':''}</button>)}
          <input className="field" placeholder="Свой вопрос" aria-label="Свой вопрос (до 300 символов)"
            aria-invalid={q.length>STO_QUESTION_LIMIT} value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="note">{q.length}/{STO_QUESTION_LIMIT} символов</span>
          {q.length>STO_QUESTION_LIMIT&&<p className="err" role="alert">Сократите вопрос до 300 символов.</p>}
          <div className="grid2">
            <button className="btn" disabled={replyBlocked||!validStoQuestion(q)||repeatedQuestion(q)} onClick={() => respond({ action: 'clarify', q }, `Клиенту отправлено: «${q}»`)}>Спросить</button>
            <button type="button" className="btn ghost" onClick={cancelReply}>Назад</button>
          </div>
        </div>
      )}
      {mode === 'decline' && (
        <div className="stack">
          <span className="label" tabIndex={-1} ref={bindReplyHeading}>Причина — клиенту предложим другие сервисы рядом</span>
          {DECLINE.map((x) => <button key={x} className="opt" disabled={replyBlocked} onClick={() => respond({ action: 'decline', reason: x }, 'Клиенту: предложим другие сервисы')}>{x}</button>)}
          <button type="button" className="btn ghost" onClick={cancelReply}>Назад</button>
        </div>
      )}
    </div>
  );
}

/** Карточка машины в сервисе: статус (клиент видит сразу), заметки, компания, история, «Машина готова → счёт» */
export function BaseCar({ id }: { id: string }) {
  const { me } = useMe();
  return <BaseCarPanel key={(me?.id ?? 'guest') + ':' + id} id={id} />;
}
function BaseCarPanel({ id }: { id: string }) {
  // The full repair card is not a station-wide queue. Unrelated notices
  // must not remount its fields; after reconnect its own stage needs readback.
  const b = useBaseLoad(() => baseGet(`/api/bookings/${id}`), [id],
    event=>event.type==='connection_restored'||isBookingEvent(event)&&
      (!event.bookingId||String(event.bookingId)===id));
  const { busy, run } = useAction();
  const [note, setNote] = useState('');
  const [works, setWorks] = useState<string[] | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [partsAmount, setPartsAmount] = useState<number | null>(null);
  const [invPts, setInvPts] = useState<number | null>(null);
  const [company, setCompany] = useState<any>(null);
  const acting = useRef(false);
  const d = b.data;
  const back=query().get('returnExpected')==='1'?<div className="row"><a href={baseRouteHref('base/inbox?tab=expected&returnId='+encodeURIComponent(id))}>← Записи</a><a href={baseRouteHref('base')}>Рембаза</a></div>:<Back to={baseRoutePath('base')} label="Рембаза" />;
  if (!d) return <main>{back}<StationLoading error={b.error} reload={b.reload} /></main>;
  const act = async (path: string, body: any, okText: string) => {
    if (acting.current) return undefined;
    acting.current = true;
    try {
      const result = await run(() => basePost(`/api/base/bookings/${id}/${path}`, body), okText);
      if (result) b.setData(result);
      return result;
    } finally { acting.current = false; }
  };
  const inRepair = REPAIR.some(([s]) => s === d.status);
  const deliveryState=stoDeliveryState(d.status);
  return (
    <main>
      {back}
      <div>
        <h1>{d.trailer?'Прицеп · '+carName(d.trailer):carName(d.vehicle)}</h1>
        {d.trailer&&<p className="note">Прицеп: {d.trailer.plate||'без номера'} · Тягач: {carName(d.vehicle)}</p>}
        <div className="sub">Госномер {d.vehicle?.plate ?? '—'}{d.vehicle?.trailerPlate ? ` · прицеп ${d.vehicle.trailerPlate}` : ''} · чтобы узнать машину на въезде</div>
      </div>
      <div className="card">
        <dl className="kv">
          <dt>Что нужно сделать</dt><dd>{d.needName}{d.comment ? ` — «${d.comment}»` : ''}</dd>
          <dt>Как</dt><dd>{d.arrival === 'tow' ? 'На эвакуаторе' : 'Своим ходом'}</dd>
          <dt>{d.status === 'expected' ? 'Ожидаем' : 'Записан'}</dt><dd>{fmtDay(d.whenDay)}{stoReplyClock(d,d.status==='expected')}</dd>
          {d.arrivedAt && <><dt>В ремонте с</dt><dd>{fmtTime(d.arrivedAt)} · {d.daysInRepair} дн.</dd></>}
          <dt>Клиент</dt><dd>{d.client?.name}</dd>
        </dl>
        <button className="btn ghost small" disabled={busy} onClick={async () => setCompany(company ? null : await run(() => baseGet(`/api/base/bookings/${id}/company`), null))}>{company ? 'Скрыть карточку компании' : 'Карточка компании'}</button>
        {company && (
          <div className="stack" style={{ gap: 6 }}>
            <dl className="kv">
              {company.inn && <><dt>ИНН</dt><dd>{company.inn}</dd></>}
              <dt>Рейтинг</dt><dd>{company.rating ? `★ ${company.rating.toFixed(1)} · ${company.ratingCount} оценок` : 'пока без оценок'}</dd>
              <dt>На площадке</dt><dd>с {fmtTime(company.since)}</dd>
              <dt>Парк</dt><dd>{company.park} маш.</dd>
              <dt>Ремонтов в сервисах</dt><dd>{company.closedRepairs}{company.disputes ? ` · споров: ${company.disputes}` : ''}</dd>
            </dl>
            {company.cars.length > 1 && <><span className="label">Машины компании у вас</span>{company.cars.map((c: any) => <a key={c.id} href={baseRouteHref(`base/car/${c.id}`)} className="note">{carName(c.vehicle)} · {c.vehicle?.plate ?? ''} · {c.statusName}</a>)}</>}
            <span className="note">Суммы и расходы компании не видны — только то, что нужно для работы.</span>
          </div>
        )}
      </div>

      {deliveryState&&<section className={'banner col '+(deliveryState==='disputed'?'warn':'')} aria-label="Состояние выдачи и расчёта">
        <b>{STO_DELIVERY_LABELS[deliveryState]}</b><span className="note">{STO_DELIVERY_NEXT[deliveryState]}</span>
        {deliveryState==='disputed'&&<a className="btn ghost small" href="#/support">Открыть поддержку</a>}
      </section>}

      {['expected', 'arrived', 'diagnostics', 'in_work', 'waiting_part', 'agreeing', 'ready'].includes(d.status) && (
        <div className="card col" aria-label="Подбор запчастей для ремонта">
          <b>Запчасти для этого ремонта</b>
          <span className="note">Откроем подбор с данными этой машины. Совместимость проверяется отдельно; магазин пока закрыт для заказов.</span>
          <a className="btn ghost small" href={'#/shop?bookingId=' + encodeURIComponent(id)}>Подобрать запчасти ›</a>
        </div>
      )}
      {d.stoNightAgreementEnabled===true&&<StoNightAgreementPanel bookingId={id} party="station" status={d.status}/>}
      <BookingHandoff handoff={d.handoff}/>
      {d.arrival==='tow' && d.transport && !d.arrivedAt && <div className="banner col">
        <b>Связанная эвакуация №{d.transport.orderNumber}</b>
        <span className="note">{d.transport.deliveryReported
          ? 'Эвакуатор сообщил о доставке. Отметьте приезд только после фактического приёма грузовика.'
          : 'Доставка эвакуатором пока не подтверждена. Запись есть, но машину нельзя отмечать прибывшей.'}</span>
      </div>}
      {d.status === 'expected' && (
        <div className="grid2">
          <button className="btn" disabled={busy || (d.transport && !d.transport.deliveryReported)}
            onClick={() => act('status', { status: 'arrived' }, 'Клиент видит: машина приехала')}>Машина приехала</button>
          <button className="btn ghost" disabled={busy} onClick={async () => { if (await act('respond', { action: 'undo' }, 'Ответ отменён')) go(baseRoutePath('base')); }}>Отменить ответ</button>
        </div>
      )}
      {inRepair && (
        <div className="card">
          <span className="label">Статус ремонта — клиент видит сразу</span>
          <div className="scroll-x">
            {REPAIR.map(([s, n]) => <button key={s} className="chip" aria-pressed={d.status === s} disabled={busy} onClick={() => d.status !== s && act('status', { status: s }, `Статус: ${n}`)}>{n}</button>)}
          </div>
          {d.fromOrder && (d.stillHereDue
            ? <div className="banner warn col"><b>По совету мастера · в ремонте {d.daysInRepair} дн.</b><span className="note">Раз в неделю отметьте: машина ещё у вас?</span><button className="btn small" disabled={busy} onClick={() => act('still-here', {}, 'Отмечено: ещё в ремонте, продлено на 7 дней')}>Да, ещё у нас</button></div>
            : <span className="note">Клиент пришёл по совету мастера — скидка клиенту и бонус мастеру из комиссии TrakSOS, ваша выручка не меняется.</span>)}
        </div>
      )}

      {(inRepair || d.status === 'expected' || d.notes.length > 0) && (
        <div className="card">
          <span className="label">Заметки по машине</span>
          {d.notes.length ? d.notes.map((n: any, i: number) => <div key={i} className="note" style={{ color: 'var(--fg)' }}>{fmtTime(n.at)} · {n.text}</div>)
            : <span className="note">Пока пусто. Например: «заказали синхронизатор, будет в четверг».</span>}
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="field" placeholder="Дописать…" aria-label="Заметка по машине" value={note} maxLength={500} disabled={busy} onChange={(e) => setNote(e.target.value)} />
            <button className="btn small" disabled={busy || !note.trim() || note.length>500} onClick={async () => { if (await act('note', { text: note.trim() }, 'Заметка добавлена')) setNote(''); }}>Добавить</button>
          </div>
          <span className="note">Заметка: {note.length}/500 символов.</span>
          <label className="agree"><input type="checkbox" disabled={busy} checked={d.notesPublic} onChange={(e) => act('note', { notesPublic: e.target.checked }, e.target.checked ? 'Клиент видит заметки' : 'Заметки скрыты от клиента')} /><span>Показывать заметки клиенту</span></label>
        </div>
      )}

      {inRepair && works === null && <button className="btn" disabled={busy} onClick={() => setWorks(d.works?.length ? d.works : [])}>Машина готова — оформить работы</button>}
      {inRepair && works !== null && (
        <div className="card">
          <b>Что делали — коротко</b>
          <div className="row">{WORKS.map((w) => <button key={w} type="button" className="chip" aria-pressed={works.includes(w)} disabled={busy} onClick={() => setWorks(toggle(works, w))}>{w}</button>)}</div>
          <span className="note">Галочки вместо описаний. Подробности — в заметках, по желанию. Клиент сверит перечень.</span>
          <div className="grid2">
            <button className="btn" disabled={busy || !works.length} onClick={async () => { if (await act('ready', { works }, 'Готово — клиент сверит работы')) setWorks(null); }}>Машина готова</button>
            <button className="btn ghost" disabled={busy} onClick={() => setWorks(null)}>Назад</button>
          </div>
        </div>
      )}
      {d.status === 'ready' && (
        <div className="card">
          <b>Выставить счёт</b>
          <span className="note">Работы: {d.works.join(', ')}</span>
          <Field label="Общая сумма работ и материалов" hint="От 1 до 1 000 000 ₽."><RubInput disabled={busy} value={amount} onChange={v => {setAmount(v);setInvPts(null);}} placeholder="например, 12 000 ₽" /></Field>
          <Field label="Из неё запчасти и материалы (в рублях, если есть)">
            <RubInput disabled={busy} value={partsAmount} onChange={v => {setPartsAmount(v);setInvPts(null);}} placeholder="например, 3 000 ₽" />
          </Field>
          {amount!=null && <span className="note">База для комиссии — только работы: {rub(Math.max(0,amount-(partsAmount??0)))}. Запчасти в этот расчёт 5% не включаются. Клиент получит отдельную разбивку своего сбора.</span>}
          {amount!=null && (partsAmount??0)>amount && <span className="err">Стоимость запчастей не может превышать общий счёт.</span>}
          <span className="note">Счёт и акт с юридически корректными реквизитами требуют отдельного подключения платёжных и документооборотных сервисов. До этого админ сверяет платёж вручную.</span>
          {amount!==null&&(!Number.isSafeInteger(amount)||amount<100||amount>100_000_000)&&<span className="err" role="status">Введите общую сумму от 1 до 1 000 000 ₽.</span>}
          <InvoicePoints disabled={busy} amount={amount!==null&&Number.isSafeInteger(amount)&&amount>=100&&amount<=100_000_000&&(partsAmount??0)<=amount?Math.max(0,amount-(partsAmount??0)):null} value={invPts} onChange={setInvPts} />
          <button className="btn" disabled={busy || !amount || !Number.isSafeInteger(amount) || amount<100 || amount>100_000_000 || (partsAmount??0)>amount || (invPts != null && (amount-(partsAmount??0)) <= 0)} onClick={() => act('invoice',
            { amount, partsAmount:partsAmount??0, points: invPts ?? 0 }, 'Счёт выставлен — клиенту отправлен итог')}>Выставить счёт</button>
        </div>
      )}
      {['invoiced', 'closed', 'disputed'].includes(d.status) && d.amount != null && (
        <div className="card">
          <b>{d.status === 'closed' ? 'Клиент подтвердил работы' : d.status === 'disputed' ? 'Клиент не согласен — модератор свяжется с обеими сторонами' : 'Агентский счёт сформирован · ждём сверки клиента'}</b>
          <dl className="kv">
            <dt>Работы</dt><dd>{d.works.length} поз. · {rub(d.feeBaseAmount??d.amount)}</dd>
            {!!d.partsAmount && <><dt>Материалы и запчасти</dt><dd>{rub(d.partsAmount)}</dd></>}
            <dt>Комиссия TrakSOS</dt><dd>− {rub(d.commission)}</dd>
            {d.discount > 0 && <><dt>Скидка клиенту</dt><dd>{rub(d.discount)} — из комиссии TrakSOS</dd></>}
            <dt>Вам к выплате</dt><dd><b>{rub(d.payout)}</b></dd>
          </dl>
          <span className="note">{FEE_PURPOSE}</span>
          {d.reviewStars && <span className="note">Отзыв: {'★'.repeat(d.reviewStars)}{d.reviewText ? ` — «${d.reviewText}»` : ''}</span>}
        </div>
      )}

      {d.history.length > 0 && (
        <div className="card">
          <span className="label">История машины на TrakSOS — ваши работы и чужие, без сумм</span>
          <ol className="tl">{d.history.map((h: any, i: number) => <li key={i}><i className="ok" /><b>{h.what}</b><small>{fmtTime(h.at)} · {h.who}</small></li>)}</ol>
        </div>
      )}
    </main>
  );
}

/** Карточка сервиса: один раз — что принимаете, кто есть, условия, дни без работы */
export function BaseSetup() {
  const { me } = useMe();
  return <BaseSetupPanel key={me?.id ?? 'guest'} />;
}
function BaseSetupPanel() {
  const { reload } = useMe();
  const cab = useBaseLoad(() => baseGet('/api/base'), []);
  const { busy, run } = useAction();
  const [f, setF] = useState<any>(null);
  const [baseline,setBaseline]=useState<any>(null);
  const [saving,setSaving]=useState(false);
  const [pending,setPending]=useState<Record<string,any>|null>(null);
  const [saveNotice,setSaveNotice]=useState('');
  const snapshot=(c:any)=>c?{name:c.name,address:c.address,hours:c.hours,inn:c.inn??'',lat:c.lat,lng:c.lng,brands:c.brands,staff:c.staff,conditions:c.conditions,accepts:c.accepts,closedDays:(c.closed_days??[]).map((x:string)=>x.slice(0,10)).filter((x:string)=>x>=mskDay()),paused:c.paused}:{name:'',address:'',hours:'08:00–20:00',inn:'',lat:null,lng:null,brands:[],staff:{electric:'own'},conditions:['parking'],accepts:['quick','day'],closedDays:[],paused:false};
  const same=(x:any,y:any)=>JSON.stringify(x!==null&&typeof x==='object'&&!Array.isArray(x)?Object.entries(x).sort(([a],[b])=>a.localeCompare(b)):Array.isArray(x)?[...x].sort():x)===JSON.stringify(y!==null&&typeof y==='object'&&!Array.isArray(y)?Object.entries(y).sort(([a],[b])=>a.localeCompare(b)):Array.isArray(y)?[...y].sort():y);
  const [day, setDay] = useState('');
  const [gpsStatus, setGpsStatus] = useState<'idle'|'loading'|'ok'|'error'>('idle');
  const [gpsError, setGpsError] = useState('');
  useEffect(() => {
    if (!cab.data || f) return;
    const c = cab.data.center;
    const initial=snapshot(c);setF(initial);setBaseline(initial);
  }, [cab.data]); // eslint-disable-line
  useEffect(()=>{
    if(!pending||!cab.data||cab.loading||cab.error)return;
    const fresh=snapshot(cab.data.center);
    const remaining=Object.fromEntries(Object.entries(pending).filter(([k,v])=>!same(v,fresh[k])));
    setBaseline(fresh);setF({...fresh,...remaining});setPending(null);
    setSaveNotice(Object.keys(remaining).length?'Карточка сверена. Некоторые отправленные поля отличаются от сохранённых. Проверьте оставшийся черновик перед повтором.':'Карточка сверена: отправленные изменения сохранены.');
  },[cab.data,cab.loading,cab.error,pending]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f||!baseline) return <main><StationLoading error={cab.error} reload={cab.reload} /></main>;
  // A missing snapshot during a retry is not proof that the station is new.
  const confirmed=!!cab.data&&!cab.loading&&!cab.error;
  const first = confirmed&&cab.data.center===null;
  const verification=confirmed?cab.data.center?.verification:null;
  const locked=busy||saving||!!pending||!confirmed;
  const set = (k: string, v: any) => {if(!locked)setF((old:any)=>({...old,[k]:v}));};
  const invalidInn=!!f.inn&&!/^(?:\d{10}|\d{12})$/.test(f.inn);
  const cannotClearInn=!!baseline.inn&&!f.inn;
  const mapDirty=!!cab.data?.center&&['name','address','lat','lng'].some(k=>!same(f[k],cab.data.center[k]));
  async function save() {
    if(locked||invalidInn||cannotClearInn||gpsStatus==='loading'||cab.loading||cab.error)return;
    const desired={...f,closedDays:f.closedDays.filter((d:string)=>d>=mskDay())};
    const changed=Object.fromEntries(Object.entries(desired).filter(([k,v])=>first||!same(v,baseline[k])));
    if(!Object.keys(changed).length){setSaveNotice('Изменений нет.');return;}
    const body={...changed,...(changed.inn===''?{inn:null}:{})};
    setSaving(true);setSaveNotice('');
    try{
      if(await run(()=>basePut('/api/base',body),first?'Карточка сохранена — осталось пройти проверку':'Карточка сервиса сохранена')){await reload();go(baseRoutePath('base'));}
      else{setPending(changed);await cab.reload();}
    }finally{setSaving(false);}
  }
  function locate() {
    if(!navigator.geolocation){
      setGpsError('Геолокация недоступна в этом браузере. Проверьте разрешения или откройте сайт по HTTPS.');
      setGpsStatus('error');return;
    }
    setGpsError('');setGpsStatus('loading');
    navigator.geolocation.getCurrentPosition(
      p=>{
        setF((x:any)=>({...x,lat:p.coords.latitude,lng:p.coords.longitude}));
        setGpsStatus('ok');
      },
      error=>{
        setGpsStatus('error');
        setGpsError(error.code===1?'Доступ к геолокации запрещён. Разрешите определение местоположения для TrakSOS.':
          error.code===3?'Не удалось определить точку вовремя. Попробуйте снова рядом с въездом.':
          'Не удалось получить GPS. Проверьте соединение и разрешения устройства.');
      },
      {enableHighAccuracy:true,timeout:12000,maximumAge:0}
    );
  }
  return (
    <main>
      {!first && <Back to={baseRoutePath('base')} label="Рембаза" />}
      <div className="base-setup-intro">
        <h1>Карточка сервиса</h1>
        <div className="sub">Один раз отметьте, что принимаете, кто у вас есть и условия. Цены не нужны: итог зависит от осмотра.</div>
      </div>
      <section className="card stack" aria-label="Статус проверки СТО">
        <b>Проверка СТО</b>
        <span role="status" className={'pill '+(verification==='approved'?'good':verification==='rejected'?'bad':'warn')}>
          {cab.loading?'Проверяем актуальный статус…':cab.error?'Не удалось подтвердить актуальный статус проверки':first?'СТО ещё не зарегистрирована':
            verification==='approved'?'СТО проверена':verification==='rejected'?'Проверка СТО не пройдена':
            verification==='pending'?'СТО ожидает проверки':'Статус проверки уточняется'}
        </span>
        <small className="note">Проверка СТО для работы не заменяет проверку адреса и согласие на публикацию точки на карте.</small>
        <button type="button" className="btn ghost small" disabled={cab.loading||busy||saving||!!pending}
          onClick={()=>void cab.reload()}>Обновить статус проверки</button>
      </section>
      {saveNotice&&<div role="status" className="note">{saveNotice}</div>}
      {pending&&<div className="card stack" role="status">Проверяем результат сохранения. {cab.error&&<><span>{cab.error}</span><button type="button" className="btn ghost small" onClick={()=>void cab.reload()}>Сверить карточку</button></>}</div>}
      <fieldset disabled={locked} style={{display:'contents',border:0,padding:0,margin:0,minWidth:0}}>
      <div className="card">
        <Field label="Название"><input className="field" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Например, Шушары-Трак" /></Field>
        <Field label="Фактический адрес въезда на СТО"><input className="field" value={f.address} onChange={(e) => set('address', e.target.value)} placeholder="Шушары, Московское ш., 50" /></Field>
        <span className="note">Укажите место, куда водитель действительно привезёт грузовик, а не юридический адрес компании.</span>
        <button type="button" className="btn ghost small" onClick={locate} disabled={gpsStatus==='loading'}>
          {gpsStatus==='loading'?'Определяем координаты…':
           Number.isFinite(f.lat)&&Number.isFinite(f.lng)?`GPS: ${f.lat.toFixed(4)}, ${f.lng.toFixed(4)} · Обновить`:
           'Я нахожусь на базе — отметить точку по GPS'}
        </button>
        {!first && (Number.isFinite(f.lat) || Number.isFinite(f.lng)) &&
          <button type="button" className="btn ghost small" disabled={busy}
            onClick={async()=>{
              if(!window.confirm('Удалить координаты и скрыть СТО с публичной карты? Для повторной публикации потребуется новая проверка.'))return;
              // This is an immediate protected API update, not a cosmetic
              // local clear: it atomically revokes public opt-in and geo proof.
              if(await run(()=>basePut('/api/base',{lat:null,lng:null}),
                'Координаты удалены. Публичная точка скрыта; для повторной публикации потребуется новая проверка.')){
                setF((old:any)=>({...old,lat:null,lng:null}));
                setBaseline((old:any)=>({...old,lat:null,lng:null}));
                setGpsStatus('idle');
                setGpsError('');
                cab.reload();
              }
            }}>Удалить GPS-координаты и скрыть точку</button>}
        {gpsStatus==='error'&&<span className="err" role="alert">{gpsError}</span>}
        {gpsStatus==='ok'&&<span className="note" role="status">Точка получена. Проверьте, что отметка стоит у въезда на территорию СТО.</span>}
        <RoadsideMap kind="service"
          point={Number.isFinite(f.lat)&&Number.isFinite(f.lng)?{lat:f.lat,lng:f.lng}:null}
          address={f.address} synthetic={false}/>
        <div className="grid2">
          <Field label="Часы работы"><input className="field" value={f.hours} onChange={(e) => set('hours', e.target.value)} /></Field>
          <Field label="ИНН компании" hint="10 цифр для организации или 12 для ИП."><input className="field" inputMode="numeric" value={f.inn} aria-invalid={invalidInn||cannotClearInn||undefined} onChange={(e) => set('inn', e.target.value.replace(/\D/g, '').slice(0, 12))} />{invalidInn&&<span className="note" role="alert">Введите 10 или 12 цифр.</span>}{cannotClearInn&&<span className="note" role="alert">Удаление сохранённого ИНН недоступно в этой карточке. Восстановите номер или обратитесь в поддержку.</span>}</Field>
        </div>
      </div>
      <div className="card">
        <b>Что принимаем</b>
        {Object.entries(ACCEPTS).map(([k, [n, h]]) => (
          <label key={k} className="agree"><input type="checkbox" checked={f.accepts.includes(k)} onChange={() => set('accepts', toggle(f.accepts, k))} /><span><b>{n}</b> — {h}</span></label>
        ))}
        <label className="agree"><input type="checkbox" checked={f.paused} onChange={(e) => set('paused', e.target.checked)} /><span><b>Приём временно закрыт</b> — клиенты видят, на карте вы серые</span></label>
      </div>
      <div className="card">
        <b>Кто у вас есть</b>
        {Object.entries(NEEDS).filter(([k]) => k !== 'other').map(([k, n]) => (
          <div key={k} className="stack" style={{ gap: 4 }}>
            <span>{n}</span>
            <div className="row" style={{ gap: 4 }}>
              {Object.entries(STAFF).map(([lv, ln]) => <button key={lv} type="button" className="chip" aria-pressed={(f.staff[k] ?? 'none') === lv} onClick={() => set('staff', { ...f.staff, [k]: lv })}>{ln}</button>)}
            </div>
          </div>
        ))}
        <span className="note">«Приглашаем» — специалист приезжает к вам по вызову. «Нет» — такие запросы к вам не придут.</span>
      </div>
      <div className="card">
        <b>Условия</b>
        <div className="row">{Object.entries(CONDITIONS).map(([k, n]) => <button key={k} type="button" className="chip" aria-pressed={f.conditions.includes(k)} onClick={() => set('conditions', toggle(f.conditions, k))}>{n}</button>)}</div>
        <details className="profile-accordion">
          <summary>Марки транспорта, которые принимаем · выбрано: {f.brands.length} <span aria-hidden="true">⌄</span></summary>
          <div className="profile-accordion-options">
            {BRANDS.filter(m => m !== 'Прочие').map(m => <label key={m} className="profile-brand-check">
              <input type="checkbox" checked={f.brands.includes(m)}
                onChange={() => set('brands', toggle(f.brands,m))} />
              <span>{m}</span>
            </label>)}
          </div>
        </details>
        <div className="profile-selected-tags">
          {f.brands.map((m:string) => <span key={m} className="profile-selected-tag">{m}</span>)}
        </div>
        <span className="note">Отметьте марки, с которыми работает ваша СТО. Изменения сохраняются в существующей карточке сервиса.</span>
      </div>
      <div className="card">
        <b>Не работаем в эти дни</b>
        {f.closedDays.length ? <div className="row">{f.closedDays.map((d: string) => <button key={d} type="button" className="chip" aria-pressed onClick={() => set('closedDays', f.closedDays.filter((x: string) => x !== d))}>{fmtDay(d)} ✕</button>)}</div> : <span className="note">Пока нет — работаете по графику.</span>}
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="field" type="date" min={mskDay()} value={day} onChange={(e) => setDay(e.target.value)} />
          <button type="button" className="btn ghost small" disabled={!day || day<mskDay() || f.closedDays.includes(day)} onClick={() => { set('closedDays', [...f.closedDays, day].sort()); setDay(''); }}>Добавить</button>
        </div>
        {day&&day<mskDay()&&<span className="note" role="alert">Нельзя добавить прошедшую дату (московское время).</span>}
        <span className="note">Стоит, пока сами не поменяете. В эти дни записаться к вам нельзя.</span>
      </div>
      {!first && cab.data?.center && <section className="card stack" aria-label="Публикация СТО на карте партнёров">
        <b>Показывать нашу СТО на карте TrakSOS</b>
        <span className="note">Это отдельное добровольное разрешение на показ публичного
          названия и проверенных координат именно СТАЦИОНАРНОЙ мастерской на карте покрытия.
          Текущий GPS мобильных мастеров, личные телефоны и история маршрутов не публикуются.
          Согласие можно отозвать в любой момент. После смены адреса требуется новая проверка модератора.</span>
        <span className="pill">{cab.data.center.public_map_opt_in
          ? 'Публикация разрешена · точка показывается при действующей проверке'
          : 'Точка скрыта от публичной карты'}</span>
        {!cab.data.center.public_map_location_verified_at &&
          <span className="note">Для публикации координаты и адрес въезда должен подтвердить модератор.</span>}
        {cab.data.center.confirmDue && <div className="stack">
          <span className="note">Прошло больше семи дней с подтверждения услуг.
            {cab.data.center.public_map_opt_in
              ? ' Согласие сохранено, но точка не показывается до подтверждения актуальности.'
              : ' Чтобы включить публичную точку, сначала подтвердите актуальность услуг.'}
          </span>
          <button type="button" className="btn ghost" disabled={busy} onClick={async()=>{
            if(await run(()=>basePost('/api/base/confirm-accepts',{}),
              'Услуги подтверждены, публикация снова доступна'))cab.reload();
          }}>Подтвердить актуальность услуг</button>
        </div>}
        {mapDirty&&<span className="note">Изменены название, адрес или координаты. Сначала сохраните и дождитесь проверки новой точки. Сейчас разрешение относится к сохранённому адресу: {cab.data.center.address}.</span>}
        <button type="button" className={'btn'+(cab.data.center.public_map_opt_in?' ghost':'')}
          disabled={busy || (!cab.data.center.public_map_opt_in &&
            (mapDirty||cab.data.center.verification!=='approved' ||
              cab.data.center.paused || cab.data.center.confirmDue ||
              !cab.data.center.public_map_location_verified_at))}
          onClick={async()=>{
            const enabled=!cab.data.center.public_map_opt_in;
            if(await run(()=>basePut('/api/service/public-map',{enabled}),
              enabled?'Вы разрешили показывать стационарную СТО на карте':
                      'СТО скрыта с публичной карты'))cab.reload();
          }}>{cab.data.center.public_map_opt_in
            ? 'Отозвать разрешение и скрыть точку'
            : 'Разрешить показать нашу СТО на карте'}</button>
      </section>}
      <button className="btn" disabled={locked||cab.loading||!!cab.error||gpsStatus==='loading'||invalidInn||cannotClearInn || f.name.trim().length < 2 || f.address.trim().length < 3} onClick={save}>{first ? 'Сохранить и пройти проверку' : 'Сохранить'}</button>
      </fieldset>
    </main>
  );
}

// ═══════════════════════ Клиент: сервисы-партнёры ═══════════════════════

function useGps(enabled: boolean) {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [failed,setFailed]=useState(false);
  // No phone-location prompt when the user is browsing an incident somewhere
  // else. Ask the browser only after the user selects "By GPS".
  useEffect(() => {
    setPos(null);setFailed(false);
    if(!enabled)return;
    let live=true;
    if(!navigator.geolocation){setFailed(true);return;}
    navigator.geolocation.getCurrentPosition(
      p=>{if(live)setPos({lat:p.coords.latitude,lng:p.coords.longitude});},
      ()=>{if(live)setFailed(true);}, {timeout:6000,maximumAge:300_000});
    return ()=>{live=false;};
  },[enabled]);
  return {pos,failed};
}

type Search = { place: string; need: string; sort: 'near' | 'rating' | 'free'; radius: number; open: boolean; cond: string[]; accepts: string[]; myBrand: boolean };
const SEARCH0: Search = { place: 'gps', need: '', sort: 'near', radius: 50, open: false, cond: [], accepts: [], myBrand: false };
const RADII = [15, 30, 50, 100, 0];
// Filter preferences are per-account; the old global key has no trustworthy
// owner and must not be inherited by another fleet user on a shared device.
const searchKey = (userId: string) => 'traksos.svcsearch.v2:'+userId;
const normalizeSearch = (raw: unknown): Search => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...SEARCH0 };
  const v = raw as Record<string, unknown>;
  const allowedPlace = v.place === 'gps' || PLACES.some(p => p.id === v.place);
  const known = (xs: unknown, values: Record<string, unknown>) =>
    Array.isArray(xs) ? xs.filter((x): x is string => typeof x === 'string' &&
      Object.hasOwn(values, x)).slice(0, Object.keys(values).length) : [];
  return {
    place: allowedPlace ? v.place as string : SEARCH0.place,
    need: typeof v.need === 'string' && Object.hasOwn(NEEDS, v.need) ? v.need : '',
    sort: v.sort === 'rating' || v.sort === 'free' ? v.sort : 'near',
    radius: typeof v.radius === 'number' && RADII.includes(v.radius) ? v.radius : SEARCH0.radius,
    open: v.open === true,
    cond: known(v.cond, CONDITIONS),
    accepts: known(v.accepts, ACCEPTS),
    myBrand: v.myBrand === true,
  };
};
const loadSearch = (userId: string | null): Search => {
  if (!userId) return { ...SEARCH0 };
  try { return normalizeSearch(JSON.parse(localStorage.getItem(searchKey(userId)) ?? 'null')); }
  catch { return { ...SEARCH0 }; }
};

// Keep only the selected service category across a same-document card return.
let directoryNeedVisit=0;
type DirectoryNeedReturn={marker:number;epoch:number;need:string};
let directoryNeedReturn:DirectoryNeedReturn|null=null;
function restoredDirectoryNeed(saved:DirectoryNeedReturn|null,marker:unknown,epoch:number):string|undefined{
  return saved&&saved.marker===marker&&saved.epoch===epoch&&(saved.need===''||Object.hasOwn(NEEDS,saved.need))?saved.need:undefined;
}
/** Поиск рембазы: откуда искать и что нужно — сверху, сортировка и радиус — одной строкой, остальное — в «Фильтрах».
 *  В списке — только главное, подробности — в карточке сервиса. */
export function ServicesList() {
  const { me } = useMe();
  return <ServicesListPanel key={(me?.id ?? 'guest')+':'+location.hash.split('?')[1]} />;
}
function ServicesListPanel() {
  const { me } = useMe();
  const q = query();
  const from = q.get('from');
  const caseOrderId = q.get('case');
  const recommendationId = q.get('recommendation');
  const linkQuery = new URLSearchParams();
  if(from)linkQuery.set('from',from);
  if(caseOrderId)linkQuery.set('case',caseOrderId);
  if(recommendationId)linkQuery.set('recommendation',recommendationId);
  const requestedTrailer=q.get('trailerId');if(requestedTrailer)linkQuery.set('trailerId',requestedTrailer);
  const linkSuffix=linkQuery.toString();
  const [s, setS0] = useState<Search>(() => {
    const previous=loadSearch(me?.id ?? null);
    const requestedNeed=q.get('need');
    const returned=restoredDirectoryNeed(directoryNeedReturn,window.history.state?.stoDirectoryNeedReturn,getSessionEpoch());
    return {...previous, place:caseOrderId?'incident':previous.place,
      ...(returned!==undefined?{need:returned}:requestedNeed && Object.hasOwn(NEEDS, requestedNeed) ? { need:requestedNeed } : {})};
  });
  const setS = (v: Partial<Search>) => setS0((x) => {
    const next = normalizeSearch({...x, ...v});
    // Incident location exists only inside an authorized order context and
    // cannot become a persisted "global GPS" preference in a later session.
    const current={...next,place:caseOrderId && (v.place==='incident' || (v.place===undefined && x.place==='incident')) ? 'incident' : next.place};
    if (me?.id) {
      try { localStorage.setItem(searchKey(me.id), JSON.stringify(next)); } catch { /* restricted */ }
    }
    return current;
  });
  const [pickPlace, setPickPlace] = useState(false);
  const placeToggle=useRef<HTMLButtonElement>(null);
  const restorePlaceFocus=useRef(false);
  const closePlace=()=>{
    restorePlaceFocus.current=true;
    setPickPlace(false);
  };
  useLayoutEffect(()=>{
    if(pickPlace||!restorePlaceFocus.current)return;
    restorePlaceFocus.current=false;
    placeToggle.current?.focus({preventScroll:true});
  },[pickPlace]);
  const {pos:gps,failed:gpsFailed} = useGps(s.place === 'gps');
  const cars = useBaseLoad(() => get('/api/vehicles'), []);
  const source=useBaseLoad(async()=>{
    if(!caseOrderId||s.place!=='incident')return null;
    try{
      const data=await get('/api/orders/'+caseOrderId);
      if(!data||typeof data!=='object'||!['string','number'].includes(typeof data.number)
          ||!String(data.number).trim())throw new Error('Место заявки не подтверждено');
      return {order:data as {number:string|number;lat?:number|null;lng?:number|null;brand?:string;address?:string;vehicle?:{brand?:string}}};
    }catch(error){
      if(error instanceof ApiError&&[401,403,404].includes(error.status))return {order:null};
      throw error;
    }
  },[caseOrderId,s.place==='incident']);
  const incident=source.data?.order;
  const placeReadback=useRef<HTMLSpanElement>(null), placeRetry=useRef<HTMLButtonElement>(null);
  const retryFocusRequested=useRef(false);
  useLayoutEffect(()=>{
    if(!retryFocusRequested.current||source.loading)return;
    retryFocusRequested.current=false;
    const active=document.activeElement;
    if(s.place==='incident'&&!source.error&&(active===document.body||active===placeRetry.current))
      placeReadback.current?.focus({preventScroll:true});
  },[source.loading,source.error,s.place]);
  // In a linked case the truck's position, not the fleet owner's phone GPS,
  // determines distances. Never geocode an address by guesswork.
  const brand = caseOrderId ? (incident?.brand ?? incident?.vehicle?.brand ?? '')
    : (cars.data?.[0]?.brand ?? '');
  const preset = PLACES.find((p) => p.id === s.place);
  const incidentPoint=incident&&typeof incident.lat==='number'&&Number.isFinite(incident.lat)&&Math.abs(incident.lat)<=90
      &&typeof incident.lng==='number'&&Number.isFinite(incident.lng)&&Math.abs(incident.lng)<=180
    ? {lat:incident.lat,lng:incident.lng} : null;
  const point = s.place === 'incident' ? incidentPoint :
    s.place === 'gps' ? gps : preset ?? null;
  const list = useBaseLoad(() => get(`/api/services?${new URLSearchParams({ ...(point ? { lat: String(point.lat), lng: String(point.lng) } : {}), ...(s.need ? { need: s.need } : {}), ...(brand ? { brand } : {}) })}`), [point?.lat, point?.lng, s.need, brand]);
  // A saved brand preference is dormant until the current vehicle brand is known.
  // In particular, denied/failed incident reads must not silently empty the catalogue.
  const brandFilterActive = s.myBrand && !!brand;
  const nFilters = (s.open ? 1 : 0) + s.cond.length + s.accepts.length + (brandFilterActive ? 1 : 0);
  const all: any[] = list.data ?? [];
  const knownDistance = (c:any) => typeof c.distanceKm==='number' && Number.isFinite(c.distanceKm);
  const distanceRank=(c:any)=>knownDistance(c)?c.distanceKm:Number.MAX_SAFE_INTEGER;
  const compareDistance=(a:any,b:any)=>distanceRank(a)-distanceRank(b);
  const inRadius = (c:any) => !s.radius || !point || !knownDistance(c) || c.distanceKm <= s.radius;
  const matching = all
    .filter(c=>!s.need || c.staff?.[s.need]==='own' || c.staff?.[s.need]==='invite')
    .filter((c) => !s.open || c.openNow)
    .filter((c) => s.cond.every((k) => (c.conditions ?? []).includes(k)))
    .filter((c) => s.accepts.every((k) => (c.accepts ?? []).includes(k)))
    .filter((c) => !brandFilterActive || c.knowsBrand === true)
    .sort((a, b) => s.sort === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) || (b.reviews ?? 0) - (a.reviews ?? 0) || compareDistance(a,b)
      : s.sort === 'free' ? (a.load ?? Number.MAX_SAFE_INTEGER) - (b.load ?? Number.MAX_SAFE_INTEGER) || compareDistance(a,b)
      : compareDistance(a,b));
  const shown=matching.filter(inRadius);
  const outside=matching.filter(c=>!inRadius(c)).length;
  const known=shown.filter(knownDistance);
  const unknown=shown.filter(c=>!knownDistance(c));
  const toggle = (k: 'cond' | 'accepts', v: string) => setS({ [k]: s[k].includes(v) ? s[k].filter((x) => x !== v) : [...s[k], v] } as any);

  return (
    <main>
      <Back to="" label="Главная" />
      <div>
        <h1>Найти рембазу</h1>
        <div className="sub">Каталог грузовых СТО. Отметка подтверждает проверку СТО, а не партнёрство.</div>
        <p className="note">Записи TrakSOS не показывают свободные посты. Время подтверждает СТО.</p>
      </div>
      {from && !caseOrderId && !recommendationId && <div className="banner col"><b>По совету мастера</b><span className="note">Скидка возможна только в рекомендованном сервисе. Условия проверим при записи.</span></div>}

      {/* 1. Откуда искать */}
      <div className="card" style={{ gap: 8 }} onKeyDown={event=>{
        if(pickPlace&&event.key==='Escape'){event.preventDefault();event.stopPropagation();closePlace();}
      }}>
        <span className="label">Где машина</span>
        <div className="between">
          <b id="sto-search-selected-place">{s.place==='incident'
   ? (incident ? 'Место обращения №'+incident.number : source.loading ? 'Проверяем место обращения…' : 'Место обращения не подтверждено')
   : s.place==='gps' ? (gps ? 'Рядом со мной' : gpsFailed ? 'Местоположение недоступно' : 'Определяю место…')
   : (preset?.name ?? 'Выберите место')}</b>
          <button type="button" className="btn ghost small" ref={placeToggle} aria-expanded={pickPlace} aria-controls="sto-search-place-options" aria-describedby="sto-search-selected-place" onClick={()=>pickPlace?closePlace():setPickPlace(true)}>{pickPlace ? 'Готово' : gpsFailed&&s.place==='gps' ? 'Выбрать район' : 'Изменить'}</button>
        </div>
        {s.place === 'gps' && gpsFailed && !pickPlace && <span className="note" role="status">Не удалось определить место. Выберите район вручную — повторного запроса GPS не будет.</span>}
        {s.place==='incident'&&<div className="stack">
          <span ref={placeReadback} tabIndex={-1} role="status" className="note">
            {incident ? <>Адрес грузовика: {incident.address||'не указан'}.
              {!incidentPoint&&' Точных координат нет, расстояния не рассчитаны; при необходимости выберите район.'}</>
              : source.loading ? 'Читаем место из той же заявки. Пока расстояния не рассчитаны.'
              : source.error ? 'Не удалось прочитать место из заявки. Повторите проверку или выберите район вручную.'
              : 'Заявка недоступна. Выберите район вручную; точка и адрес из заявки не показаны.'}
          </span>
          {(source.error||(source.loading&&retryFocusRequested.current))&&
            <button type="button" ref={placeRetry} className="btn ghost small" aria-disabled={source.loading||undefined}
              onClick={()=>{
                if(source.loading||retryFocusRequested.current)return;
                retryFocusRequested.current=true;void source.reload();
              }}>{source.loading?'Проверяем место…':'Повторить проверку места'}</button>}
        </div>}
        <div id="sto-search-place-options" role="group" aria-label="Откуда искать СТО" className="row" hidden={!pickPlace} style={{ gap: 6, display:pickPlace?undefined:'none' }}>
          {caseOrderId && <button type="button" className="chip" aria-pressed={s.place==='incident'}
            onClick={() => {setS({place:'incident'});closePlace();}}>У машины из заявки</button>}
          <button type="button" className="chip" aria-pressed={s.place === 'gps'} onClick={() => { setS({ place: 'gps' }); closePlace(); }}>По GPS</button>
          {PLACES.map((p) => <button key={p.id} type="button" className="chip" aria-pressed={s.place === p.id} onClick={() => { setS({ place: p.id }); closePlace(); }}>{p.name}</button>)}
        </div>
      </div>

      {/* 2. Что нужно */}
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Что нужно</span>
        <div className="scroll-x">
          <button className="chip" aria-pressed={!s.need} onClick={() => setS({ need: '' })}>Всё</button>
          {Object.entries(NEEDS).filter(([k]) => k !== 'other').map(([k, n]) => <button key={k} className="chip" aria-pressed={s.need === k} onClick={() => setS({ need: k })}>{n}</button>)}
        </div>
      </div>

      {/* 3. Порядок и радиус */}
      <span className="label">Сначала</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: -6 }}>
        {([['near', 'Ближе'], ['rating', 'Рейтинг'], ['free', 'Меньше записей']] as const).map(([k, n]) => <button key={k} type="button" className="seg" aria-pressed={s.sort === k} onClick={() => setS({ sort: k })}>{n}</button>)}
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <span className="label">Радиус поиска</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
          {RADII.map((r) => <button key={r} type="button" className="seg" style={{ fontSize: 13, padding: 0 }} aria-pressed={s.radius === r} onClick={() => setS({ radius: r })}>{r ? `${r} км` : 'все'}</button>)}
        </div>
      </div>

      {/* 4. Остальные фильтры — свёрнуты */}
      <details className="card">
        <summary><b>Фильтры{nFilters ? ` · ${nFilters}` : ''}</b></summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={s.open} onChange={(e) => setS({ open: e.target.checked })} /> Открыто сейчас</label>
          {brand && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={s.myBrand} onChange={(e) => setS({ myBrand: e.target.checked })} /> Знают {brand}</label>}
          <span className="label">На месте</span>
          <div className="row" style={{ gap: 6 }}>{Object.entries(CONDITIONS).map(([k, n]) => <button key={k} type="button" className="chip" aria-pressed={s.cond.includes(k)} onClick={() => toggle('cond', k)}>{n}</button>)}</div>
          <span className="label">Как быстро</span>
          <div className="row" style={{ gap: 6 }}>{Object.entries(ACCEPTS).map(([k, [n]]) => <button key={k} type="button" className="chip" aria-pressed={s.accepts.includes(k)} onClick={() => toggle('accepts', k)}>{n}</button>)}</div>
          {nFilters > 0 && <button type="button" className="btn ghost small" onClick={() => setS({ open: false, cond: [], accepts: [], myBrand: false })}>Сбросить фильтры</button>}
        </div>
      </details>

      {/* 5. Результат */}
      {!list.data ? <StationLoading error={list.error} reload={list.reload} /> : <>
        <span className="note" role="status">{s.radius&&point ? `Найдено: ${known.length} в радиусе ${s.radius} км` : `Найдено: ${shown.length}`}{unknown.length>0&&` · расстояние неизвестно: ${unknown.length}`}{!point ? ' · расстояние появится, когда выберете место' : ''}</span>
        {!shown.length ? (
          <div className="empty col" style={{ gap: 8 }}>
            <span>Подходящих сервисов не нашли{s.need ? ` с услугой «${NEEDS[s.need]}»` : ''}.</span>
            {s.need&&<button type="button" className="btn ghost small" onClick={()=>setS({need:''})}>Показать все услуги</button>}
            {outside > 0 && <button type="button" className="btn ghost small" onClick={() => setS({ radius: 0 })}>Показать дальше — ещё {outside}</button>}
            {nFilters > 0 && <button type="button" className="btn ghost small" onClick={() => setS({ open: false, cond: [], accepts: [], myBrand: false })}>Сбросить фильтры</button>}
            <a className="btn small" href="#/sos">Вызвать выездного мастера</a>
          </div>
        ) : (
          <div className="stack">
            {shown.map((c: any) => (
              <a key={c.id} href={`#/services/${c.id}${[linkSuffix,s.need?'need='+encodeURIComponent(s.need):''].filter(Boolean).length?'?'+[linkSuffix,s.need?'need='+encodeURIComponent(s.need):''].filter(Boolean).join('&'):''}`} className="card" style={{ textDecoration: 'none', color: 'inherit', gap: 6 }}
                onClick={e=>{
                  if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.defaultPrevented)return;
                  const marker=++directoryNeedVisit;
                  directoryNeedReturn={marker,epoch:getSessionEpoch(),need:s.need};
                  try{window.history.replaceState({...window.history.state,stoDirectoryNeedReturn:marker},'');}
                  catch{/* Return still follows the original URL when history state is unavailable. */}
                }}>
                <div className="between" style={{ alignItems: 'flex-start' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <b>{c.name}</b>
                    <span className="note">{c.address}</span>
                  </div>
                  {knownDistance(c) ? <b style={{ fontFamily: 'var(--display)', whiteSpace: 'nowrap' }}>{c.distanceKm} км</b> : <span className="note">Расстояние неизвестно</span>}
                </div>
                <div className="row" style={{ gap: 4 }}>
                  {c.verification === 'approved' && <VerifiedBadge verified kind="service" compact />}
                  {c.rating ? <span className="pill good">★ {c.rating.toFixed(1)} · {c.reviews}</span> : <span className="pill">новый</span>}
                  {c.paused ? <span className="pill warn">приём закрыт</span> : c.openNow === true ? <span className="pill good">открыто · {c.hours}</span> : c.openNow === false ? <span className="pill">закрыто · {c.hours}</span> : <span className="pill">{c.hours}</span>}
                  {c.load == null ? <span className="pill">Число записей неизвестно</span> : <span className="pill">Учтено записей TrakSOS: {c.load}</span>}
                  {s.need&&<span className="pill">{c.staff?.[s.need]==='own'?'Делаем сами':'Приглашаем специалиста'}</span>}
                  {c.knowsBrand && <span className="pill accent">знают {brand}</span>}
                </div>
              </a>
            ))}
          </div>
        )}
      </>}
    </main>
  );
}

function prefillOrder(service: string, place: { address?: string; destination?: string }) {
  try { sessionStorage.setItem('traksos.prefill', JSON.stringify(place)); } catch { /* */ }
  go(`new/${service}`);
}

// Public-map intent is not a reservation or permission. Recheck the
// current opted-in feed on entry; the normal detail and booking endpoints
// remain the authority for station data and actual availability.
export function PublicMapStation({id}:{id:string}){
  const {me}=useMe();
  return <PublicMapStationPanel key={(me?.id??'guest')+':'+id} id={id}/>;
}
function PublicMapStationPanel({id}:{id:string}){
  const available=useBaseLoad(async()=>{
    const feed=await get('/api/public/partner-map');
    if(feed?.source!=='verified_stationary_opt_in'||!Array.isArray(feed.points))
      throw new Error('Не удалось проверить публикацию СТО');
    return {visible:feed.points.some((p:any)=>p?.kind==='service'&&p.id===id)};
  },[id]);
  if(available.loading||available.error)return <main><Back to="services" label="Сервисы"/>
    <StationLoading error={available.error} reload={available.reload}/></main>;
  if(!available.data?.visible)return <main><Back to="services" label="Сервисы"/>
    <div className="card stack" role="status"><b>Выбранная СТО больше не доступна на публичной карте</b>
      <span className="note">Публикация или доступность могла измениться. Выберите другой сервис.</span>
      <a className="btn ghost" href="#/services">К списку сервисов</a>
      <button className="btn ghost small" type="button" onClick={available.reload}>Проверить ещё раз</button></div></main>;
  return <CenterPage id={id}/>;
}

export function CenterPage({ id }: { id: string }) {
  const { me } = useMe();
  return <CenterPagePanel key={(me?.id ?? 'guest')+':'+id} id={id} />;
}
function CenterPagePanel({ id }: { id: string }) {
  const c = useBaseLoad(() => get(`/api/services/${id}`), [id]);
  const from = query().get('from');
  const caseOrderId=query().get('case');
  const recommendationId=query().get('recommendation');
  const nextQuery=new URLSearchParams();
  if(from)nextQuery.set('from',from);
  if(caseOrderId)nextQuery.set('case',caseOrderId);
  if(recommendationId)nextQuery.set('recommendation',recommendationId);
  const requestedTrailer=query().get('trailerId');if(requestedTrailer)nextQuery.set('trailerId',requestedTrailer);
  const d = c.data;
  const requestedNeed=query().get('need');
  if(requestedNeed&&Object.hasOwn(NEEDS,requestedNeed)&&(d?.staff?.[requestedNeed]==='own'||d?.staff?.[requestedNeed]==='invite'))
    nextQuery.set('need',requestedNeed);
  const nextSuffix=nextQuery.toString();
  if (!d) return <main><Back to="services" label="Сервисы" /><StationLoading error={c.error} reload={c.reload} /></main>;
  const staffOwn = Object.entries(d.staff ?? {}).filter(([, v]) => v === 'own').map(([k]) => NEEDS[k]).filter(Boolean);
  const staffInv = Object.entries(d.staff ?? {}).filter(([, v]) => v === 'invite').map(([k]) => NEEDS[k]).filter(Boolean);
  return (
    <main>
      <Back to="services" label="Сервисы" />
      <div>
        <h1>{d.name}</h1>
        <div className="sub">{d.address} · {d.hours}{d.distanceKm != null ? ` · до вас ${d.distanceKm} км` : ''}</div>
      </div>
      <div className="card">
        <dl className="kv">
          <dt>Рейтинг</dt><dd>{d.rating ? `★ ${d.rating.toFixed(1)} · ${d.reviews} отзывов` : 'отзывов пока нет'}</dd>
          {d.verification === 'approved' && <><dt>Проверка</dt><dd><VerifiedBadge verified kind="service" /></dd></>}
          <dt>Принимают</dt><dd>{d.accepts.map((a: string) => ACCEPTS[a]?.[0]).join(' · ') || '—'}</dd>
          {d.brands?.length > 0 && <><dt>Марки</dt><dd>{d.brands.join(', ')}</dd></>}
          {staffOwn.length > 0 && <><dt>Есть у них</dt><dd>{staffOwn.join(', ')}</dd></>}
          {staffInv.length > 0 && <><dt>Приглашают</dt><dd>{staffInv.join(', ')}</dd></>}
          {d.conditions?.length > 0 && <><dt>Условия</dt><dd>{d.conditions.map((x: string) => CONDITIONS[x]).join(', ')}</dd></>}
        </dl>
        <span className="note">Цену сервис скажет после осмотра. Смежные работы — закисшие болты, сварка, мелочи — нередко добавляют к счёту: сверьте перечень перед оплатой.</span>
      </div>
      {d.paused ? <div className="banner warn col"><b>Приём временно закрыт</b></div> : (
        <a className="btn" href={`#/services/${id}/book${nextSuffix ? '?' + nextSuffix : ''}`}>Записаться</a>
      )}
      <div className="grid2">
        <button className="btn ghost" onClick={() => prefillOrder('tow', { destination: `${d.name}, ${d.address}` })}>Везти сюда эвакуатором</button>
        <button className="btn ghost" onClick={() => prefillOrder('electric', { address: `${d.name}, ${d.address}` })}>Вызвать мастера сюда</button>
      </div>
      <DestinationCard key={id} point={{ lat: d.lat, lng: d.lng, name: d.name, address: d.address }} title="Как добраться до СТО" />
      <div className="stack">
        <span className="label">Отзывы · сначала подробные</span>
        {d.reviews.length ? d.reviews.map((r: any, i: number) => (
          <div key={i} className="card">
            <div className="between"><b>{'★'.repeat(r.stars)}</b><span className="note">{fmtTime(r.at)}</span></div>
            {r.text && <span>{r.text}</span>}
            <span className="note">{r.who ?? 'Клиент'} · ✓ подтверждённый заказ</span>
          </div>
        )) : <div className="empty">Отзывов пока нет — их оставляют только после подтверждённого ремонта.</div>}
      </div>
    </main>
  );
}

const validStoAttemptKey=(value:unknown):value is string=>typeof value==='string'&&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
function newStoAttemptKey(){
  const crypto=globalThis.crypto;
  if(typeof crypto?.randomUUID==='function')return crypto.randomUUID();
  if(typeof crypto?.getRandomValues!=='function')return null;
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

type StoAttempt={key:string;protocol:'protected'|'legacy'};
const stoId=(value:unknown):value is string=>typeof value==='string'&&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function BookForm({ id }: { id: string }) {
  const { me } = useMe();
  return <BookFormPanel key={JSON.stringify([me?.id,me?.owner_id,getSessionEpoch(),id,location.hash])} id={id} />;
}
function BookFormPanel({ id }: { id: string }) {
  const {me}=useMe();
  const toast=useToast();
  const c = useBaseLoad(async()=>{
    const center=await get(`/api/services/${id}`);
    if(!center||center.id!=null&&center.id!==id)throw Error('Не удалось подтвердить выбранную СТО');
    return center;
  },[id]);
  const params=query();
  const from=params.get('from');
  const caseOrderId=params.get('case');
  const recommendationId=params.get('recommendation');
  const linkedOrderId=caseOrderId||from;
  const ordinary=from===null&&caseOrderId===null&&recommendationId===null;
  const validLink=stoId(linkedOrderId)&&!(caseOrderId!==null&&from!==null)&&
    (recommendationId===null||!!caseOrderId&&stoId(recommendationId))&&
    ['case','from','recommendation'].every(k=>params.getAll(k).length<=1);
  // Keep the existing ordinary namespace. Only opaque IDs and the attempt
  // protocol are persisted. Form contents and handoff text stay in memory.
  const attemptStorage=me?.id&&(ordinary||validLink)?'traksos.sto.attempt.'+me.id+'.'+id+
    (ordinary?'':'.'+(from?'from':'case')+'.'+linkedOrderId+(recommendationId?'.'+recommendationId:'')):null;
  const [attempt,setAttempt]=useState<StoAttempt|null>(()=>{
    try{
      const raw=attemptStorage&&sessionStorage.getItem(attemptStorage);
      if(!raw)return null;
      if(validStoAttemptKey(raw))return {key:raw,protocol:'legacy'};
      const saved=JSON.parse(raw);
      return validStoAttemptKey(saved?.key)
        ? {key:saved.key,protocol:saved.protocol==='protected'?'protected':'legacy'} : null;
    }catch{return null;}
  });
  const [attemptNote,setAttemptNote]=useState('');
  const attemptBody=useRef<string|null>(null);
  const [checkedEmpty,setCheckedEmpty]=useState(false);
  const alive=useRef(false);
  const session=useRef({epoch:getSessionEpoch(),token:getToken(),hash:location.hash}).current;
  useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const current=()=>alive.current&&getToken()===session.token&&getSessionEpoch()===session.epoch&&location.hash===session.hash;
  const source=useBaseLoad(async()=>{
    if(ordinary)return null;
    if(!validLink||!me?.id||!me.roles?.some((r:string)=>r==='client'||r==='driver')||
      (recommendationId&&me.owner_id))throw Error('Проверьте ссылку и доступ к исходной заявке');
    const path='/api/orders/'+linkedOrderId;
    const order=await get(path);
    if(order?.id!==linkedOrderId||order.you!=='client'||!['string','number'].includes(typeof order.number)||
      (from&&order.recommendedCenter?.id!==id)||
      (order.vehicleId!=null&&(typeof order.vehicleId!=='string'||!order.vehicleId.trim()))||
      (!order.vehicleId&&(me.owner_id||typeof order.brand!=='string'||!order.brand.trim()))||
      (order.garageTrailerId!=null&&(typeof order.garageTrailerId!=='string'||!order.garageTrailerId.trim())))
      throw Error('Проверьте исходную заявку, машину и выбранный сервис');
    const prebookTow=!!recommendationId&&order.service==='tow'&&['accepted','en_route'].includes(order.status);
    const ready=from||recommendationId
      ? prebookTow||['arrived','working','awaiting_confirmation','completed'].includes(order.status)
      : order.status==='completed'&&(order.service==='tow'||['cause_found','not_found'].includes(order.result));
    if(!ready)throw Error('Эта заявка сейчас недоступна для записи в СТО');
    let handoff:StoHandoff|null=null;
    let nextBookingId:string|null=null;
    if(recommendationId){
      if(!current())return null;
      const rows=await get(path+'/continuations');
      const row=Array.isArray(rows)&&rows.find(r=>r?.id===recommendationId);
      if(!row||row.source_order_id!==linkedOrderId||row.target_kind!=='sto'||row.status!=='approved'||
        typeof row.summary!=='string'||!row.summary.trim()||(row.next_booking_id!=null&&!stoId(row.next_booking_id)))
        throw Error('Не удалось подтвердить рекомендацию СТО');
      handoff={sourceNumber:order.number,summary:row.summary};
      nextBookingId=row.next_booking_id??null;
    }
    const bookings=order.caseSummary?.serviceBookings;
    const openBooking=Array.isArray(bookings)&&bookings.find(b=>stoId(b?.id)&&isOpenBooking(b));
    return {number:order.number,service:order.service,vehicleId:order.vehicleId,garageTrailerId:order.garageTrailerId,
      brand:order.brand,model:order.model,year:order.year,handoff,nextBookingId,prebookTow,
      caseRootId:order.caseRootId??order.id,openBooking:!!openBooking};
  },[caseOrderId,from,recommendationId,id]);
  const { busy, run } = useAction();
  const submitting = useRef(false);
  const [selectedVehicle,setVehicle]=useState('');
  const [selectedTrailer,setTrailerId]=useState(params.get('trailerId')??'');
  const vehicleId=ordinary?selectedVehicle:source.data?.vehicleId??'';
  const trailerId=ordinary?selectedTrailer:source.data?.garageTrailerId??'';
  const cars=useBaseLoad(async()=>{
    if(!ordinary&&!vehicleId)return [];
    const rows=await get('/api/vehicles');
    if(!Array.isArray(rows)||(!ordinary&&!rows.some(v=>v?.id===vehicleId)))
      throw Error('Машина исходной заявки недоступна');
    return rows;
  },[ordinary?null:vehicleId]);
  const trailers=useBaseLoad(async()=>{
    if(!ordinary&&!trailerId)return [];
    const list=await get('/api/me/mini-trailers');
    if(!Array.isArray(list?.items))throw Error('Не удалось проверить прицепы');
    return list.items;
  },[ordinary?null:trailerId]);
  const availableTrailers=(trailers.data??[]).filter((t:any)=>t&&!t.archived_at&&(!me?.owner_id||t.truck_id===vehicleId));
  const trailer=availableTrailers.find((t:any)=>t.id===trailerId);
  const trailerValid=!trailerId||!!trailer;
  const vehicle=vehicleId?cars.data?.find((v:any)=>v?.id===vehicleId):source.data;
  const [need, setNeed] = useState(query().get('need') ?? '');
  const [day, setDay] = useState(mskDay());
  const [time, setTime] = useState('');
  const [selectedArrival, setArrival] = useState<'self' | 'tow'|null>(null);
  const arrival=selectedArrival??(source.data?.service==='tow'?'tow':'self');
  const [comment, setComment] = useState('');
  useEffect(()=>{if(ordinary&&cars.data?.length&&!selectedVehicle)setVehicle(cars.data[0].id);},[ordinary,cars.data,selectedVehicle]);
  if (!c.data) return <main><Back to={`services/${id}`} label="Сервис" /><StationLoading error={c.error} reload={c.reload} /></main>;
  const d = c.data;
  const needs = Object.entries(NEEDS).filter(([k]) => k === 'other' || d.staff?.[k]==='own' || d.staff?.[k]==='invite');
  const validNeed=needs.some(([k])=>k===need);
  const timeInvalid=!!time.trim()&&!validStoClock(time.trim());
  const today=mskDay();
  const tomorrow=mskDay(1);
  const knownClosedDays=new Set<string>(Array.isArray(d.bookingClosedDays)
    ? d.bookingClosedDays.filter((date:unknown):date is string=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date))
    : []);
  if(d.closedToday===true)knownClosedDays.add(today); // Older servers only expose today.
  const closedToday=knownClosedDays.has(today);
  const closedTomorrow=knownClosedDays.has(tomorrow);
  const closedSelectedDay=knownClosedDays.has(day);
  const supportsAttempt=ordinary?d.bookingAttemptVersion===1:d.linkedBookingAttemptVersion===1;
  const recoverable=supportsAttempt&&attempt?.protocol==='protected';
  const alreadyBooked=!!(source.data?.nextBookingId||source.data?.openBooking);
  const needsTow=source.data?.prebookTow&&arrival!=='tow';
  const canSend=validNeed&&!timeInvalid&&!!day&&day>=today&&!closedSelectedDay&&!cars.error&&trailerValid&&
    (ordinary||!!(source.data&&vehicle&&!alreadyBooked&&!needsTow))&&
    (!attempt||recoverable&&(ordinary||checkedEmpty));
  const saveAttempt=(value:StoAttempt)=>{
    if(!attemptStorage)return false;
    try{sessionStorage.setItem(attemptStorage,JSON.stringify(value));}catch{
      if(!ordinary)return false;
    }
    return true;
  };
  const clearAttempt=(key:string)=>{
    setAttempt(null);attemptBody.current=null;setCheckedEmpty(false);
    try{
      const stored=attemptStorage&&sessionStorage.getItem(attemptStorage);
      if(attemptStorage&&stored&&(stored===key||JSON.parse(stored)?.key===key))sessionStorage.removeItem(attemptStorage);
    }catch{/* private mode */}
  };
  const validResult=(booking:any)=>stoId(booking?.id)&&booking.mine!==true&&
    (booking.center?.id==null||booking.center.id===id)&&
    (booking.fromOrderId===undefined||booking.fromOrderId===from)&&
    (ordinary||!source.data||(
      (booking.caseRootId==null||booking.caseRootId===source.data.caseRootId)&&
      (booking.vehicleId===undefined||booking.vehicleId===(vehicleId||null))&&
      (booking.garageTrailerId===undefined||booking.garageTrailerId===(trailerId||null))));
  async function readAttempt(){
    if(!attempt||!recoverable||submitting.current||busy||!current())return;
    const key=attempt.key;
    submitting.current=true;setCheckedEmpty(false);
    try{
      const answer=await run(()=>get<{version:number;booking:{id:string}|null}>(`/api/services/${id}/book-receipt`,{idempotencyKey:key}),null);
      if(!current())return;
      if(answer?.version===1&&answer.booking&&validResult(answer.booking)){
        clearAttempt(key);
        toast('Запись найдена. Повторно отправлять запрос не нужно.');
        go(`booking/${answer.booking.id}`);return;
      }
      if(answer?.version===1&&answer.booking===null){
        setCheckedEmpty(true);
        setAttemptNote(alreadyBooked?'По этому обращению уже есть запись. Откройте её в разделе «Заявки».'
          :'Запись пока не найдена. Можно повторить отправку с тем же номером попытки.');
      }else setAttemptNote('Не удалось проверить результат. Повторите проверку или откройте историю записей.');
    }finally{submitting.current=false;}
  }
  async function send() {
    if (submitting.current||busy||!canSend||!current()) return;
    const body={
      vehicleId:vehicleId||null,garageTrailerId:trailerId||null,need,day,time:time.trim()||null,arrival,
      comment:comment||null,fromOrderId:from,caseOrderId,recommendationId,
    };
    const snapshot=JSON.stringify(body);
    if(attempt&&attemptBody.current!==null&&attemptBody.current!==snapshot&&!checkedEmpty){
      setAttemptNote('Поля изменились. Сначала проверьте результат предыдущей отправки.');return;
    }
    const key=attempt?.key??newStoAttemptKey();
    if(!key){setAttemptNote('Без безопасного номера отправка недоступна. Откройте запись в актуальном браузере.');return;}
    const protocol=attempt?.protocol??(supportsAttempt?'protected':'legacy');
    if(!saveAttempt({key,protocol})){
      setAttemptNote('Не удалось сохранить номер попытки в браузере. Запрос не отправлен.');return;
    }
    attemptBody.current=snapshot;setCheckedEmpty(false);setAttemptNote('');
    submitting.current=true;
    try {
      let existing=false;
      const result = await run(() => (protocol==='protected'
        ? post<{id:string}>(`/api/services/${id}/book-attempt`,body,{idempotencyKey:key})
        : post<{id:string}>(`/api/services/${id}/book`,body)).catch(async error=>{
          if(!ordinary&&current()&&error instanceof ApiError&&error.status===409&&error.code==='continuation_exists'){
            existing=true;
            await source.reload();
            return;
          }
          throw error;
        }),null);
      if(!current())return;
      if(result&&validResult(result)){
        clearAttempt(key);go(`booking/${result.id}`);
        return;
      }
      if(existing){
        clearAttempt(key);
        setAttemptNote('По этому обращению уже есть запись. Проверьте раздел «Заявки».');
        return;
      }
      setAttempt({key,protocol});
      setAttemptNote(protocol==='protected'
        ? ordinary?'Отправка не подтверждена. Проверьте результат или повторите ту же отправку.'
          :'Отправка не подтверждена. Сначала проверьте, создалась ли запись.'
        : 'Отправка не подтверждена. Проверьте историю записей; повтор на этом сервере недоступен.');
    } finally { submitting.current = false; }
  }
  return (
    <main>
      <Back to={`services/${id}`} label={d.name} />
      <div><h1>Запись в сервис</h1><div className="sub">Рембаза «{d.name}» · {d.address}</div></div>
      {source.data?.nextBookingId?<div className="card stack">
        <b>По этой рекомендации уже есть запись.</b>
        <a className="btn small" href={'#/booking/'+source.data.nextBookingId}>Открыть запись на СТО</a>
      </div>:alreadyBooked?<div className="card stack">
        <b>По этому обращению уже есть открытая запись.</b>
        <a className="btn small" href="#/orders">К моим заявкам</a>
      </div>:<BookingHandoff handoff={source.data?.handoff} preview/>}
      <div className="card">
        <Field label={ordinary?'Машина':'Машина из исходной заявки'} group>
          {cars.error ? (
            <div className="stack" role="alert">
              <span className="note">Не удалось проверить машины гаража: {cars.error}</span>
              <button type="button" className="btn ghost small" onClick={cars.reload}>
                Повторить загрузку машин
              </button>
            </div>
          ) : !cars.data ? <span className="note" role="status">Загружаем автомобили…</span>
            : !ordinary ? vehicle ? <b>{carName(vehicle)}{vehicle.plate?' · '+vehicle.plate:''}</b>
              : <span className="note">{source.loading?'Проверяем исходную заявку…':'Машина не подтверждена'}</span>
            : cars.data.length ? (
            <div className="stack" style={{ gap: 6 }}>
              {cars.data.map((v: any) => (
                <button key={v.id} type="button" className="opt" aria-pressed={vehicleId === v.id} onClick={() => {setVehicle(v.id);setTrailerId('');}}>
                  <b>{vehicleId === v.id ? '✓ ' : ''}{carName(v)}</b><small>{v.plate ?? 'без номера'}{v.trailer_plate ? ` · прицеп ${v.trailer_plate}` : ''}</small>
                </button>
              ))}
              <a className="note" href="#/garage">+ Добавить машину</a>
            </div>
          ) : <a className="note" href="#/garage">+ Добавить машину в гараж</a>}
        </Field>
        {ordinary?<Field label="Прицеп / полуприцеп (необязательно)">
          <select className="field" value={trailerId} disabled={!trailers.data} onChange={e=>setTrailerId(e.target.value)}>
            <option value="">Без привязки к прицепу</option>
            {trailerId&&!availableTrailers.some((t:any)=>t.id===trailerId)&&<option value={trailerId}>Выбранный прицеп недоступен — проверьте сцепку</option>}
            {availableTrailers.map((t:any)=><option key={t.id} value={t.id}>{[t.brand,t.model,t.plate].filter(Boolean).join(' · ')}</option>)}
          </select>
          {trailers.error&&<button type="button" className="btn ghost small" onClick={trailers.reload}>Обновить список прицепов</button>}
          <span className="note">Указывайте прицеп, который требует ремонта. СТО отдельно подтвердит готовность и стоимость.</span>
        </Field>:trailerId&&<Field label="Прицеп из исходной заявки" group>
          {trailer?<b>{carName(trailer)}{trailer.plate?' · '+trailer.plate:''}</b>
            :trailers.loading?<span className="note" role="status">Проверяем прицеп…</span>
            :<div className="stack" role="alert">
              <span className="note">Не удалось подтвердить прицеп исходной заявки. Проверьте сцепку.</span>
              <button type="button" className="btn ghost small" onClick={trailers.reload}>Обновить список прицепов</button>
            </div>}
        </Field>}
        <Field label="Что нужно" group>
          <div className="row">{needs.map(([k, n]) => <button key={k} type="button" className="chip" aria-pressed={need === k} onClick={() => setNeed(k)}>{n}</button>)}</div>
        </Field>
        <Field label="Когда приедете" group>
          <div className="row">
            <button type="button" className="chip" aria-pressed={day === today} disabled={closedToday} onClick={() => setDay(today)}>Сегодня{closedToday ? ' · закрыто' : ''}</button>
            <button type="button" className="chip" aria-pressed={day === tomorrow} disabled={closedTomorrow} onClick={() => setDay(tomorrow)}>Завтра{closedTomorrow ? ' · закрыто' : ''}</button>
            <input className="field" type="date" min={closedToday?tomorrow:today} aria-invalid={closedSelectedDay||undefined}
              aria-describedby={closedSelectedDay?'sto-book-closed-day':undefined} value={day} onChange={(e) => setDay(e.target.value)} style={{ maxWidth: 170 }} />
          </div>
          {closedSelectedDay&&<span className="note" role="status" id="sto-book-closed-day">
            {day===today?'Сегодня СТО закрыта. Выберите другой день.':'На выбранную дату СТО закрыта. Выберите другой день.'}
          </span>}
        </Field>
        <Field label="Примерное время"><input className="field" placeholder="Например, 14:00" value={time} maxLength={20} aria-invalid={timeInvalid||undefined}
          aria-describedby="sto-book-time-help" onChange={(e) => setTime(e.target.value)} />
          <span id="sto-book-time-help" className={timeInvalid?'err':'note'} role={timeInvalid?'status':undefined}>
            {timeInvalid?'Укажите время в формате ЧЧ:ММ, от 00:00 до 23:59, или оставьте поле пустым.':'Время необязательно. Укажите его в формате ЧЧ:ММ по Москве.'}
          </span></Field>
        <div className="grid2">
          <button type="button" className="seg" aria-pressed={arrival === 'self'} onClick={() => setArrival('self')}>Своим ходом</button>
          <button type="button" className="seg" aria-pressed={arrival === 'tow'} onClick={() => setArrival('tow')}>На эвакуаторе</button>
        </div>
        {needsTow&&<span className="note" role="status">До прибытия эвакуатора можно оформить только предварительную запись с доставкой на эвакуаторе.</span>}
        <Field label="Комментарий · по желанию"><textarea className="field" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Что беспокоит" /></Field>
      </div>
      {from && source.data && <span className="note">Запись по совету мастера. Если для этой записи предусмотрена скидка, она отразится в счёте.</span>}
      {caseOrderId && source.data && <span className="note">Продолжение обращения №{source.data.number}. СТО подтвердит запись и согласует отдельную смету. Если грузовик на эвакуаторе, запись предварительная и не означает доставку.</span>}
      {!ordinary && source.error && <div className="card stack" role="alert">
        <b>Не удалось подтвердить исходную заявку</b>
        <span className="note">{source.error}</span>
        <button type="button" className="btn ghost small" onClick={source.reload}>
          Повторить загрузку заявки
        </button>
      </div>}
      {attemptNote&&<p className="note" role="status">{attemptNote}</p>}
      {!ordinary&&attempt&&!busy&&!attemptNote&&!alreadyBooked&&<p className="note" role="status">
        {recoverable?'Результат предыдущей отправки неизвестен. Проверьте отправку перед повтором.'
          :'Проверка отправки временно недоступна. Сверьте запись в разделе «Заявки».'}
      </p>}
      {attempt&&<div className="row">
        {recoverable&&<button type="button" className="btn ghost small" disabled={busy} onClick={readAttempt}>Проверить отправку</button>}
        <a className="btn ghost small" href="#/orders">К моим заявкам</a>
        {attempt.protocol==='legacy'&&!alreadyBooked&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>{
          if(!confirm('Сначала проверьте список заявок. Начать новую запись, не повторяя предыдущую автоматически?'))return;
          clearAttempt(attempt.key);setAttemptNote('Новая запись будет отправлена только после вашего подтверждения.');
        }}>После проверки начать новую запись</button>}
      </div>}
      <button className="btn" disabled={busy||!canSend}
        onClick={send}>{attempt?'Повторить отправку':'Отправить запрос'}</button>
      <span className="note">Сервис подтвердит готовность или уточнит детали — придёт уведомление.</span>
    </main>
  );
}

/** Запись глазами клиента: статус ремонта, вопрос сервиса, заметки, счёт и сверка работ */
export function BookingPage({ id }: { id: string }) {
  const { me } = useMe();
  return <BookingPagePanel key={JSON.stringify([me?.id??'guest',getSessionEpoch(),id])} id={id}/>;
}
function BookingPagePanel({ id }: { id: string }) {
  const acting=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const path=`/api/bookings/${id}`;
  const b=useBaseLoad(async()=>readClientBooking(await baseGet<unknown>(path),id),[id,getSessionEpoch()],
    e=>!acting.current&&(e.type==='connection_restored'&&e.reconnected===true||isBookingEvent(e)&&String(e.bookingId??e.id??'')===id),true);
  const [answer,setAnswer]=useState('');
  const [cancelOpen,setCancelOpen]=useState(false);
  const [mode,setMode]=useState<''|'agree'|'dispute'>('');
  const [stars,setStars]=useState(0);
  const [text,setText]=useState('');
  const [disputeText,setDisputeText]=useState('');
  const [busy,setBusy]=useState(false);
  const [intent,setIntent]=useState<BookingIntent|null>(null);
  const [notice,setNotice]=useState('');
  const [actionFocus,setActionFocus]=useState(0);
  const focusRequest=useRef<{anchor:Element|null;target:'agree'|'dispute'|'choices'|'cancel'|'cancelTrigger'|'receipt'|'retry'|'status'}|null>(null);
  const focusRefs={
    agree:useRef<HTMLElement>(null),dispute:useRef<HTMLTextAreaElement>(null),choices:useRef<HTMLButtonElement>(null),
    cancel:useRef<HTMLElement>(null),cancelTrigger:useRef<HTMLButtonElement>(null),receipt:useRef<HTMLDivElement>(null),
    retry:useRef<HTMLButtonElement>(null),status:useRef<HTMLElement>(null)
  };
  const focusAfter=(target:NonNullable<typeof focusRequest.current>['target'],anchor=document.activeElement)=>{
    focusRequest.current={target,anchor};setActionFocus(n=>n+1);
  };
  useLayoutEffect(()=>{
    const request=focusRequest.current;
    if(!request||busy||b.loading)return;
    focusRequest.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==request.anchor)return;
    const target=focusRefs[request.target].current??focusRefs.status.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
    if(target)keepQueueControlVisible(target);
  },[actionFocus,busy,b.loading]);
  const d=b.data;
  // Never carry an answer drafted for an old clarification into a new one.
  useLayoutEffect(()=>{setAnswer('');},[d?.clarifyQ]);
  useEffect(()=>{
    // A later validated WebSocket refresh may settle an earlier lost answer.
    if(!d||!intent||busy||b.error||b.loading||clientBookingReceipt(d,intent)==='pending')return;
    if(document.activeElement===focusRefs.retry.current)
      focusAfter(intent.path==='confirm'?'receipt':'status');
    setIntent(null);setMode('');setCancelOpen(false);setAnswer('');setStars(0);setText('');setDisputeText('');
    setNotice('Показан подтверждённый статус записи.');
  },[d,intent,busy,b.error,b.loading]);
  if(!d)return <main><Back to="orders" label="Заявки"/><StationLoading error={b.error} reload={b.reload}/></main>;
  if(d.mine){go(`base/car/${id}`);return null;}
  const editable=!(busy||intent||b.error||b.loading);
  const showMode=(next:typeof mode,focusTarget:NonNullable<typeof focusRequest.current>['target'])=>{
    setMode(next);focusAfter(focusTarget);
  };
  const confirmed=(receipt:NonNullable<typeof d>,pending:BookingIntent,anchor:Element|null)=>{
    const state=clientBookingReceipt(receipt,pending);
    if(state==='pending')return false;
    setIntent(null);setMode('');setCancelOpen(false);setAnswer('');setStars(0);setText('');setDisputeText('');
    const replaced=state==='changed'&&pending.path==='answer'&&receipt.status==='clarify'&&
      pending.expectedQuestion!==undefined&&receipt.clarifyQ!==pending.expectedQuestion;
    setNotice(replaced?'СТО изменило вопрос. Прочитайте новый вопрос и ответьте заново.':
      state==='confirmed'&&pending.path==='answer'?pending.okText:
      state==='changed'?'Запись обновилась. Показан подтверждённый статус.':'');
    focusAfter(state==='confirmed'&&pending.path==='confirm'?'receipt':'status',anchor);
    return true;
  };
  const reconcile=async(pending:BookingIntent,anchor:Element|null,active:()=>boolean,definite=false)=>{
    const latest=await b.reload();
    if(!active())return;
    if(latest&&confirmed(latest,pending,anchor))return;
    if(latest&&definite){
      setIntent(null);setNotice('Сервис не принял изменение. Проверьте поля и отправьте заново, если нужно.');
      focusAfter('status',anchor);return;
    }
    setIntent(pending);
    setNotice('Результат действия пока не подтверждён. Проверьте статус этой записи; повторной отправки не будет.');
    focusAfter('retry',anchor);
  };
  const act=async(action:BookingAction,body:Record<string,unknown>,okText:string)=>{
    if(acting.current||!editable||!b.canUseQueue())return;
    const anchor=document.activeElement,token=getToken(),epoch=getSessionEpoch();
    const active=()=>alive.current&&getToken()===token&&getSessionEpoch()===epoch;
    const pending:BookingIntent={path:action,before:d.status,expected:action==='cancel'?'cancelled':action==='answer'?'new':body.agree?'closed':'disputed',
      ...(action==='answer'?{answer:String(body.text).trim(),expectedQuestion:String(body.expectedQuestion)}:{}),okText};
    acting.current=true;setBusy(true);setNotice('Отправляем и сверяем результат…');
    try{
      const latest=readClientBooking(await basePost<unknown>(`${path}/${action}`,body),id);
      if(!active())return;
      if(clientBookingReceipt(latest,pending)!=='pending'){b.setData(latest);confirmed(latest,pending,anchor);return;}
      await reconcile(pending,anchor,active);
    }catch(error){
      if(active())await reconcile(pending,anchor,active,error instanceof ApiError&&[400,422].includes(error.status));
    }finally{acting.current=false;if(active())setBusy(false);}
  };
  const retry=async()=>{
    if(acting.current)return;
    const anchor=document.activeElement,epoch=getSessionEpoch(),token=getToken();
    const active=()=>alive.current&&epoch===getSessionEpoch()&&token===getToken();
    acting.current=true;setBusy(true);
    try{
      if(intent){setNotice('Сверяем статус записи…');await reconcile(intent,anchor,active);}
      else{const current=await b.reload();if(active())focusAfter(current?'status':'retry',anchor);}
    }finally{acting.current=false;if(active())setBusy(false);}
  };
  const steps = ['new', 'expected', 'arrived', 'in_work', 'ready', 'closed'];
  const at = d.status === 'clarify' ? 0 : ['diagnostics', 'waiting_part', 'agreeing'].includes(d.status) ? 3 : d.status === 'invoiced' || d.status === 'disputed' ? 4 : steps.indexOf(d.status);
  return (
    <main>
      <Back to={!b.error&&!b.loading&&!isOpenBooking(d)?"orders/history":"orders"} label="Заявки" />
      <div>
        <h1>Ремонт на рембазе</h1>
        <div className="sub">«{d.center.name}» · {d.center.address}</div>
      </div>
      <div className="card hi">
        <div className="between"><b tabIndex={-1} ref={focusRefs.status}>№{d.number} · {d.needName}</b><span className={`pill ${TONE[d.status]}`}>{d.statusName}</span></div>
        {d.trailer&&<p className="note">Прицеп: {carName(d.trailer)} · {d.trailer.plate||'без номера'}</p>}
        <span className="note">{carName(d.vehicle)} · {d.vehicle?.plate ?? ''} · {fmtDay(d.whenDay)}{stoReplyClock(d,d.status==='expected')} · {d.arrival === 'tow' ? 'на эвакуаторе' : 'своим ходом'}</span>
        {at >= 0 && !['declined', 'cancelled'].includes(d.status) && (
          <ol className="tl">
            {['Запрос отправлен', 'Сервис ждёт вас', 'Машина в сервисе', 'Ремонт', 'Готова', 'Работы подтверждены'].map((n, i) => (
              <li key={n}><i className={i < at ? 'ok' : i === at ? 'now' : 'off'} /><b>{n}</b>{i === 3 && at === 3 && <small>{d.statusName}</small>}</li>
            ))}
          </ol>
        )}
        {d.status === 'declined' && <span className="note">Сервис не может: {d.declineReason}. <a href="#/services">Другие сервисы рядом →</a></span>}
      </div>
      <BookingHandoff handoff={d.handoff} customer/>
      {(notice||b.error||b.loading)&&<div className="card stack">
        {notice&&<p role="status">{notice}</p>}
        {b.error&&<p role="alert">Не удалось сверить запись. Ниже последние подтверждённые данные, действия недоступны.</p>}
        {b.loading&&!notice&&<p role="status">Сверяем текущую запись СТО…</p>}
        {(intent||b.error)&&<button type="button" className="btn ghost small" ref={focusRefs.retry} disabled={busy||b.loading}
          onClick={()=>void retry()}>Проверить запись без повтора</button>}
      </div>}
      {d.status === 'clarify' && (
        <div className="card">
          <b>Сервис уточняет: «{d.clarifyQ}»</b>
          <textarea className="field" value={answer} maxLength={500} disabled={!editable} onChange={(e) => setAnswer(e.target.value)} placeholder="Ответ сервису" />
          <span className="note">Ответ: {answer.length}/500 символов.</span>
          <button className="btn" disabled={!editable || typeof d.clarifyQ!=='string' || !d.clarifyQ.trim() || answer.trim().length < 2 || answer.length>500} onClick={()=>void act('answer',{text:answer,expectedQuestion:d.clarifyQ},'Ответ отправлен')}>Ответить</button>
        </div>
      )}
      {d.status==='new'&&d.clarifyQ&&d.clientAnswer&&<section className="card stack" aria-label="Уточнение записи">
        <b>Ответ передан, ждём подтверждения СТО</b><p>Вопрос: {d.clarifyQ}</p><p>Ваш ответ: {d.clientAnswer}</p>
      </section>}
      {d.status === 'expected' && d.center && <section className="card stack">
        <b>Сервис ждёт вас · {fmtDay(d.whenDay)}{stoReplyClock(d,true)}</b>
        <span className="note">Опаздываете или передумали — отмените запись, чтобы место отдали другим.</span>
        {destinationActions({lat:d.center.lat,lng:d.center.lng})
          ? <DestinationCard key={id} point={{lat:d.center.lat,lng:d.center.lng,name:d.center.name,address:d.center.address}} title="Маршрут к СТО"/>
          : <><p className="note">Точные координаты не указаны. Уточните въезд у СТО.</p>{d.center.address&&<button type="button" className="btn ghost" onClick={async()=>{try{await navigator.clipboard.writeText(d.center.address);}catch{window.prompt('Скопируйте адрес:',d.center.address);}}}>Скопировать адрес</button>}</>}
      </section>}
      {d.stoNightAgreementEnabled===true&&<StoNightAgreementPanel bookingId={id} party="customer" status={d.status}/>}
      {d.notes.length > 0 && (
        <div className="card">
          <span className="label">Заметки сервиса</span>
          {d.notes.map((n: any, i: number) => <div key={i} className="note" style={{ color: 'var(--fg)' }}>{fmtTime(n.at)} · {n.text}</div>)}
        </div>
      )}
      {d.status === 'ready' && <div className="banner col"><b>Машина готова</b><span className="note">Сделано: {d.works.join(', ')}. Сервис выставит счёт — сверите перечень.</span></div>}
      {d.status === 'invoiced' && (
        <div className="card hi">
          <b>Счёт за ремонт · сверьте работы</b>
          <dl className="kv">
            <dt>Что делали</dt><dd>{d.works.join(', ')}</dd>
            <dt>Работы</dt><dd>{rub(d.feeBaseAmount??d.amount)}</dd>
            {d.partsAmount > 0 && <><dt>Запчасти и материалы</dt><dd>{rub(d.partsAmount)}</dd></>}
            {d.clientFee > 0 && <><dt>Сервисный сбор TrakSOS ({d.clientFeePct}%, но не больше 5 000 ₽)</dt><dd>+ {rub(d.clientFee)}</dd></>}
            {d.discount > 0 && <><dt>Скидка по совету мастера</dt><dd>− {rub(d.discount)}</dd></>}
            <dt>{d.paymentStatus==='received'?'Сумма счёта (оплата подтверждена)':d.paymentStatus==='partial'?'Полная сумма счёта':'К оплате'}</dt><dd><b>{rub(d.toPay)}</b></dd>
          </dl>
          {d.paymentStatus === 'received' && <span className="note">Поступление оплаты подтверждено администратором.</span>}
          {d.paymentStatus === 'partial' && <span className="note">Часть оплаты получена; до полного расчёта выплата СТО не проводится.</span>}
          {d.paymentStatus === 'awaiting_payment' && <span className="note">Оплата ещё не подтверждена. Подтверждение выполненных работ не является подтверждением оплаты. Не переводите деньги на непроверенные реквизиты.</span>}
          {mode === '' && (
            <div className="grid2">
              <button className="btn" ref={focusRefs.choices} disabled={!editable} onClick={()=>showMode('agree','agree')}>Всё верно</button>
              <button className="btn ghost" disabled={!editable} onClick={()=>showMode('dispute','dispute')}>Не согласен</button>
            </div>
          )}
          {mode === 'agree' && (
            <div className="stack">
              <b className="label" ref={focusRefs.agree} tabIndex={-1}>Оцените сервис · необязательно</b>
              <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} из 5`} aria-pressed={stars >= n} disabled={busy||!!intent} onClick={() => setStars(n)}>★</button>)}</div>
              <textarea className="field" value={text} maxLength={1000} disabled={busy||!!intent||!stars} onChange={(e) => setText(e.target.value)} placeholder="Что понравилось или нет — по желанию" />
              <span className="note">Отзыв сохраняется вместе с оценкой. Для отзыва выберите звёзды. {text.length}/1000 символов.</span>
              <button className="btn" disabled={!editable||text.length>1000} onClick={() => act('confirm', { agree: true, stars:stars||undefined, text: stars?text||undefined:undefined }, 'Спасибо — работы подтверждены')}>Подтвердить работы</button>
              <button type="button" className="btn ghost" disabled={busy||!!intent} onClick={()=>showMode('','choices')}>Назад к сверке</button>
              <button type="button" className="btn ghost" disabled={busy||!!intent} onClick={()=>showMode('dispute','dispute')}>Не согласен</button>
            </div>
          )}
          {mode === 'dispute' && (
            <div className="stack">
              <textarea className="field" value={disputeText} maxLength={1000} ref={focusRefs.dispute} aria-label="Причина возражения по счёту" disabled={busy||!!intent} onChange={(e) => setDisputeText(e.target.value)} placeholder="Что не так: каких работ не было, что сделали без согласования" />
              <span className="note">Причина спора: от 5 до 1000 символов ({disputeText.length}/1000).</span>
              <button className="btn bad" disabled={!editable || disputeText.trim().length < 5 || disputeText.length>1000} onClick={() => act('confirm', { agree: false, why: disputeText.trim() }, 'Спор открыт, модератор свяжется с обеими сторонами')}>Открыть спор</button>
              <button type="button" className="btn ghost" disabled={busy||!!intent} onClick={()=>showMode('','choices')}>Назад</button>
            </div>
          )}
        </div>
      )}
      {d.status === 'closed' && <div className="banner col" ref={focusRefs.receipt} tabIndex={-1}><b>Работы подтверждены</b>
        <span className="note">{d.works.join(', ')} · итого {rub(d.toPay)}{d.clientFee > 0 ? ` (в том числе сервисный сбор ${rub(d.clientFee)})` : ''}{d.reviewStars ? ` · ваша оценка ${'★'.repeat(d.reviewStars)}` : ''}. Ремонт записан в историю машины.</span>
        {d.paymentStatus === 'awaiting_payment' && <span className="note">Платёж ожидает подтверждения в TrakSOS. Принятие работ не подтверждает получение денежных средств.</span>}
        {d.paymentStatus === 'received' && <span className="note">Поступление оплаты зафиксировано в учёте.</span>}
        {d.paymentStatus === 'partial' && <span className="note">Часть оплаты получена. Подтверждение выполненных работ не означает полного расчёта.</span>}
      </div>}
      {d.status === 'disputed' && <div className="banner warn col" ref={focusRefs.receipt} tabIndex={-1}><b>Спор по работам</b><span className="note">Модератор свяжется с вами и с сервисом. Ответ придёт в «Поддержку».</span></div>}
      {['new', 'clarify', 'expected'].includes(d.status) && (
        cancelOpen ? <section className="card stack" role="group" aria-label="Подтверждение отмены записи">
          <b ref={focusRefs.cancel} tabIndex={-1}>Отменить запись в «{d.center.name}»?</b>
          <p>{fmtDay(d.whenDay)}{stoReplyClock(d,true)}</p>
          <button type="button" className="btn ghost" disabled={busy||!!intent} onClick={()=>{setCancelOpen(false);focusAfter('cancelTrigger');}}>Оставить запись</button>
          <button type="button" className="btn bad" disabled={!editable} onClick={()=>void act('cancel',{},'Запись отменена')}>Да, отменить</button>
        </section> : <button className="btn ghost" ref={focusRefs.cancelTrigger} disabled={!editable} onClick={()=>{setCancelOpen(true);focusAfter('cancel');}}>Отменить запись</button>
      )}
    </main>
  );
}

/** Terminal STO bookings are history, even if a previous screenshot called them "ready". */
export const isOpenBooking = (b: { status: string }) =>
  !['closed', 'declined', 'cancelled'].includes(b.status);

function bookingListTime(b:{status:string;whenTime?:unknown;whenTimeInvalid?:boolean;acceptTime?:unknown;acceptTimeInvalid?:boolean}):string{
  const desired=validStoClock(b.whenTime)&&!b.whenTimeInvalid?b.whenTime:null;
  const agreed=validStoClock(b.acceptTime)&&!b.acceptTimeInvalid?b.acceptTime:null;
  if(b.status==='new'||b.status==='clarify')return desired?'Желаемое время: '+desired:'Желаемое время уточняется';
  if(b.status==='cancelled'||b.status==='declined')return agreed?'Ранее согласованное время: '+agreed:desired?'Желаемое время (не подтверждено): '+desired:'Время не подтверждено';
  return agreed?'Согласованное время: '+agreed:'Согласованное время уточняется';
}
/** Pure list, reused when the parent already owns the bookings query and counter. */
export function BookingList({ rows }: { rows: any[] }) {
  if (!rows.length) return null;
  return (
    <div className="rows">
      {rows.map((b: any) => (
        <a key={b.id} href={`#/booking/${b.id}`} className="list-item">
          <div className="stack" style={{ gap: 2 }}>
            <b>Рембаза «{b.center.name}» · {b.needName}{Number.isSafeInteger(b.number)&&b.number>0?' · №'+b.number:''}</b>
            <span className="note">{fmtDay(b.whenDay,true)} · {carName(b.vehicle)} {b.vehicle?.plate ?? ''}</span>
            <span className="note">{bookingListTime(b)}</span>
          </div>
          <span className={`pill ${TONE[b.status]}`}>{b.statusName}</span>
        </a>
      ))}
    </div>
  );
}

/** Legacy independent listing for embedded history views. */
export function BookingRows({ live }: { live: boolean }) {
  const { me } = useMe();
  return <BookingRowsPanel key={(me?.id ?? 'guest')+':'+live} live={live} />;
}
function BookingRowsPanel({ live }: { live: boolean }) {
  const l = useBaseLoad(() => get('/api/bookings'), [], isBookingEvent);
  if (!l.data) return <StationLoading error={l.error} reload={l.reload} />;
  return <BookingList rows={l.data.filter((b: any) => live === isOpenBooking(b))} />;
}

/** Мастер на месте: «на месте не исправить — советую сервис» */
export function RecommendService({ order, onDone }: { order: any; onDone: (o: any) => void }) {
  const { me } = useMe();
  return <RecommendServicePanel key={(me?.id ?? 'guest')+':'+order?.id} order={order} onDone={onDone} />;
}
function RecommendServicePanel({ order, onDone }: { order: any; onDone: (o: any) => void }) {
  const [open, setOpen] = useState(false);
  const list = useBaseLoad(() => (open ? get(`/api/services${order.lat ? `?lat=${order.lat}&lng=${order.lng}` : ''}`) : Promise.resolve(null)), [open]);
  const { busy, run } = useAction();
  if (order.recommendedCenter) return <span className="note">Вы посоветовали сервис «{order.recommendedCenter.name}». Клиенту там скидка, вам — бонус после ремонта.</span>;
  if (!open) return <button className="btn ghost" onClick={() => setOpen(true)}>На месте не исправить — посоветовать сервис</button>;
  return (
    <div className="card">
      <b>Посоветовать сервис-партнёр</b>
      <span className="note">Клиенту — скидка в сервисе, вам — бонус, когда сервис отметит «Машина готова». Из комиссии TrakSOS.</span>
      {!list.data ? <StationLoading error={list.error} reload={list.reload} /> : !list.data.length ? <span className="note">Рядом пока нет сервисов-партнёров.</span> : list.data.slice(0, 6).map((c: any) => (
        <button key={c.id} className="linkrow" disabled={busy} onClick={async () => { const r = await run(() => post(`/api/orders/${order.id}/recommend-service`, { centerId: c.id }), 'Клиенту отправлено'); if (r) onDone(r); }}>
          <span><b>{c.name}</b><small>{c.address}{c.distanceKm != null ? ` · ${c.distanceKm} км` : ''}{c.rating ? ` · ★ ${c.rating.toFixed(1)}` : ''}</small></span><span aria-hidden="true">›</span>
        </button>
      ))}
      <button className="btn ghost small" onClick={() => setOpen(false)}>Назад</button>
    </div>
  );
}

/** Separate human evidence review for station coordinates. Ordinary approval
 * grants business access, never claims a real location for the public map. */
function ServiceLocationReview({center,onDone}:{center:any;onDone:()=>void}){
  const [kind,setKind]=useState<'official_registry'|'site_visit'|'verified_document'>('official_registry');
  const [reference,setReference]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const {busy,run}=useAction();
  if(center.verification!=='approved')return null;
  if(center.public_map_location_verified_at)return <div className="note">
    Местоположение отдельно проверено модератором. Появление публичной точки зависит
    также от добровольного согласия СТО и актуального подтверждения услуг.
  </div>;
  return <details className="card flat">
    <summary><b>Отдельно проверить адрес и координаты для публичной карты</b></summary>
    <div className="stack" style={{marginTop:12}}>
      <span className="note">Одобрение организации не подтверждает GPS.
        Проверьте адрес по независимому достоверному источнику; без доказательства
        жёлтая точка не публикуется. Не используйте GPS мобильных мастеров.</span>
      <div className="note">Заявленный адрес: <b>{center.address||'не указан'}</b>.
        Координаты: {center.lat ?? '—'}, {center.lng ?? '—'}.</div>
      <label className="stack">Основание проверки
        <select className="field" value={kind} onChange={e=>setKind(
          e.target.value as typeof kind)}>
          <option value="official_registry">Независимый официальный реестр</option>
          <option value="site_visit">Подтверждённый осмотр места</option>
          <option value="verified_document">Проверенный документ с адресом</option>
        </select>
      </label>
      <label className="stack">Ссылка / идентификатор проверенного документа или акта
        <input className="field" value={reference} maxLength={500}
          placeholder="Реальное основание проверки (не менее 8 символов)"
          onChange={e=>setReference(e.target.value)}/>
      </label>
      <label className="row" style={{alignItems:'flex-start'}}>
        <input type="checkbox" checked={confirmed}
          onChange={e=>setConfirmed(e.target.checked)}/>
        <span>Я лично сверил фактический стационарный адрес и координаты
          именно этой СТО по указанному источнику.</span>
      </label>
      <button className="btn" type="button"
        disabled={busy||center.paused||reference.trim().length<8||!confirmed}
        onClick={async()=>{
          if(await run(()=>post(`/api/admin/services/${center.id}/verify-location`,{
            kind,reference:reference.trim(),confirmed:true
          }),'Проверка стационарного адреса записана в журнал')){
            setReference('');setConfirmed(false);onDone();
          }
        }}>Подтвердить проверенное местоположение</button>
    </div>
  </details>;
}

/** Модерация: проверка рембаз */
export function AdminServices() {
  const { me } = useMe();
  return <AdminServicesPanel key={me?.id ?? 'guest'} />;
}
function AdminServicesPanel() {
  const l = useBaseLoad(() => get('/api/admin/services'), []);
  const { busy, run } = useAction();
  if (!l.data) return <StationLoading error={l.error} reload={l.reload} />;
  if (!l.data.length) return <div className="empty">Рембаз пока нет</div>;
  return (
    <div className="stack">
      <details className="card"><summary><b>Выплаты рембазам</b></summary><div style={{ marginTop: 8 }}><AdminServicePayouts /></div></details>
      {l.data.map((c: any) => (
        <div key={c.id} className="card">
          <div className="between"><b>{c.name}</b><span className={`pill ${c.verification === 'approved' ? 'good' : c.verification === 'rejected' ? 'bad' : 'warn'}`}>{c.verification === 'approved' ? 'проверен' : c.verification === 'rejected' ? 'отказ' : 'ждёт проверки'}</span></div>
          <span className="note">{c.address} · ИНН {c.inn ?? '—'} · {c.phone}</span>
          <span className="note">Принимают: {c.accepts.map((a: string) => ACCEPTS[a]?.[0]).join(', ')} · условия: {c.conditions.map((x: string) => CONDITIONS[x]).join(', ') || '—'}</span>
          {c.verification !== 'approved' && <div className="grid2">
            <button className="btn small" disabled={busy} onClick={async () => { if (await run(() => post(`/api/admin/services/${c.id}/verify`, { decision: 'approved' }), 'СТО одобрена для работы; координаты проверяются отдельно')) l.reload(); }}>Одобрить</button>
            <button className="btn ghost small" disabled={busy} onClick={async () => { if (await run(() => post(`/api/admin/services/${c.id}/verify`, { decision: 'rejected' }), 'Отказ отправлен')) l.reload(); }}>Отказать</button>
          </div>}
          <ServiceLocationReview center={c} onDone={l.reload} />
        </div>
      ))}
    </div>
  );
}

// Финансы рембазы ---------------------------------------------------------------

const MSTATE: Record<string, [string, string]> = {
  awaiting: ['ждёт сверки клиента', ''], unpaid: ['ожидаем оплату', 'warn'],
  to_pay: ['к выплате', 'warn'], paid: ['выплачено', 'good'], disputed: ['спор у модератора', 'bad'],
};
const monthName = (m: string) => { const [y, mm] = m.split('-').map(Number); return new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };

/** Финансы рембазы: сверху — сколько придёт и когда, ниже — по месяцам, потом — каждый счёт со своей разбивкой. */
export function BaseMoney() {
  const { me } = useMe();
  return <BaseMoneyPanel key={(me?.id ?? 'guest')+':'+[...(me?.roles??[])].sort().join(',')} />;
}
function BaseMoneyPanel() {
  // Each cursor identifies a separate private server snapshot; never merge
  // invoices from different reads or compute financial totals in the browser.
  const [trail,setTrail]=useState<(string|null)[]>([null]);
  const before=trail[trail.length-1];
  const m = useBaseLoad(() => baseGet('/api/base/money'+(before?'?before='+encodeURIComponent(before):'')), [before],
    e=>isBookingEvent(e)||e.type==='connection_restored');
  const pts = useBaseLoad(() => baseGet('/api/me/referral'), [], (e) => e.type === 'points');
  const [filter, setFilter] = useState<'all' | 'to_pay' | 'unpaid' | 'awaiting' | 'paid' | 'disputed'>('all');
  const first=()=>setTrail([null]);
  const previous=()=>setTrail(old=>old===trail&&old.length>1?old.slice(0,-1):old);
  if (!m.data) return <main><StationLoading error={m.error} reload={m.reload} />
    {trail.length>1&&<div className="row"><button type="button" className="btn ghost small" onClick={previous}>Предыдущая страница</button>
      <button type="button" className="btn ghost small" onClick={first}>К первым счетам</button></div>}
  </main>;
  const { summary: s, months, items, rule } = m.data;
  const paged=Number.isSafeInteger(m.data.totalCount)&&m.data.totalCount>=items.length&&typeof m.data.hasMore==='boolean';
  const nextCursor=paged&&m.data.hasMore&&typeof m.data.nextBefore==='string'&&m.data.nextBefore&&
    !trail.includes(m.data.nextBefore)?m.data.nextBefore:null;
  const next=()=>{if(nextCursor)setTrail(old=>old===trail?[...old,nextCursor]:old);};
  const shown = items.filter((x: any) => filter === 'all' || x.state === filter);
  return (
    <main>
      <div>
        <h1>Финансы</h1>
        <div className="sub">Каждый счёт — с работами, комиссией и выплатой. Непонятно — задайте вопрос по счёту.</div>
        {!paged&&<p className="note" role="status">Полнота финансовой истории не подтверждена текущей версией сервера.</p>}
      </div>

      <div className="card">
        <div className="sum total"><span>К выплате</span><span>{rub(s.toPay)}</span></div>
        <div className="sum"><span>Ждёт сверки клиента</span><span>{rub(s.awaiting)}</span></div>
        {s.unpaid > 0 && <div className="sum"><span>Клиент подтвердил работы, оплата ещё не поступила</span><span>{rub(s.unpaid)}</span></div>}
        {s.disputed > 0 && <div className="sum"><span>В споре</span><span>{rub(s.disputed)}</span></div>}
        <div className="sum"><span>Уже выплачено</span><span>{rub(s.paid)}</span></div>
        <span className="note">Выплата возможна после подтверждения клиентом работ и поступления денег. Платёж проверяет TrakSOS по банковским/кассовым документам. Отчёт агента и акт — раз в месяц.</span>
      </div>

      <details className="card">
        <summary><b>Комиссия и баллы</b></summary>
        <div className="stack" style={{ marginTop: 8, gap: 6 }}>
          <span className="note">Комиссия TrakSOS — {rule.pct}% с работ по клиентам TrakSOS, но не больше {rub(rule.max)} за один счёт. Клиенту по совету мастера — скидка {rule.referralPct}% из комиссии, ваша выручка не меняется.</span>
          <span className="note">{FEE_PURPOSE}</span>
          {pts.data && <div className="between"><span>Баллы за приглашения: <b>{Math.round(pts.data.balance / 100).toLocaleString('ru-RU')}</b>{s.points ? ` · уже погашено ${rub(s.points)}` : ''}</span><a href="#/invite" className="note">Пригласить →</a></div>}
          {pts.error ? <div className="note" role="alert">
            Не удалось проверить действующий лимит списания баллов.
            <button type="button" className="btn ghost small" onClick={pts.reload}>Повторить проверку баллов</button>
          </div> : pts.data?.rules?.spendCapPct != null
            ? <span className="note">Баллами можно погасить до {pts.data.rules.spendCapPct}% комиссии — галочкой при выставлении счёта.</span>
            : <span className="note">Доступный лимит баллов станет известен после загрузки условий.</span>}
        </div>
      </details>

      {months.length > 0 && <details className="card">
        <summary><b>По месяцам</b></summary>
        {paged&&<span className="note">По московскому времени. {m.data.undatedCount>0?`Без даты в разбивке: ${m.data.undatedCount} сч.`:""}</span>}
        <div className="stack" style={{ marginTop: 8 }}>
          {months.map((x: any) => (
            <details key={x.month} className="card flat" style={{ gap: 4 }}>
              <summary className="between" style={{ cursor: 'pointer' }}><span style={{ textTransform: 'capitalize' }}>{monthName(x.month)} · {x.count} сч.</span><b>{rub(x.payout)}</b></summary>
              <div className="sum"><span>Работы по счетам</span><span>{rub(x.amount)}</span></div>
              {x.discount > 0 && <div className="sum"><span>Скидки клиентам (из комиссии)</span><span>{rub(x.discount)}</span></div>}
              <div className="sum"><span>Комиссия TrakSOS</span><span>−{rub(x.commission)}</span></div>
              {x.points > 0 && <div className="sum"><span>Комиссии погашено баллами</span><span>{rub(x.points)}</span></div>}
              <div className="sum total"><span>Вам</span><span>{rub(x.payout)}</span></div>
            </details>
          ))}
        </div>
      </details>}

      <span className="label">Счета</span>
      {paged&&<p className="note" role="status">Всего счетов: {m.data.totalCount} · страница {trail.length} · на странице: {items.length}. Фильтр применяется к текущей странице.</p>}
      <div className="scroll-x">
        {([['all', 'Все'], ['to_pay', 'К выплате'], ['unpaid', 'Ждут оплаты'], ['awaiting', 'Ждут сверки'], ['paid', 'Выплачено'], ['disputed', 'Споры']] as const).map(([k, n]) =>
          <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{n}</button>)}
      </div>
      {!shown.length ? <div className="empty">{items.length ? 'На этой странице нет счетов с выбранным статусом' : paged&&m.data.totalCount===0 ? 'Счетов пока нет — появятся после «Выставить счёт»' : 'На этой странице счетов нет'}</div> : (
        <div className="stack">
          {shown.map((x: any) => (
            <details key={x.id} className="card" style={{ gap: 6 }}>
              <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
                <div className="between"><b>Счёт №{x.number}</b><b>{rub(x.payout)}</b></div>
                <div className="between" style={{ marginTop: 4 }}>
                  <span className="note">{x.client}{x.vehicle ? ` · ${carName(x.vehicle)}` : ''} · {fmtDay(x.closedAt ?? x.invoicedAt)}</span>
                  <span className={`pill ${MSTATE[x.state][1]}`}>{MSTATE[x.state][0]}</span>
                </div>
              </summary>
              <div className="stack" style={{ gap: 2, marginTop: 6 }}>
                <span className="note">Работы: {x.works.join(', ') || '—'}</span>
                <div className="sum"><span>Сумма работ</span><span>{rub(x.amount)}</span></div>
                {x.discount > 0 && <div className="sum"><span>Скидка клиенту по совету мастера</span><span>из комиссии</span></div>}
                <div className="sum"><span>Комиссия TrakSOS</span><span>−{rub(x.commissionFull)}</span></div>
                {x.points > 0 && <div className="sum"><span>…из них погашено баллами</span><span>+{rub(x.points)}</span></div>}
                <div className="sum total"><span>Вам</span><span>{rub(x.payout)}</span></div>
                {x.state === 'unpaid' && <span className="note">Клиент подтвердил работы. Выплата ожидает поступления оплаты.</span>}
                {x.paidOutAt && <span className="note">Выплачено {fmtDay(x.paidOutAt)}</span>}
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  <a className="btn ghost small" href={baseRouteHref(`base/car/${x.id}`)}>Открыть счёт</a>
                  <a className="btn ghost small" href="#/support/new">Вопрос по счёту</a>
                </div>
              </div>
            </details>
          ))}
        </div>
      )}
      {(trail.length>1||nextCursor)&&<div className="row" aria-label="Страницы счетов">
        {trail.length>1&&<><button type="button" className="btn ghost small" onClick={previous}>Предыдущая страница</button>
          <button type="button" className="btn ghost small" onClick={first}>К первым счетам</button></>}
        {nextCursor&&<button type="button" className="btn ghost small" onClick={next}>Более ранние счета</button>}
      </div>}
      {paged&&m.data.hasMore&&!nextCursor&&<p className="note" role="alert">Не удалось открыть следующую страницу. <button className="btn ghost small" type="button" onClick={m.reload}>Обновить счета</button></p>}
    </main>
  );
}

/** Админ: подтверждённые клиентами счета рембаз — отметить выплату */
export function AdminServicePayouts() {
  const { me } = useMe();
  return <AdminServicePayoutsPanel key={(me?.id ?? 'guest')+':'+[...(me?.roles ?? [])].sort().join(',')} />;
}
function AdminServicePayoutsPanel() {
  const l = useBaseLoad(() => get('/api/admin/service-payouts'), []);
  if (l.error||!l.data) return <StationLoading error={l.error} reload={l.reload} />;
  if (!l.data.length) return <div className="stack"><span className="note">В этом списке нет счетов к сверке.</span><a className="btn ghost small" href="#/admin/section/serviceFinance">Счета и выплаты СТО</a></div>;
  return (
    <div className="stack">
      {l.data.map((b: any) => (
        <div key={b.id} className="card" style={{ gap: 6 }}>
          <div className="between"><b>{b.center_name} · счёт №{b.number}</b><b>{rub(b.payout)}</b></div>
          <span className="note">Работы {rub(b.amount)} − комиссия {rub(b.commission)} · ИНН {b.inn ?? '—'} · подтверждён {fmtDay(b.closed_at)}</span>
          <a className="btn ghost small" href="#/admin/section/serviceFinance">Проверить счёт и выплату в реестре</a>
          <span className="note">Этот список не подтверждает готовность к выплате. Сверяйте поступления и реквизиты в реестре.</span>
        </div>
      ))}
    </div>
  );
}
