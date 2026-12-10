// Обязательное согласие с офертой: если действующая редакция не принята — окно поверх всего,
// с текстом и галочкой. Пока не принял, ключевые действия сервер не пропустит.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, get, getToken, onEvent, ApiError } from '../api.ts';
import {readOfferStatuses,offerReceiptState} from '../legalPresentation20261210.ts';
import {logoutSession} from '../sessionLogout.ts';
import { useAction, useMe } from '../ui.tsx';
import { Markdown } from '../markdown.tsx';
import { EconomicsGuide } from './economicsGuide.tsx';
import './offerGateApproved.css';

/** Любой ответ сервера «offer_required» открывает окно согласия */
export const offerRequired = new EventTarget();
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

function OfferGateAccount({token,mode}:{token:string;mode:string}){
  const [pending,setPending]=useState<any[]>([]);
  const [check,setCheck]=useState<'loading'|'ready'|'error'>('loading');
  const serial=useRef(0),active=useRef(true);
  useLayoutEffect(()=>{active.current=true;return ()=>{active.current=false;serial.current++;};},[]);
  const load=useCallback(async()=>{
    if(!active.current||getToken()!==token)return null;
    const n=++serial.current;
    setCheck('loading');
    try{
      const list=readOfferStatuses(await api('GET','/api/me/offers',undefined,{strictJson:true}));
      if(active.current&&getToken()===token&&serial.current===n){
        setPending(list.filter(x=>x.current&&!x.accepted));setCheck('ready');return list;
      }
    }catch{if(active.current&&getToken()===token&&serial.current===n)setCheck('error');}
    return null;
  },[token]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>onEvent(e=>{if(e.type==='offer'||e.type==='connection_restored')void load();}),[load]);
  useEffect(()=>{const online=()=>void load();window.addEventListener('online',online);return()=>window.removeEventListener('online',online);},[load]);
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
  if (!visible.length) return check==='error'?<div className="banner warn" role="alert">Не удалось проверить обязательные согласия. Действия, требующие согласия, могут быть недоступны. <button type="button" className="btn ghost small" onClick={()=>void load()}>Повторить проверку</button></div>:check==='loading'?<span className="note" role="status">Проверяем действующие условия…</span>:null;
  return <OfferModal key={JSON.stringify([visible[0].current.id,visible[0].current.version,visible[0].audience])} token={token} item={visible[0]} left={visible.length} onDone={load} check={check} />;
}

function OfferModal({ item, left, onDone, token,check }: { item: any; left: number; onDone: () => Promise<any[]|null>; token:string;check:'loading'|'ready'|'error' }) {
  const { busy, run } = useAction();
  const activeSession=useRef(true), submitting=useRef(false);
  useLayoutEffect(()=>{activeSession.current=true;return ()=>{activeSession.current=false;};},[]);
  const current=()=>activeSession.current&&getToken()===token;
  const dialog=useRef<HTMLDivElement>(null),heading=useRef<HTMLHeadingElement>(null),exitButton=useRef<HTMLButtonElement>(null);
  const [receipt,setReceipt]=useState<{acknowledged:boolean;state:ReturnType<typeof offerReceiptState>|'checking'}|null>(null);
  const [leaving,setLeaving]=useState(false);
  useLayoutEffect(()=>{
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    heading.current?.focus();
    const inside=()=>Array.from(dialog.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')??[]).filter(el=>el.getClientRects().length>0);
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();exitButton.current?.focus();return;}
      if(event.key!=='Tab')return;
      const list=inside(),first=list[0],last=list[list.length-1],focused=document.activeElement;
      if(!first){event.preventDefault();heading.current?.focus();return;}
      if(event.shiftKey&&(focused===first||!list.includes(focused as HTMLElement))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(focused===last||!list.includes(focused as HTMLElement))){event.preventDefault();first.focus();}
    };
    const focus=(event:FocusEvent)=>{if(dialog.current&&!dialog.current.contains(event.target as Node))heading.current?.focus();};
    document.addEventListener('keydown',key,true);document.addEventListener('focusin',focus,true);
    return()=>{document.removeEventListener('keydown',key,true);document.removeEventListener('focusin',focus,true);if(previous?.isConnected&&document.activeElement===document.body)previous.focus();};
  },[]);
  const reconcile=async(acknowledged:boolean)=>{
    setReceipt({acknowledged,state:'checking'});
    const list=await onDone();
    if(!current())return;
    const row=list?.find(x=>x.audience===item.audience);
    const stillPending=row?(row.current?.id===item.current.id&&!row.accepted):null;
    setReceipt({acknowledged,state:offerReceiptState(acknowledged,stillPending)});
  };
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
  const canAccept = !!full && !loadError && !busy && !receipt && !leaving && check==='ready';
  return (
    <div ref={dialog} className="call tr-offer-consent" role="dialog" aria-modal="true" aria-label={item.name}>
      <span className="label" style={{ color: 'var(--accent)' }}>Условия изменились{left > 1 ? ` · ещё ${left - 1}` : ''}</span>
      <h1 ref={heading} tabIndex={-1}>{item.name}</h1>
      <span className="note">Редакция {item.current.version} · с {new Date(item.current.effective_at).toLocaleDateString('ru-RU')}</span>
      {String(item.current.version).toLowerCase().includes('черновик') && <p className="note" role="note">Тестовый черновик для проверки интерфейса. Это не согласованный юридический документ и не окончательный текст для публикации.</p>}
      {item.current.summary && <div className="card"><b>Что изменилось</b><span>{item.current.summary}</span></div>}
      <div className="card offer-text">{loadError ? (
        <div role="alert">
          <p>Не удалось загрузить действующую редакцию условий. Принять документ без его текста нельзя.</p>
          <button type="button" className="btn ghost" onClick={() => setRetry(value => value + 1)}>Попробовать снова</button>
        </div>
      ) : full ? <Markdown text={full.body} /> : <span role="status">Загружаю текст…</span>}</div>
      <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <input type="checkbox" checked={agree} disabled={!canAccept} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 4, width: 20, height: 20 }} />
        <span>Я прочитал и принимаю «{item.name}», редакция {item.current.version}</span>
      </label>
      <button className="btn" disabled={!agree || !canAccept} onClick={async () => {
        if (!agree || !canAccept || submitting.current || !current()) return;
        submitting.current=true;
        try{
          const result=await run(async()=>readOfferStatuses(await api('POST',`/api/offers/${item.current.id}/accept`,{}, {strictJson:true})),null);
          if(current())await reconcile(result!==undefined);
        }finally{submitting.current=false;}
      }}>Принимаю</button>
      {check==='error'&&!receipt&&<div role="alert">Не удалось проверить актуальность условий. <button type="button" className="btn ghost" onClick={()=>void onDone()}>Перечитать условия</button></div>}
      {receipt&&<div className="banner warn" role="status">
        {receipt.state==='checking'?'Сверяем согласие с сервером…':receipt.state==='saved-read-failed'?'Сервер подтвердил отправку согласия, но повторное чтение не удалось.':receipt.state==='unknown-read-failed'?'Результат отправки неизвестен. Сначала проверьте состояние согласия.':receipt.state==='saved-not-confirmed'?'Ответ получен, но согласие ещё не подтверждено повторным чтением.':receipt.state==='not-confirmed'?'Повторное чтение показывает, что эта редакция ещё не принята.':'Согласие подтверждено.'}
        <button type="button" className="btn ghost" disabled={receipt.state==='checking'||check==='loading'} onClick={()=>void reconcile(receipt.acknowledged)}>Перечитать согласия</button>
        {receipt.state==='not-confirmed'&&check==='ready'&&<button type="button" className="btn ghost" onClick={()=>{setReceipt(null);setAgree(false);}}>Вернуться к выбору согласия</button>}
      </div>}
      <p className="note">Без принятия обязательных условий действия, для которых нужно согласие, недоступны. Можно выйти из аккаунта без принятия. Escape переводит фокус к отказу.</p>
      <button ref={exitButton} type="button" className="btn ghost" disabled={busy||leaving||receipt?.state==='checking'} onClick={async()=>{setLeaving(true);try{await logoutSession();}finally{if(current())setLeaving(false);}}}>{leaving?'Выходим…':'Не принимаю / Выйти'}</button>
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
  return <OfferPageEdition key={audience} audience={audience}/>;
}

function OfferPageEdition({audience}:{audience:string}) {
  const [o, setO] = useState<any>(undefined);
  const title = documentTitles.get(audience) ?? 'Документ';
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const restoredHeading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{if(retry>0&&!loadError&&o!==undefined)restoredHeading.current?.focus();},[retry,loadError,o]);

  useEffect(() => {
    let active = true;
    setO(undefined);
    setLoadError(false);
    api('GET',`/api/offers/current/${encodeURIComponent(audience)}`,undefined,{strictJson:true})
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
      <a href="#/" className="guest-explore-back">← На главную</a>
      {loadError ? (
        <section className="offer-unpublished" role="alert">
          <h1>{title}</h1>
          <p>Не удалось загрузить документ</p>
          <p>Сервер не ответил или произошла ошибка соединения. Это не означает, что документ не опубликован.</p>
          <button type="button" className="btn" onClick={() => setRetry(value => value + 1)}>Попробовать снова</button>
        </section>
      ) : o === undefined ? (
        <div className="empty" role="status">Загружаем документ…</div>
      ) : o === null ? (
        <section className="offer-unpublished" role="status">
          <h1 ref={restoredHeading} tabIndex={-1}>{title}</h1>
          <p>Документ пока не опубликован</p>
          <p>На сервере пока нет доступной действующей редакции для этого раздела. Мы не заменяем юридический текст примером или черновиком.</p>
          <a href="#/login">Войти для обращения в поддержку</a>
        </section>
      ) : (
        <>
          <h1 ref={restoredHeading} tabIndex={-1}>{title}</h1>
          <div className="card offer-text">
            <span className="note">Редакция {o.version} · с {new Date(o.effective_at).toLocaleDateString('ru-RU')}</span>
            <Markdown text={o.body ?? ''} />
          </div>
          {audience !== 'privacy' && <EconomicsGuide inOffer />}
          {(audience === 'client' || audience === 'performer') && <p className="note" role="note">Количество приглашённых и записи личной истории баллов — информационные сведения кабинета, а не самостоятельное основание для вознаграждения. Применяются условия действующей редакции договора.</p>}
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
