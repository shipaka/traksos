// Обязательное согласие с офертой: если действующая редакция не принята — окно поверх всего,
// с текстом и галочкой. Пока не принял, ключевые действия сервер не пропустит.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, getToken, post, onEvent, ApiError } from '../api.ts';
import { useAction, useMe } from '../ui.tsx';
import { Markdown } from '../markdown.tsx';
import { EconomicsGuide } from './economicsGuide.tsx';
import './offerGateApproved.css';

/** Любой ответ сервера «offer_required» открывает окно согласия */
import {offerRequired} from './offerConsentEvents.ts';
export {offerRequired};
export function reportApiError(e: unknown) {
  if (e instanceof ApiError && (e.code === 'offer_required' || e.code === 'offer_outdated')) offerRequired.dispatchEvent(new Event('need'));
}

export function OfferGate() {
  const context=useMe();
  const me=context?.me,mode=context?.mode??'client';
  const token=getToken();
  if(!me||!token)return null;
  return <OfferGateAccount key={JSON.stringify([me.id,token,mode])} token={token} mode={mode}/>;
}

const offerEditionKey=(item:any)=>JSON.stringify([item.current.id,item.current.version,item.audience]);

function offerStatusList(value:unknown):value is any[]{
  return Array.isArray(value)&&value.every(item=>item&&typeof item.audience==='string'&&
    typeof item.name==='string'&&typeof item.accepted==='boolean'&&
    (item.current===null||(typeof item.current?.id==='string'&&typeof item.current?.version==='string')));
}

function OfferGateAccount({token,mode}:{token:string;mode:string}){
  const [pending,setPending]=useState<any[]>([]);
  const [sync,setSync]=useState<'checking'|'failed'|null>(null);
  const acknowledged=useRef(new Set<string>());
  const serial=useRef(0),active=useRef(true);
  useLayoutEffect(()=>{active.current=true;return ()=>{active.current=false;serial.current++;};},[]);
  const load=useCallback(async()=>{
    if(!active.current||getToken()!==token)return;
    const n=++serial.current;
    try{
      const list=await get<unknown>('/api/me/offers');
      if(!offerStatusList(list))throw Error('Offer status unavailable');
      if(active.current&&getToken()===token&&serial.current===n){
        setPending(list.filter(x=>x.current&&!x.accepted&&!acknowledged.current.has(offerEditionKey(x))));
        setSync(null);
      }
    }catch{
      // This is readback only: a failed GET cannot undo an acknowledged POST.
      if(active.current&&getToken()===token&&serial.current===n)setSync(old=>old?'failed':null);
    }
  },[token]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>onEvent(e=>{if(e.type==='offer')void load();}),[load]);
  useEffect(()=>{const f=()=>void load();offerRequired.addEventListener('need',f);return ()=>offerRequired.removeEventListener('need',f);},[load]);
  // Mixed-role accounts must only see agreements for the ACTIVE workspace.
  // Mandatory server-side consent checks are unchanged on role-specific actions.
  const audiencesByMode: Record<string,string[]> = {
    client:['client'], performer:['performer'], service:['performer'],
    insurer:['insurer'], inspection:['inspection'],
    courier:[], admin:[], moderator:[]
  };
  const visible = pending.filter(item => item.audience === 'privacy' ||
    audiencesByMode[mode]?.includes(item.audience));
  function acknowledgedEdition(item:any,result:unknown){
    if(!active.current||getToken()!==token)return;
    const key=offerEditionKey(item);
    acknowledged.current.add(key);
    serial.current++; // A late list started before the POST is no longer authoritative.
    const retain=(x:any)=>x.current&&!x.accepted&&!acknowledged.current.has(offerEditionKey(x));
    if(offerStatusList(result)&&result.some(x=>x.current&&x.accepted&&offerEditionKey(x)===key)){
      setPending(result.filter(retain));
      setSync(null);
    }else{
      setPending(list=>list.filter(retain));
      setSync('checking');
      void load();
    }
  }
  if(!visible.length)return sync?<div className="toast row" role="status">
    <span>{sync==='checking'?'Согласие принято. Обновляем список условий…':'Согласие принято. Не удалось обновить список условий.'}</span>
    {sync==='failed'&&<button type="button" className="btn ghost small" onClick={()=>{setSync('checking');void load();}}>Повторить проверку условий</button>}
  </div>:null;
  return <OfferModal key={offerEditionKey(visible[0])} token={token} item={visible[0]} left={visible.length} onDone={acknowledgedEdition} />;
}

function OfferModal({ item, left, onDone, token }: { item: any; left: number; onDone: (item:any,status:unknown) => void; token:string }) {
  const { busy, run } = useAction();
  const activeSession=useRef(true), submitting=useRef(false);
  useLayoutEffect(()=>{activeSession.current=true;return ()=>{activeSession.current=false;};},[]);
  const current=()=>activeSession.current&&getToken()===token;
  const [agree, setAgree] = useState(false);
  const [full, setFull] = useState<any>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setFull(null);
    setLoadError(false);
    setAgree(false);
    get(`/api/offers/${item.current.id}`)
      .then((value: any) => {
        if (!active||!current()) return;
        // Consent is only allowed for the actual, readable, current edition.
        if (value?.id !== item.current.id ||
            value?.version !== item.current.version ||
            value?.audience !== item.audience ||
            typeof value?.body !== 'string' || !value.body.trim()) {
          setLoadError(true);
          return;
        }
        setFull(value);
      })
      .catch(() => { if (active&&current()) setLoadError(true); });
    return () => { active = false; };
  }, [item.current.id, item.current.version, item.audience, retry]);
  const canAccept = !!full && !loadError && !busy;
  return (
    <div className="call tr-offer-consent" role="dialog" aria-modal="true" aria-label={item.name}>
      <span className="label" style={{ color: 'var(--accent)' }}>Условия изменились{left > 1 ? ` · ещё ${left - 1}` : ''}</span>
      <h1>{item.name}</h1>
      <span className="note">Редакция {item.current.version} · с {new Date(item.current.effective_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'})} МСК</span>
      {String(item.current.version).toLowerCase().includes('черновик') && <p className="note" role="note">Тестовый черновик для проверки интерфейса. Это не согласованный юридический документ и не окончательный текст для публикации.</p>}
      {item.current.summary && <div className="card"><b>Что изменилось</b><span>{item.current.summary}</span></div>}
      <div className="card offer-text">{loadError ? (
        <div role="alert">
          <p>Не удалось загрузить действующую редакцию условий. Принять документ без его текста нельзя.</p>
          <button type="button" className="btn ghost" onClick={() => setRetry(value => value + 1)}>Попробовать снова</button>
        </div>
      ) : full ? <Markdown text={full.body} /> : <span role="status">Загружаю текст…</span>}</div>
      <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <input type="checkbox" checked={agree} disabled={!full || loadError || busy} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 4, width: 20, height: 20 }} />
        <span>Я прочитал и принимаю «{item.name}», редакция {item.current.version}</span>
      </label>
      <button className="btn" disabled={!agree || !canAccept} onClick={async () => {
        if (!agree || !canAccept || submitting.current || !current()) return;
        submitting.current=true;
        try{
          const status=await run(()=>post<unknown>(`/api/offers/${item.current.id}/accept`),'Спасибо — условия приняты');
          if(status!==undefined&&current())onDone(item,status);
        }finally{submitting.current=false;}
      }}>Принимаю</button>
    </div>
  );
}

const documentTitles = new Map([
  ['client', 'Оферта для клиентов'],
  ['performer', 'Условия для партнёров'],
  ['privacy', 'Обработка персональных данных'],
  ['insurer', 'Договор страхового партнёра'],
  ['inspection', 'Договор оператора техосмотра'],
]);

/** Страница оферты по ссылке: #/offer/client, #/offer/performer, #/offer/privacy.
 * A network/server failure is NOT proof a legal version is unpublished.
 */
export function OfferPage({ audience }: { audience: string }) {
  const back=useMe()?.me ? {href:'#/help',label:'К справке'} : {href:'#/offers',label:'К документам'};
  if(!documentTitles.has(audience))return <main className="public-offer-page"><section className="offer-unpublished" role="status"><h1>Неизвестный вид документа</h1><p>Проверьте адрес или {back.href==='#/help'?'вернитесь к справке.':'выберите документ из каталога.'}</p><a href={back.href}>{back.href==='#/help'?back.label:'К офертам и документам'}</a></section></main>;
  return <OfferPageEdition key={audience} audience={audience} back={back}/>;
}

function OfferPageEdition({audience,back}:{audience:string;back:{href:string;label:string}}) {
  const [o, setO] = useState<any>(undefined);
  const title = documentTitles.get(audience) ?? 'Документ';
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const retryOwnedFocus=useRef(false);
  const retryButton=useRef<HTMLButtonElement>(null),editionNotice=useRef<HTMLSpanElement>(null),unpublishedTitle=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    if(!retryOwnedFocus.current||(!loadError&&o===undefined))return;
    retryOwnedFocus.current=false;
    if(document.activeElement!==document.body)return;
    (loadError?retryButton.current:o===null?unpublishedTitle.current:editionNotice.current)?.focus();
  },[loadError,o]);

  useEffect(() => {
    let active = true;
    setO(undefined);
    setLoadError(false);
    get(`/api/offers/current/${encodeURIComponent(audience)}`)
      .then(value => {
        if(!active)return;
        // This endpoint intentionally returns JSON null for unpublished documents.
        if(value===null){setO(null);return;}
        if(!value||value.audience!==audience||typeof value.version!=='string'||!value.version.trim()||typeof value.body!=='string'||!value.body.trim()||!Number.isFinite(Date.parse(value.effective_at))) {
          setLoadError(true);return;
        }
        setO(value);
      })
      .catch(error => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 404) setO(null);
        else setLoadError(true);
      });
    return () => { active = false; };
  }, [audience, retry]);

  return (
    <main className="public-offer-page">
      <nav aria-label="Навигация по документам" className="row"><a href={back.href} className="guest-explore-back">← {back.label}</a><a href="#/" className="guest-explore-back">На главную</a></nav>
      {loadError ? (
        <section className="offer-unpublished" role="alert">
          <h1>{title}</h1>
          <p>Не удалось загрузить документ</p>
          <p>Сервер не ответил или произошла ошибка соединения. Это не означает, что документ не опубликован.</p>
          <button type="button" className="btn" ref={retryButton} onClick={event=>{
            retryOwnedFocus.current=document.activeElement===event.currentTarget;
            setRetry(value=>value+1);
          }}>Попробовать снова</button>
        </section>
      ) : o === undefined ? (
        <div className="empty" role="status">Загружаем документ…</div>
      ) : o === null ? (
        <section className="offer-unpublished" role="status">
          <h1 tabIndex={-1} ref={unpublishedTitle}>{title}</h1>
          <p>Документ пока не опубликован</p>
          <p>На сервере пока нет доступной действующей редакции для этого раздела. Мы не заменяем юридический текст примером или черновиком.</p>
          <a href="#/login">Войти для обращения в поддержку</a>
        </section>
      ) : (
        <>
          <div className="card offer-text">
            <span className="note" tabIndex={-1} ref={editionNotice}>Редакция {o.version} · с {new Date(o.effective_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'})} МСК</span>
            <Markdown text={o.body ?? ''} />
          </div>
          {audience !== 'privacy' && <EconomicsGuide inOffer />}
          {audience === 'client' && <p className="note" role="note">В приложении цена телефонной консультации фиксируется при создании заявки. К ней не добавляются сбор клиента и надбавка на торг. Выезд по итогам разговора оформляется отдельно.</p>}
          {(audience === 'client' || audience === 'performer') && <p className="note" role="note">Для SOS окончание сбора откликов само по себе не назначает исполнителя. Это пояснение к работе приложения, не изменение принятой редакции.</p>}
          {(audience === 'client' || audience === 'performer') && <p className="note" role="note">Количество приглашённых и примеры расчёта не подтверждают начисление. Фактическую запись можно сверить в личной истории баллов; основание вознаграждения определяется применимой редакцией договора.</p>}
          {(audience === 'client' || audience === 'performer') && <p className="note" role="note">Предварительные переговоры о плановом выезде в закрытом пилоте не являются заказом, бронированием или согласием на оплату. Проверка готовности не заменяет принятие действующих документов. Реальное оформление пока недоступно. Это информационное пояснение, не изменение опубликованной редакции выше.</p>}
          {audience === 'client' && <p className="note" role="note">Информационное пояснение: В карточке заявки «Запрос на возврат проверяется» означает незавершённую операцию, а не подтверждённое поступление денег. Претензия к качеству не создаёт платный выезд и не запускает возврат автоматически. Это не изменение опубликованной редакции выше.</p>}
          {audience === 'performer' && <p className="note" role="note">Информация для исполнителя: в конкретном выездном заказе ставка комиссии сохраняется при его создании; временная акция от 0 до 5% не меняет старые заказы. При 0% удержание и списание баллов в счёт комиссии отсутствуют. Это пояснение к текущему расчёту, а не изменение текста опубликованной редакции договора выше.</p>}
          {String(o.version).toLowerCase().includes('черновик')
            ? <p className="note" role="note">Тестовый черновик. Не является окончательной юридической редакцией. До публикации реального согласия или оферты требуется проверенный текст.</p>
            : <p className="note">Действующая правовая редакция — текст выше. Изменение тарифов требует новой опубликованной версии документа и предусмотренного принятия пользователем; примеры текущей экономики не изменяют уже подписанную редакцию задним числом. Подтверждение сохранения настройки администратором не является публикацией документа или согласием пользователя.</p>}
        </>
      )}
    </main>
  );
}
