// Живой поиск исполнителя: радар, счётчики, отклики появляются по одному.
// Один список — разные сортировки: «Рекомендуем / Дешевле / Быстрее / Ближе».

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { get, post, rub, onEvent, getToken, getSessionEpoch, ApiError } from '../api.ts';
import { offerReviewPriceLabel, offerCardActions, offerConflictRequiresReadback, offerReadbackMatches } from './offerFormPolicy20261211.ts';
import { useAction, useToast } from '../ui.tsx';
import { RoadsideMap } from './roadsideMap.tsx';

const SORTS = [
  { id: 'recommended', name: 'Рекомендуем' },
  { id: 'price', name: 'Дешевле' },
  { id: 'eta', name: 'Быстрее' },
  { id: 'distance', name: 'Ближе' },
] as const;

const PHRASES = [
  'Ищем свободных мастеров рядом',
  'Отправили заявку тем, кто знает вашу марку',
  'Мастера смотрят заявку',
  'Сравниваем рейтинг и расстояние',
];
const CONSULT_PHRASES = ['Ищем мастеров на связи', 'Сначала — тем, кто хорошо знает вашу марку', 'Мастера смотрят заявку'];
const TOW_PHRASES = ['Ищем эвакуаторы рядом', 'Эвакуаторщики смотрят заявку', 'Считаем подачу: сборы + дорога'];

type OfferReview = { id:string; name:string; price:number; hourPrice:number|null; etaMinutes:number };
function reviewOf(offer:any):OfferReview|null {
  if(!offer || offer.status!=='active'||typeof offer.id!=='string'||
    !Number.isSafeInteger(offer.price)||offer.price<0||!Number.isSafeInteger(offer.eta_minutes)||offer.eta_minutes<0||
    (offer.hour_price!=null&&(!Number.isSafeInteger(offer.hour_price)||offer.hour_price<0)))return null;
  return {id:offer.id,name:offer.name??'Исполнитель',price:offer.price,
    hourPrice:offer.hour_price??null,etaMinutes:offer.eta_minutes};
}
const sameTerms=(a:OfferReview,b:OfferReview)=>
  a.id===b.id&&a.price===b.price&&a.hourPrice===b.hourPrice&&a.etaMinutes===b.etaMinutes;

type SearchProps = { d: any; onChosen: () => void; collapsed?: boolean; onCollapsedChange?: (value:boolean)=>void };
export function Search(props: SearchProps) {
  const token = getToken();
  return <SearchForSession key={JSON.stringify([props.d.id, token])} {...props} sessionToken={token} />;
}
function SearchForSession({ d, onChosen, collapsed=false, onCollapsedChange, sessionToken }: SearchProps & { sessionToken: string | null }) {
  const desktopClient=d.you==='client'&&!!onCollapsedChange;
  const detailId=useId();
  const toast = useToast();
  const { busy, run } = useAction();
  // Приоритет из формы вызова: «Ближе / Дешевле / Быстрее» — сразу сортирует отклики
  const [sort, setSort] = useState<(typeof SORTS)[number]['id']>(() => {
    if (d.service === 'consult') return 'recommended';
    try { return ({ near: 'distance', cheap: 'price', fast: 'eta' } as Record<string, (typeof SORTS)[number]['id']>)[localStorage.getItem('traksos.prio') ?? ''] ?? 'recommended'; } catch { return 'recommended'; }
  });
  // Three refresh sources (initial, websocket and polling) used to compete:
  // a late answer for another order/sort could overwrite newer proposals.
  // Keep only responses belonging to the CURRENT order and latest request.
  const key = d.id + ':' + sort;
  const [response, setResponse] = useState<{key: string; value: any} | null>(null);
  const [requestError, setRequestError] = useState<{key: string; message: string} | null>(null);
  const seen = useRef(new Set<string>());
  const confirmedOffers = useRef(new Set<string>());
  const restoreOfferFocus = useRef(false);
  const [unavailable, setUnavailable] = useState(0);
  const [online, setOnline] = useState(()=>navigator.onLine);
  const choosingRef = useRef(false);
  const refreshRef = useRef<() => void>(() => {});
  const alive = useRef(false);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const currentSession = () => alive.current && getToken() === sessionToken;
  const requestPending = useRef(true);
  const [verifying, setVerifying] = useState(true);
  const searchFrame = useRef<HTMLDivElement>(null);
  const data = response?.key === key ? response.value : null;
  const loadError = requestError?.key === key ? requestError.message : null;
  useEffect(() => { seen.current.clear(); choosingRef.current = false; }, [d.id]);
  useEffect(() => {
    let active = true;
    let generation = 0;
    confirmedOffers.current.clear();
    setUnavailable(0);
    const focusedOffer = () => {
      const focused=document.activeElement?.closest<HTMLElement>('[data-search-offer]');
      return focused&&searchFrame.current?.contains(focused)?focused.dataset.searchOffer:null;
    };
    const offline = () => {
      generation++;
      requestPending.current = false;
      setVerifying(false);
      setOnline(false);
    };
    const load = (discard = false) => {
      if (!currentSession()) return;
      if (!navigator.onLine) { offline(); return; }
      setOnline(true);
      const current = ++generation;
      requestPending.current = true;
      setVerifying(true);
      if (discard) {
        if(focusedOffer())restoreOfferFocus.current=true;
        setResponse(null); setRequestError(null);
      }
      void get('/api/orders/' + d.id + '/offers?sort=' + sort)
        .then(value => {
          if (!active || current !== generation || !currentSession() || !navigator.onLine) return;
          const ids=new Set<string>(Array.isArray((value as any)?.offers)?(value as any).offers.map((offer:any)=>offer?.id):[]);
          const focusedId=focusedOffer();
          if(focusedId&&!ids.has(focusedId))restoreOfferFocus.current=true;
          if([...confirmedOffers.current].some(id=>!ids.has(id)))setUnavailable(revision=>revision+1);
          confirmedOffers.current=ids;
          requestPending.current = false;
          setVerifying(false);
          setResponse({key, value});
          setRequestError(null);
        })
        .catch(e => {
          if (!active || current !== generation || !currentSession()) return;
          requestPending.current = false;
          setVerifying(false);
          // An unsuccessful refresh is NOT evidence that earlier offers are
          // still available. Hide the obsolete cards until a genuine 200.
          if(focusedOffer())restoreOfferFocus.current=true;
          setResponse(null);
          setRequestError({key, message: e instanceof Error ? e.message : 'Нет связи с сервером'});
        });
    };
    refreshRef.current = load;
    load();
    const recover = () => load(true);
    const visible = () => { if (document.visibilityState === 'visible') recover(); };
    const stop = onEvent(e => {
      if (e.type === 'connection_restored') recover();
      else if (e.orderId === d.id && e.type === 'order') load();
    });
    window.addEventListener('online', recover);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    // A slow GET can take up to 12 seconds. The 10-second timer must not
    // continually invalidate a still-pending read. Explicit order and
    // reconnect events still supersede obsolete availability immediately.
    const interval = window.setInterval(() => {
      if (navigator.onLine && !requestPending.current) load();
    }, 10_000);
    return () => {
      active = false;
      generation++;
      stop();
      window.removeEventListener('online', recover);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
      window.clearInterval(interval);
      if (refreshRef.current === load) refreshRef.current = () => {};
    };
  }, [d.id, sort, key]);

  useEffect(()=>{
    if(!unavailable)return;
    const timeout=window.setTimeout(()=>setUnavailable(0),6500);
    return ()=>window.clearTimeout(timeout);
  },[unavailable]);
  const offers: any[] = data?.offers ?? [];
  const isTow = d.service === 'tow';
  const phrases = isTow ? TOW_PHRASES : d.service === 'consult' ? CONSULT_PHRASES : PHRASES;
  const phrase = usePhrase(phrases, !!loadError || offers.length > 0);
  // The offers response owns the current deadline. Do not resurrect a
  // cleared deadline from the older order card or show an invalid countdown.
  const deadline = data?.autoPick === true && typeof data.until === 'string'
    && Number.isFinite(Date.parse(data.until)) && online ? data.until : null;
  const left = useLeft(deadline);
  const lim = data?.limits ?? d.limits;
  const [review,setReview]=useState<OfferReview|null>(null);
  const [reviewError,setReviewError]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement|null>(null);
  const heading=useRef<HTMLElement>(null);
  const reviewOpen=review!==null;
  const latest=review?reviewOf(offers.find(offer=>offer.id===review.id)):null;
  const unchanged=!!(review&&latest&&sameTerms(review,latest));
  const cannotConfirm=!online||busy||verifying||!!loadError||!unchanged||left===0;
  useLayoutEffect(()=>{
    if(!restoreOfferFocus.current)return;
    restoreOfferFocus.current=false;
    if(document.activeElement===document.body&&currentSession()){
      heading.current?.focus({preventScroll:true});
      heading.current?.scrollIntoView({block:'nearest'});
    }
  },[response,requestError,verifying]);
  useLayoutEffect(()=>{
    const node=dialog.current;
    if(!reviewOpen||!node)return;
    const opener=trigger.current;
    node.showModal();
    node.querySelector('button')?.focus();
    const back=(event:Event)=>{
      event.preventDefault();
      if(!choosingRef.current)setReview(null);
    };
    window.addEventListener('traksos-native-back',back);
    return ()=>{
      window.removeEventListener('traksos-native-back',back);
      if(node.open)node.close();
      if(currentSession()){
        if(opener?.isConnected&&!opener.disabled)opener.focus({preventScroll:true});
        else heading.current?.focus({preventScroll:true});
      }
    };
  },[reviewOpen]);

  async function choose(snapshot: OfferReview) {
    if (!navigator.onLine || !currentSession() || choosingRef.current || requestPending.current || cannotConfirm || !latest || !sameTerms(snapshot,latest)) return;
    choosingRef.current = true;
    setReviewError('');
    const {id,price,hourPrice,etaMinutes}=snapshot;
    try {
      const r = await run(async () => {
        try {
          const result = await post(`/api/orders/${d.id}/offers/${id}/choose`,{reviewed:{price,hourPrice,etaMinutes}});
          return currentSession() ? result : undefined;
        } catch (error) {
          if (currentSession()) {
            setReviewError(error instanceof Error ? error.message : 'Выбор не подтверждён');
            throw error;
          }
          return undefined;
        }
      }, null);
      if (!currentSession()) return;
      if (r) { setReview(null); toast('Исполнитель выбран'); onChosen(); }
      else refreshRef.current(); // the offer could have expired remotely
    } finally { choosingRef.current = false; }
  }

  return (
    <div data-order-search className={'stack'+(desktopClient?' pc-client-search':'')} style={{ gap: 14 }}>
      {d.service !== 'consult' && <RoadsideMap
        point={Number.isFinite(d.lat)&&Number.isFinite(d.lng)?{lat:d.lat,lng:d.lng}:null}
        address={d.address} synthetic={String(d.id).startsWith('demo-')} />}
      {desktopClient&&<div className="pc-client-search-head">
        <div>
          <b>Поиск исполнителя</b>
          {collapsed&&<span role="status">{!online?'Нет связи — отклики не проверены':loadError?'Не удалось обновить отклики'
            : verifying?'Проверяем актуальность откликов…'
            : offers.length?`${offers.length} ${plural(offers.length,'отклик','отклика','откликов')}`:'Пока без откликов'}
            {!loadError&&left===0?' · Ждём подтверждения сервера':''}</span>}
        </div>
        <button type="button" className="pc-client-search-toggle" aria-expanded={!collapsed}
          aria-controls={detailId} onClick={()=>onCollapsedChange?.(!collapsed)}>
          {collapsed?'Раскрыть поиск':'Свернуть поиск'}
        </button>
      </div>}
      <div ref={searchFrame} id={detailId} className="pc-client-search-frame" data-collapsed={desktopClient&&collapsed?'yes':undefined}>
       <div className="pc-client-search-content">
      <div className="card search-card">
        <Radar dots={Math.min(d.search?.candidates ?? 0, 8)} hits={online?offers.length:0} />
        {online&&loadError && <div className="and19-search-error" role="alert">Не удалось получить свежие отклики. <button type="button" onClick={() => refreshRef.current()}>Повторить</button><small>{loadError}</small></div>}
        <div className="stack" style={{ gap: 4, textAlign: 'center' }}>
          <b className="search-title" tabIndex={-1} ref={heading}>{!online ? 'Отклики не проверены' : loadError ? 'Нет подтверждённых актуальных откликов' : offers.length ? `${offers.length} ${plural(offers.length, 'отклик', 'отклика', 'откликов')}` : phrase}</b>
          <span className="note">
            {!online ? 'Показанные цены и доступность могут измениться.' : loadError ? 'Повторите загрузку, чтобы увидеть актуальные предложения.'
              : offers.length
              ? (left === 0 ? 'Время автоматического выбора истекло — ожидаем подтверждения сервера.'
                : left != null ? `Выберите сами — или через ${mmss(left)} назначим лучшего`
                : 'Выберите исполнителя — остальным сообщим сами')
              : d.search?.candidates ? `Заявку видят ${d.search.candidates} ${plural(d.search.candidates, d.service === 'tow' ? 'эвакуаторщик' : 'мастер', d.service === 'tow' ? 'эвакуаторщика' : 'мастера', d.service === 'tow' ? 'эвакуаторщиков' : 'мастеров')}${d.service === 'consult' ? ' на связи' : ' рядом'} — ждём, кто откликнется` : 'Звоним ближайшим'}
          </span>
        </div>
        <span className="note and19-radar-note">Радар — анимация ожидания, не карта перемещения мастеров. Количество откликов обновляется сервером.</span>
        {d.searchStage && !loadError && <div className="note" role="status">
          Ищем исполнителей: этап {d.searchStage.wave} из {d.searchStage.waves}.
          Приглашаем только тех, для кого дорожное время подачи подтверждено маршрутизатором
          и не превышает {d.searchStage.maxRoadEtaMinutes} минут с учётом сборов.
          Дальний выезд без отдельного согласия не назначается.
        </div>}
        {deadline && left != null && left > 0 && <Progress until={deadline} />}
        {lim && <div className="sum" style={{ justifyContent: 'center', gap: 6 }}><span>{d.service === 'consult' ? 'Стоимость консультации' : `Обычная цена ${isTow ? 'перевозки' : 'выезда'}`}</span><b>{rub(lim.usual)}</b></div>}
      </div>

      {!online&&<p className="note" role="status">Нет связи. Проверим отклики после подключения.</p>}
      {online&&!verifying&&!loadError&&!!unavailable&&<p className="note" role="status">Один из мастеров больше недоступен. Поиск продолжается.</p>}
      {offers.length > 0 && (
        <>
          <div className="scroll-x">
            {SORTS.filter((s) => d.service !== 'consult' || s.id === 'recommended').map((s) => <button type="button" key={s.id} className="chip" aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>{s.name}</button>)}
          </div>
          {verifying && <span className="note" role="status">Проверяем актуальность откликов…</span>}
          <div className="stack">
            {offers.map((o, i) => {
              const fresh = !seen.current.has(o.id);
              seen.current.add(o.id);
              const reviewDisabled=!online||busy||verifying||!!loadError||!reviewOf(o);
              return (
                <div key={o.id} data-search-offer={o.id} className={`card offer ${fresh ? 'fresh' : ''} ${i === 0 && sort === 'recommended' ? 'best' : ''}`}>
                  {i === 0 && sort === 'recommended' && <span className="pill accent" style={{ alignSelf: 'flex-start' }}>Лучший выбор</span>}
                  <div className="between" style={{ alignItems: 'flex-start' }}>
                    <div className="stack" style={{ gap: 2 }}>
                      <b>{o.name ?? 'Исполнитель'}</b>
                      <span className="note">
                        {o.rating && o.rating_count >= 3 ? `★ ${o.rating.toFixed(1)} · ${o.rating_count} ${plural(o.rating_count, 'отзыв', 'отзыва', 'отзывов')}` : 'Новый на TrakSOS'}
                        {o.completed ? ` · ${o.completed} ${plural(o.completed, 'выезд', 'выезда', 'выездов')}` : ''}
                      </span>
                    </div>
                    <div className="stack" style={{ gap: 2, alignItems: 'flex-end' }}>
                      <b className="offer-price">{rub(o.price)}</b>
                      {o.diffPct !== 0 && <span className={`pill ${o.diffPct < 0 ? 'good' : ''}`}>{o.diffPct > 0 ? '+' : ''}{o.diffPct}%</span>}
                    </div>
                  </div>
                  <div className="row note">
                    {d.service !== 'consult' && <span>Подача: {o.road_eta_minutes != null ? 'по маршруту ' : 'ориентировочно ~'}{o.eta_minutes} мин</span>}
                    {d.service !== 'consult' && o.distance_km != null && <span>· {o.distance_km.toFixed(1)} км</span>}
                    {o.hour_price && <span>· час {rub(o.hour_price)}</span>}
                    {o.brand_level === 'excellent' && <span className="pill good">Знает {d.brand}</span>}
                  </div>
                  {o.extras?.stock?.length > 0 && d.service !== 'consult' && <span className="note">С собой: {o.extras.stock.join(', ')}</span>}
                  {(o.extras?.weekendPct || o.extras?.nightPct || o.extras?.waitRate) && d.service !== 'consult' ? <span className="note">Наценки мастера: {[o.extras.weekendPct && `выходные +${o.extras.weekendPct}%`, o.extras.nightPct && `ночь +${o.extras.nightPct}%`, o.extras.waitRate && `ожидание ${rub(o.extras.waitRate)}/ч`].filter(Boolean).join(' · ')}</span> : null}
                  {o.extras?.prepay === 'always' && <span className="note" style={{ color: 'var(--warn)' }}>Берёт предоплату за работу</span>}
                  {o.car && d.service !== 'consult' && <span className="note">Приедет на: {o.car.brand}{o.car.color ? `, ${o.car.color}` : ''}</span>}
                  <button type="button" className="btn small" style={{width:'100%',opacity:reviewDisabled ? .62 : undefined,cursor:reviewDisabled?'not-allowed':undefined}}
                    aria-disabled={reviewDisabled}
                    onClick={event=>{
                      if(!navigator.onLine||!online||busy||verifying||loadError||requestPending.current||!currentSession())return;
                      const snapshot=reviewOf(o);
                      if(snapshot){trigger.current=event.currentTarget;setReviewError('');setReview(snapshot);}
                    }}>Посмотреть условия</button>
                </div>
              );
            })}
          </div>
        </>
      )}
      </div></div>
      {review && <dialog ref={dialog} className="card" aria-labelledby="review-offer-title"
        style={{width:440,maxWidth:'calc(100% - 24px)',maxHeight:'calc(100% - 24px)',overflowY:'auto',color:'var(--fg)'}}
        onCancel={event=>{event.preventDefault();if(!choosingRef.current)setReview(null);}}>
        <h2 id="review-offer-title">Условия отклика</h2>
        <b>{review.name}</b>
        <div className="sum"><span>{offerReviewPriceLabel(d.service) ?? 'Выезд'}</span><b>{rub(review.price)}</b></div>
        {d.service!=='consult' && <span className="note">Ориентировочная подача: {review.etaMinutes} мин.</span>}
        {!isTow&&d.service!=='consult'&&<span className="note">{review.hourPrice==null
          ? 'Почасовая ставка в отклике не указана.'
          : 'Почасовая ставка: '+rub(review.hourPrice)+'/ч.'} Работы и запчасти согласуются отдельно.</span>}
        {deadline&&left!==0&&<span className="note">Пока действует автоматический выбор по таймеру. Просмотр условий его не останавливает.</span>}
        {left===0&&<span role="alert">Время выбора по таймеру истекло. Проверяем состояние заявки.</span>}
        {reviewError&&<span className="banner warn" role="alert">{reviewError}</span>}
        {!online?<span role="status">Нет связи. Подтвердить выбор можно после проверки отклика.</span>
          :loadError?<div role="alert">Не удалось проверить актуальность отклика.
          <button type="button" className="btn ghost small" onClick={()=>refreshRef.current()}>Обновить отклик</button>
        </div>:verifying?<span role="status">Проверяем актуальность отклика…</span>:!latest
          ?<span role="alert">Этот отклик больше недоступен. Вернитесь к списку.</span>
          :!unchanged&&<div role="alert">Цена или время подачи изменились.
          <button type="button" className="btn ghost small" onClick={()=>{setReviewError('');setReview(latest);}}>Посмотреть обновлённые условия</button>
        </div>}
        <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{if(!choosingRef.current)setReview(null);}}>Назад к откликам</button>
        <button type="button" className="btn small" disabled={cannotConfirm} onClick={()=>void choose(review)}>Подтвердить выбор</button>
      </dialog>}
    </div>
  );
}

/** Радар: расходящиеся круги, точки — исполнители, которые видят заявку; загораются, когда откликнулись */
function Radar({ dots, hits }: { dots: number; hits: number }) {
  const [phase]=useState(()=>Date.now()%8000);
  const pts = Array.from({ length: Math.max(dots, hits) }, (_, i) => {
    const a = (i * 137.5 * Math.PI) / 180;
    const r = 28 + ((i * 23) % 44);
    return { x: 50 + Math.cos(a) * r * 0.55, y: 50 + Math.sin(a) * r * 0.55, on: i < hits, delay: i * 0.35 };
  });
  return (
    <div className="radar" aria-hidden="true">
      <span className="wave" /><span className="wave w2" /><span className="wave w3" />
      <span className="sweep" style={{'--pc-search-sweep-delay': `-${phase}ms`} as CSSProperties} />
      {pts.map((p, i) => <span key={i} className={`blip ${p.on ? 'on' : ''}`} style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: `${p.delay}s` }} />)}
      <span className="core">🚛</span>
    </div>
  );
}

function Progress({ until }: { until: string }) {
  const [pct, setPct] = useState(100);
  useEffect(() => {
    const end = new Date(until).getTime();
    const total = Math.max(1, end - Date.now());
    const update = () => setPct(Math.max(0, Math.min(100,
      Number.isFinite(end) ? ((end - Date.now()) / total) * 100 : 0)));
    update();
    const t = setInterval(update, 250);
    return () => clearInterval(t);
  }, [until]);
  return <div className="progress"><span style={{ width: `${pct}%` }} /></div>;
}

function usePhrase(list: readonly string[], stop: boolean) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (stop) return;
    const t = setInterval(() => setI((x) => (x + 1) % list.length), 2600);
    return () => clearInterval(t);
  }, [stop, list]);
  return list[i];
}

function useLeft(until: string | null) {
  const [, refreshClock] = useState(0);
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => refreshClock(n => n + 1), 500);
    return () => clearInterval(t);
  }, [until]);
  const end = until ? Date.parse(until) : NaN;
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - Date.now()) / 1000)) : null;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// Отклик исполнителя ----------------------------------------------------------

/** «Беру за обычную цену» или своя цена в коридоре — шаг 50 ₽ */
type OfferFormProps = { orderId: string; service?: string; limits: { usual: number; floor: number; ceil: number }; myPrice?: number | null; onDone?: () => void; onConflict?: () => void; compact?: boolean };
export function OfferForm(props: OfferFormProps) {
  return <OfferFormForOrder key={JSON.stringify([props.orderId,getSessionEpoch()])} {...props}/>;
}
function OfferFormForOrder({ orderId, service, limits, myPrice, onDone, onConflict, compact }: OfferFormProps) {
  const { busy, run } = useAction();
  const [own, setOwn] = useState(false);
  const [price, setPrice] = useState<number>(myPrice ?? limits.usual);
  const step = 5_000;
  const diff = limits.usual > 0 ? Math.round((price / limits.usual - 1) * 100) : 0;
  const submittingRef = useRef(false);
  const [conflict, setConflict] = useState(false);
  const actions = offerCardActions(myPrice, !!compact, limits.floor, limits.ceil);
  const previewLabel=offerReviewPriceLabel(service);
  const [readBusy,setReadBusy] = useState(false);
  const [readNote,setReadNote] = useState('');
  const readLock = useRef(false);
  const session = getSessionEpoch();
  const live = useRef(true);
  const alive = () => live.current && getSessionEpoch() === session;
  const retryButton=useRef<HTMLButtonElement>(null);
  const terms = JSON.stringify([myPrice ?? null,limits.usual,limits.floor,limits.ceil,service]);
  const currentTerms = useRef(terms);
  currentTerms.current = terms;
  useEffect(() => { live.current=true; return () => { live.current=false; }; }, []);
  useLayoutEffect(()=>{
    if(conflict&&!busy&&document.activeElement===document.body)retryButton.current?.focus();
  },[conflict,busy]);
  const reconcile = async () => {
    if (readLock.current || !alive()) return;
    readLock.current=true; setReadBusy(true); setReadNote('');
    try {
      const rows = await get('/api/performer/auctions');
      if (!alive() || currentTerms.current !== terms) return;
      if (offerReadbackMatches(rows,orderId,myPrice,limits)) {
        setConflict(false); setOwn(false); setPrice(myPrice ?? limits.usual);
      } else {
        setReadNote('Карточка изменилась или недоступна. Откройте актуальный список предложений.');
        if (!onConflict) onDone?.();
      }
    } catch {
      if (alive() && currentTerms.current === terms)
        setReadNote('Не удалось сверить предложение. Повторите только проверку.');
    } finally {
      readLock.current=false;
      if (alive()) setReadBusy(false);
    }
  };
  useEffect(() => {
    // A changed authoritative card may reset the editor; never release an in-flight write lock here.
    setReadNote('');
    setOwn(false);
    setPrice(myPrice ?? limits.usual);
  }, [orderId, myPrice, limits.usual, limits.floor, limits.ceil]);
  const submit = async (task: () => Promise<unknown>, message?: string) => {
    if (submittingRef.current || busy || conflict || readLock.current || !alive()) return;
    submittingRef.current = true;
    try {
      const r = await run(async () => {
        try { return await task(); }
        catch (e) {
          if (e instanceof ApiError && offerConflictRequiresReadback(e.status, e.code)) {
            if (alive()) { setConflict(true); onConflict?.(); }
          }
          throw e;
        }
      }, message ?? null);
      if (r !== undefined && alive()) onDone?.();
    } finally { submittingRef.current = false; }
  };
  const send = (p?: number) => submit(
    () => post(`/api/orders/${orderId}/offers`, p !== undefined ? {price:p} : {}),
    'Отклик отправлен — ждём выбора клиента');
  const skip = () => submit(() => api_delete(`/api/orders/${orderId}/offers`),
    actions.withdraw ? 'Отклик отозван' : undefined);

  if (conflict) return <div className="stack">
    <span className="note" role="status">Предложение изменилось или больше недоступно. Повторный отклик заблокирован до обновления карточки.</span>
    {readNote && <span role="alert" className="note">{readNote}</span>}
    <button ref={retryButton} type="button" className="btn ghost" disabled={busy || readBusy} onClick={()=>void reconcile()}>{readBusy?'Проверяем предложение…':'Сверить список предложений'}</button>
  </div>;
  return (
    <div className="stack">
      {myPrice != null && <span className="pill good" style={{ alignSelf: 'flex-start' }}>Ваш отклик: {rub(myPrice)}</span>}
      {(actions.accept||own)&&<details className="card flat" key={terms}>
        <summary>Как это увидит клиент</summary>
        <div className="stack" style={{gap:6,marginTop:8}}>
          <div className="sum"><span>{previewLabel??'Цена отклика'}</span><b aria-live="polite" aria-atomic="true">{rub(own?price:limits.usual)}</b></div>
          {service!=='consult'&&<span className="note">{previewLabel?'Время подачи появится после расчёта.':'Время подачи появится после расчёта, если нужен выезд.'}</span>}
          {previewLabel==='Выезд'&&<span className="note">Работы и запчасти согласуются отдельно.</span>}
          <span className="note">Предпросмотр. Нажатие на заголовок не отправляет отклик.</span>
        </div>
      </details>}
      {!own ? (
        <>
          {actions.accept && <button className="btn good" disabled={busy} onClick={() => send()}>Беру за {rub(limits.usual)}</button>}
          <div className="grid2">
            {actions.edit && <button className="btn ghost" disabled={busy} onClick={() => setOwn(true)}>{actions.withdraw ? 'Изменить цену' : 'Своя цена'}</button>}
            {(actions.withdraw || actions.skip) && <button className="btn ghost" disabled={busy} onClick={skip}>{actions.withdraw ? 'Отозвать отклик' : 'Пропустить'}</button>}
          </div>
        </>
      ) : (
        <div className="card">
          <div className="between">
            <button className="btn ghost small" style={{ width: 52 }} aria-label={`Уменьшить цену на ${rub(step)}`} disabled={busy || price - step < limits.floor} onClick={() => setPrice(p => p - step >= limits.floor ? p - step : p)}>−</button>
            <div className="stack" style={{ alignItems: 'center', gap: 2 }}>
              <b className="offer-price" aria-live="polite" aria-atomic="true">{rub(price)}</b>
              <span className="note">{diff === 0 ? 'обычная цена' : `${diff > 0 ? '+' : ''}${diff}% к обычной`}</span>
            </div>
            <button className="btn ghost small" style={{ width: 52 }} aria-label={`Увеличить цену на ${rub(step)}`} disabled={busy || price + step > limits.ceil} onClick={() => setPrice(p => p + step <= limits.ceil ? p + step : p)}>+</button>
          </div>
          <span className="note">От {rub(limits.floor)} до {rub(limits.ceil)}. Скидка не поднимает в «Рекомендуем» — там важнее рейтинг и подача.</span>
          <button className="btn" disabled={busy} onClick={() => send(price)}>Предложить {rub(price)}</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setOwn(false)}>Назад к отклику</button>
        </div>
      )}
    </div>
  );
}

async function api_delete(p: string) {
  const { del } = await import('../api.ts');
  return del(p);
}
