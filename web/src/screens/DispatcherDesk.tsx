// Live admin command center. It ONLY reads server data; elapsed-time flags are
// operational prompts, never proof of a worker's misconduct or road ETA.
import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { get, getToken } from '../api.ts';
import { SERVICES, STATUS } from '../dict.ts';
import { useMe, Loading } from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {useQueueRefreshFocus} from './queueRefreshFocus20261211.ts';
import {DEMAND_PATH,queueAddress,queuePerformer,currentStageAt,compareQueue,snapshotTime,unresolvedWindow,activeWindow,type QueueOrder,type QueueIncident,type UnresolvedPreview} from './dispatcherQueue20261209.ts';
import './dispatcherDesk.css';

import { attention, ageMinutes } from './dispatcherAttention20261124.ts';
function ageLabel(minutes: number) {
  return minutes < 60 ? minutes + ' мин' : Math.floor(minutes / 60) + ' ч ' + minutes % 60 + ' мин';
}
type Demand={incidents:QueueIncident[];unresolvedNoPerformer?:UnresolvedPreview};
type View = 'all' | 'alerts' | 'sos' | 'searching' | 'owner';

const stage = (status: string) => STATUS[status]?.name ?? status;
const service = (id: string) => SERVICES[id]?.name ?? id;
const normalizedSearch=(value:unknown)=>String(value??'').toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export function DispatcherDesk({onOpenSettings}:{onOpenSettings:()=>void}) {
  const {me,mode}=useMe();
  const scope=JSON.stringify([me?.id??'guest',mode,getToken()]);
  return <DispatcherSession key={scope} scope={scope} onOpenSettings={onOpenSettings}/>;
}
function DispatcherSession({scope,onOpenSettings}:{scope:string;onOpenSettings:()=>void}){
  const refreshOn=(e:any)=>navigator.onLine&&(e.type==='order'||e.type==='connection_restored');
  const liveRead=usePrivateRead(async()=>({rows:await get<QueueOrder[]>('/api/admin/live'),at:Date.now()}),'dispatch-live:'+scope,refreshOn);
  const demandRead=usePrivateRead(async()=>({report:await get<Demand>(DEMAND_PATH),at:Date.now()}),'dispatch-demand:'+scope,refreshOn);
  const live={...liveRead,data:liveRead.data?.rows??null};
  const demand={...demandRead,data:demandRead.data?.report??null};
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const queryInput=useRef<HTMLInputElement>(null);
  const [offline,setOffline]=useState(()=>!navigator.onLine);
  const [fullLookup,setFullLookup]=useState(false);
  const needle=normalizedSearch(query);
  const fullRead=usePrivateRead(async()=>{
    if(!fullLookup||offline||!navigator.onLine)return null;
    const params=new URLSearchParams({view,q:query.trim()});
    return await get<QueueOrder[]>('/api/admin/live/search?'+params);
  },JSON.stringify(['dispatch-full',scope,view,query,fullLookup,offline]));

  // Last *attempt*, not a fake successful sync if one of two requests fails.
  const [lastAttempt, setLastAttempt] = useState<number | null>(null);
  const refresh = () => {
    if (!navigator.onLine || document.visibilityState === 'hidden') return;
    setNow(Date.now());
    setLastAttempt(Date.now());
    void live.reload();
    void demand.reload();
    if(fullLookup&&!offline)void fullRead.reload();
  };
  useEffect(() => {
    // A failed request remains visible as an error: never invent live counts.
    const t = window.setInterval(refresh, 30000);
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    const disconnect=()=>setOffline(true);
    const connect=()=>{setOffline(false);refresh();};
    window.addEventListener('offline', disconnect);
    window.addEventListener('online', connect);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('offline', disconnect);
      window.removeEventListener('online', connect); };
  }, [live.reload,demand.reload,fullRead.reload,fullLookup,offline]);
  // useLoad intentionally retains its last payload after a transport failure.
  // Do not publish that old snapshot as "live" counts or actionable dispatch.
  const liveCurrent = !!live.data && !live.error;
  const demandCurrent = !!demand.data && !demand.error;
  const rows = liveCurrent ? live.data! : [];
  const alerts = rows.filter(o => Boolean(attention(o, now)));
  const sos = rows.filter(o => o.is_sos);
  const searching=rows.filter(o=>o.status==='searching');
  const ownerWaiting=rows.filter(o=>o.status==='awaiting_owner');
  const windowRows = rows
    .filter(o => (view === 'all' || (view === 'alerts' && !!attention(o, now))
      || (view === 'sos' && o.is_sos)
      || (view === 'searching' && o.status==='searching') || (view==='owner'&&o.status==='awaiting_owner'))
      && (!needle || [String(o.number), o.client_name, o.performer_name, o.address, o.zone, o.service]
        .some(value => normalizedSearch(value).includes(needle))))
    .sort((a,b)=>compareQueue(a,b,now));
  const showingFull=fullLookup&&!offline;
  const shown=showingFull?(fullRead.data??[]).slice().sort((a,b)=>compareQueue(a,b,now)):windowRows;
  const showingRows=showingFull?!!fullRead.data&&!fullRead.error:liveCurrent;
  const scrollRegion=useRef<HTMLDivElement>(null);
  const [compactRows,setCompactRows]=useState(false);
  const [horizontalScroll,setHorizontalScroll]=useState(false);
  useLayoutEffect(()=>{
    const region=scrollRegion.current;
    const wrap=region?.closest<HTMLElement>('.dispatcher-table-wrap');
    if(!region||!wrap){setCompactRows(false);setHorizontalScroll(false);return;}
    const measure=()=>{
      const style=getComputedStyle(region);
      // Sidebars can leave less than half the viewport for the actual queue.
      // Choose by available content width, not by the device or screen width.
      // Measure the stable outer wrapper, including desktop sidebar clipping.
      // The table needs 870px plus the region's two 1px borders.
      const bounds=wrap.getBoundingClientRect();
      const viewport=document.documentElement.clientWidth;
      const visibleWidth=Math.max(0,Math.min(bounds.right,viewport)-Math.max(0,bounds.left));
      const compact=visibleWidth<872;
      setCompactRows(compact);
      setHorizontalScroll(!compact&&(style.overflowX==='auto'||style.overflowX==='scroll')&&region.scrollWidth>region.clientWidth+1);
    };
    measure();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);
    observer?.observe(wrap);
    observer?.observe(region);
    const table=region.querySelector('table');
    if(table)observer?.observe(table);
    window.addEventListener('resize',measure);
    return ()=>{observer?.disconnect();window.removeEventListener('resize',measure);};
  },[showingRows,shown.length,compactRows]);
  const preview=unresolvedWindow(demandCurrent?demand.data:null);
  const total=activeWindow(rows);
  const partial=total===null||total>rows.length;
  const fullTotal=fullRead.data?activeWindow(fullRead.data):null;
  const changeView=(next:View)=>{setView(next);setFullLookup(false);};
  const changeQuery=(next:string)=>{setQuery(next);setFullLookup(false);};
  const focusHost=useQueueRefreshFocus(JSON.stringify([scope,view,needle,showingFull]),'dispatch-live',
    showingFull?fullRead.loading:live.loading,showingFull?!!fullRead.error:!!live.error);
  const demandFocusHost=useQueueRefreshFocus(scope,'dispatch-demand',demand.loading,!!demand.error);
  const retryUnavailable=()=>{
    setNow(Date.now());setLastAttempt(Date.now());
    if(live.error)void live.reload();
    if(demand.error)void demand.reload();
  };
  return <div className="dispatcher-desk" ref={node=>{focusHost.current=node;demandFocusHost.current=node;}}>
    <div className="dispatcher-title">
      <div><span className="label">Оперативное управление · все доступные регионы</span>
        <h2>Диспетчерская</h2>
        <p className="note">Всё важное на одном экране: ожидание, SOS, исполнители и проблемные обращения. Все действия выполняются в существующей карточке заявки с историей.</p></div>
      <button className="btn ghost" type="button" disabled={offline} onClick={refresh}>Обновить данные</button>
    </div>
    {offline&&<div className="banner warn" role="status">Нет связи. Ниже последний подтверждённый снимок, а не текущая очередь. Открытие заявок недоступно до подключения.</div>}
    {!offline&&(live.error || demand.error) && <div className="banner warn stack" role="alert">
      <span>Не удалось подтвердить свежие данные: {live.error ?? demand.error}. Затронутые показатели скрыты до успешной загрузки.</span>
      <button type="button" className="btn ghost small" data-refresh-retry={live.error?'dispatch-live':'dispatch-demand'} onClick={retryUnavailable}>Повторить запросы к серверу</button>
    </div>}
    <div className="dispatcher-metrics" aria-label="Состояние заявок">
      {([
        ['all','Все полученные',rows.length],
        ['alerts','Проверить',alerts.length],
        ['sos','SOS',sos.length],
        ['searching','Ищут исполнителя',searching.length],
        ['owner','Ждут владельца',ownerWaiting.length],
      ] as [View,string,number][]).map(([key,label,count]) =>
        <button type="button" key={key} className={'dispatcher-metric' + (key === view ? ' selected' : '')}
          aria-pressed={view === key} onClick={() => changeView(key)}>
          <small>{label}{partial&&liveCurrent&&key!=='all'?' в снимке':''}</small><strong>{liveCurrent ? count : '—'}</strong>
        </button>)}
    </div>
    <div className="dispatcher-tools">
      <div className="dispatcher-search">
        <label className="label" htmlFor="dispatcher-query">Поиск заявки</label>
        <div className="dispatcher-search-controls">
          <input id="dispatcher-query" ref={queryInput} className="field" type="search" value={query}
            maxLength={160} onChange={e => changeQuery(e.target.value)} placeholder="Номер, клиент, исполнитель или место"/>
          <button type="button" className="dispatcher-search-clear" disabled={!query}
            onClick={()=>{queryInput.current?.focus();changeQuery('');}}>Сбросить поиск</button>
        </div>
      </div>
      <span className="note">Последняя попытка: {lastAttempt?snapshotTime(lastAttempt):'при открытии'} · повтор каждые 30 сек.</span>
    </div>
    <p className="note" role="status" tabIndex={-1} data-refresh-status="dispatch-live">{offline?
      (liveRead.data?'Последний подтверждённый снимок: '+snapshotTime(liveRead.data.at):'Нет подтверждённого снимка') :
      showingFull&&fullRead.loading?'Обновляем результаты по всей активной очереди…':
      live.loading?'Обновляем активные заявки…':liveRead.data?'Активные заявки: '+snapshotTime(liveRead.data.at):'Актуальный снимок недоступен'}</p>
    {liveCurrent&&<p className="note">{total===null?`Получено заявок: ${rows.length}. Полнота выборки не подтверждена.`:`Получено ${rows.length} из ${total} активных заявок.`}
      {!showingFull&&(view!=='all'||needle)&&<> <span role="status">По фильтру: {windowRows.length} из {rows.length} полученных.</span></>}
    </p>}
    {!offline&&(showingFull||(partial&&liveCurrent&&(view!=='all'||needle)))&&<div className="dispatcher-full-search">
      <span className="note" role="status">{showingFull?
        (fullRead.error?'Результат поиска по всей очереди недоступен.':fullRead.loading?'Обновляем результаты поиска…':fullRead.data?fullTotal===null?'Полнота результата не подтверждена.':`По всей очереди: ${fullRead.data.length} из ${fullTotal} совпадений.`:'Поиск по всей активной очереди'):
        'Фильтры выше проверили только полученный снимок.'}</span>
      <button type="button" className="btn ghost small" onClick={()=>setFullLookup(!showingFull)}>{showingFull?'Вернуться к текущему снимку':'Искать по всем активным заявкам'}</button>
      {showingFull&&fullRead.error&&<button type="button" data-refresh-retry="dispatch-live" className="btn ghost small" onClick={()=>void fullRead.reload()}>Повторить поиск по всей очереди</button>}
    </div>}
    {!showingRows ? offline?<div className="empty">Снимок недоступен без связи.</div>:<Loading error={showingFull?fullRead.error:live.error} /> : shown.length === 0 ?
      <div className="empty">{offline?'В сохранённом снимке совпадений нет.':showingFull?fullTotal===0?'Во всей активной очереди совпадений нет.':'Нет подтверждённых совпадений.':
        partial?'В полученном снимке совпадений нет. Вне снимка могут быть подходящие заявки.':rows.length ? 'По выбранному фильтру заявок нет.' : 'Сейчас активных заявок нет.'}</div> :
      <div className="dispatcher-table-wrap" data-compact={compactRows||undefined}>
        <p className="note dispatcher-scroll-hint">На узком экране каждая заявка показана отдельной компактной карточкой.</p>
        <div ref={scrollRegion} className="dispatcher-table-scroll" role="region"
          aria-label={horizontalScroll?'Таблица активных заявок — прокрутка по горизонтали':'Активные заявки'}
          tabIndex={horizontalScroll?0:undefined}>
        <table className="dispatcher-table">
          <thead><tr><th>Приоритет</th><th>Заявка / обращение</th><th>Клиент → исполнитель</th><th>Состояние</th><th>С создания / этап</th><th>Действия</th></tr></thead>
          <tbody>{shown.map(o => {
            const risk = attention(o, now);
            const since=currentStageAt(o);
            return <tr key={o.id} className={risk ? 'needs-attention' : ''}>
              <td>{o.is_sos&&<span className="pill">SOS</span>} {risk?<span className="dispatcher-warning">Проверить</span>:!o.is_sos?<span className="note">Обычно</span>:null}</td>
              <td><strong>№{o.number}</strong>{o.case_root_id && <small>Мультизаявка</small>}
                <small>{service(o.service)}{o.is_sos ? ' · SOS' : ''}</small>
                <small>{queueAddress(o.address,o.zone)}</small></td>
              <td><strong>{o.client_name ?? 'Клиент'}</strong><small>{queuePerformer(o)}</small></td>
              <td><span className="pill">{stage(o.status)}</span>
                {risk && <small className="dispatcher-warning-detail">{risk}</small>}
                {o.events?.[0]&&<small>Событие: {snapshotTime(o.events[0].at)}</small>}</td>
              <td><strong>{ageLabel(ageMinutes(o.created_at, now))}</strong><small>с создания</small><small>{since?'Текущий этап: '+ageLabel(ageMinutes(since,now)):'Время этапа не подтверждено'}</small></td>
              <td>{offline?<span className="dispatcher-offline-action">Нет связи</span>:<a className="btn small" data-refresh-row="dispatch-live" href={'#/order/'+encodeURIComponent(o.id)} aria-label={'Открыть заявку №'+o.number}>Открыть</a>}</td>
            </tr>;
          })}</tbody>
        </table>
        </div>
      </div>}
    <div className="dispatcher-bottom">
      <section className="card stack">
        <div className="between"><b>Ненайденные исполнители · за 7 дней</b>
          <a className="btn ghost small" href="#/admin/section/demand">Разобрать все</a></div>
        <p className="note">Сюда попадают заявки «Никто не взял», которые ещё не отмечены решёнными. Это история за период, а не число активных вызовов.</p>
        <p className="note" role="status" tabIndex={-1} data-refresh-status="dispatch-demand">{offline?(demandRead.data?'Последний подтверждённый снимок истории: '+snapshotTime(demandRead.data.at):'История недоступна без связи'):demand.loading?'Обновляем историю…':demandRead.data?'История: '+snapshotTime(demandRead.data.at):'История недоступна'}</p>
        {!demandCurrent?<Loading error={demand.error}/>:<>
          <p className="note">{preview.complete?`Показано ${preview.items.length} из ${preview.total}`:'Показана часть общей выборки; полный остаток неизвестен.'}</p>
          {preview.items.length===0&&<span className="note">{offline?'В сохранённой истории обращений нет.':preview.complete?'Необработанных обращений нет.':'В показанной части обращений нет; очередь может быть неполной.'}</span>}
          {preview.items.map(o=>{
            const caption=<><b>№{o.number} · {service(o.service)}</b><span className="note">{queueAddress(o.address)} · {o.review_state==='investigating'?'В разборе':'Открыто'}{offline?' · Нет связи':' · Открыть ›'}</span></>;
            return offline?<div key={o.id} className="list-item dispatcher-history-row">{caption}</div>:
              <a key={o.id} href={'#/order/'+encodeURIComponent(o.id)} className="list-item dispatcher-history-row" aria-label={'Открыть заявку №'+o.number}>{caption}</a>;
          })}
        </>}
      </section>
      <section className="card stack">
        <b>Быстрые действия диспетчера</b>
        <a className="btn ghost" href="#/admin/section/search">Найти клиента или заявку</a>
        <button type="button" className="btn ghost" onClick={onOpenSettings}>Настройки распределения</button>
        <a className="btn ghost" href="#/admin/section/support">Обращения клиентов</a>
        <a className="btn ghost" href="#/admin/section/diagnostics">Журнал технических ошибок</a>
        <p className="note">Принудительное закрытие и отмена доступны из карточки заявки. Причина обязательна, действие сохраняется в журнале.</p>
      </section>
    </div>
    <section className="card stack" aria-label="Будущие средства связи диспетчерской">
      <div className="between"><b>Голосовой Эфир</b><span className="pill">В разработке</span></div>
      <p className="note">Голосовые комнаты водителей будут развиваться отдельно от экстренных заявок. Сейчас диспетчер работает с заявками и текстовыми обращениями; микрофон и вызовы здесь не активируются.</p>
    </section>
    <p className="note">Временные пороги здесь — подсказки для диспетчера. Они не подтверждают опоздание и не создают штрафов. Связь и реальный дорожный маршрут проверяются отдельно.</p>
  </div>;
}
