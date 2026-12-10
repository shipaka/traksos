// Live admin command center. It ONLY reads server data; elapsed-time flags are
// operational prompts, never proof of a worker's misconduct or road ETA.
import { useEffect, useRef, useState } from 'react';
import { get, getToken } from '../api.ts';
import { SERVICES, STATUS } from '../dict.ts';
import { useMe, Loading } from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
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

export function DispatcherDesk() {
  const {me,mode}=useMe();
  const scope=JSON.stringify([me?.id??'guest',mode,getToken()]);
  const liveRead=usePrivateRead(async()=>({rows:await get<QueueOrder[]>('/api/admin/live'),at:Date.now()}),'dispatch-live:'+scope,e=>e.type==='order'||e.type==='connection_restored');
  const demandRead=usePrivateRead(async()=>({report:await get<Demand>(DEMAND_PATH),at:Date.now()}),'dispatch-demand:'+scope,e=>e.type==='order'||e.type==='connection_restored');
  const live={...liveRead,data:liveRead.data?.rows??null};
  const demand={...demandRead,data:demandRead.data?.report??null};
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const restoreOrderFocus=useRef<string|null>(null);
  const liveRegion=useRef<HTMLDivElement>(null);
  const previousScope=useRef(scope);
  useEffect(()=>{if(previousScope.current!==scope){restoreOrderFocus.current=null;previousScope.current=scope;}},[scope]);
  useEffect(()=>{if(live.loading||!live.data||live.error||!restoreOrderFocus.current)return;
    const id=restoreOrderFocus.current;restoreOrderFocus.current=null;
    if(document.activeElement!==document.body)return;
    const link=Array.from(liveRegion.current?.querySelectorAll<HTMLAnchorElement>('[data-dispatch-order]')??[]).find(el=>el.dataset.dispatchOrder===id);
    (link??liveRegion.current)?.focus();
  },[live.loading,live.data,live.error,scope]);
  useEffect(()=>{if(live.error)restoreOrderFocus.current=null;},[live.error]);
  // Last *attempt*, not a fake successful sync if one of two requests fails.
  const [lastAttempt, setLastAttempt] = useState<number | null>(null);
  const refresh = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    setNow(Date.now());
    setLastAttempt(Date.now());
    void live.reload();
    void demand.reload();
  };
  useEffect(() => {
    // A failed request remains visible as an error: never invent live counts.
    const t = window.setInterval(refresh, 30000);
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', refresh);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', refresh); };
  }, [live.reload, demand.reload]);
  // useLoad intentionally retains its last payload after a transport failure.
  // Do not publish that old snapshot as "live" counts or actionable dispatch.
  const liveCurrent = !!live.data && !live.error;
  const demandCurrent = !!demand.data && !demand.error;
  const rows = liveCurrent ? live.data! : [];
  const alerts = rows.filter(o => Boolean(attention(o, now)));
  const sos = rows.filter(o => o.is_sos);
  const searching=rows.filter(o=>o.status==='searching');
  const ownerWaiting=rows.filter(o=>o.status==='awaiting_owner');
  const needle = query.trim().toLocaleLowerCase('ru-RU');
  const shown = rows
    .filter(o => (view === 'all' || (view === 'alerts' && !!attention(o, now))
      || (view === 'sos' && o.is_sos)
      || (view === 'searching' && o.status==='searching') || (view==='owner'&&o.status==='awaiting_owner'))
      && (!needle || [String(o.number), o.client_name, o.performer_name, o.address, o.zone, o.service]
        .some(value => String(value ?? '').toLocaleLowerCase('ru-RU').includes(needle))))
    .sort((a,b)=>compareQueue(a,b,now));
  const preview=unresolvedWindow(demandCurrent?demand.data:null);
  const total=activeWindow(rows);
  return <div className="dispatcher-desk">
    <div className="dispatcher-title">
      <div><span className="label">Оперативное управление · все доступные регионы</span>
        <h2>Диспетчерская</h2>
        <p className="note">Всё важное на одном экране: ожидание, SOS, исполнители и проблемные обращения. Все действия выполняются в существующей карточке заявки с историей.</p></div>
      <button className="btn ghost" type="button" onClick={refresh}>Обновить данные</button>
    </div>
    {(live.error || demand.error) && <div className="banner warn stack" role="alert">
      <span>Не удалось подтвердить свежие данные: {live.error ?? demand.error}. Затронутые показатели скрыты до успешной загрузки.</span>
      <button type="button" className="btn ghost small" onClick={refresh}>Повторить запросы к серверу</button>
    </div>}
    <div className="dispatcher-metrics" aria-label="Состояние заявок">
      {([
        ['all','Показано открытых',rows.length],
        ['alerts','Проверить',alerts.length],
        ['sos','SOS',sos.length],
        ['searching','Ищут исполнителя',searching.length],
        ['owner','Ждут владельца',ownerWaiting.length],
      ] as [View,string,number][]).map(([key,label,count]) =>
        <button type="button" key={key} className={'dispatcher-metric' + (key === view ? ' selected' : '')}
          aria-pressed={view === key} onClick={() => setView(key)}>
          <small>{label}</small><strong>{liveCurrent ? count : '—'}</strong>
        </button>)}
    </div>
    <div className="dispatcher-tools">
      <label className="dispatcher-search">
        <span className="sr-only">Найти заявку по номеру, имени или месту</span>
        <input className="field" type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Номер заявки, клиент, исполнитель, место"/>
      </label>
      <span className="note">Последняя попытка: {lastAttempt?snapshotTime(lastAttempt):'при открытии'} · повтор каждые 30 сек.</span>
    </div>
    <p className="note" role="status">{live.loading?'Обновляем активные заявки…':liveRead.data?'Активные заявки: '+snapshotTime(liveRead.data.at):'Актуальный снимок недоступен'}</p>
    {liveCurrent&&<p className="note">{total===null?'Показано '+rows.length+'; полнота выборки не подтверждена.':`Показано ${rows.length} из ${total} активных заявок.`} Фильтры и счётчики относятся к показанному окну.</p>}
    {!liveCurrent ? <Loading error={live.error} /> : shown.length === 0 ?
      <div className="empty">{rows.length ? 'По выбранному фильтру заявок нет.' : 'Сейчас активных заявок нет.'}</div> :
      <div className="dispatcher-table-wrap" ref={liveRegion} tabIndex={-1} onFocusCapture={e=>{const el=e.target as HTMLElement;restoreOrderFocus.current=el.dataset.dispatchOrder??null;}} onBlurCapture={e=>{if(e.relatedTarget&&e.relatedTarget!==document.body)restoreOrderFocus.current=null;}}>
        <p className="note dispatcher-scroll-hint">На узком экране каждая заявка показана отдельной компактной карточкой.</p>
        <div className="dispatcher-table-scroll" role="region" aria-label="Таблица активных заявок — прокрутка по горизонтали" tabIndex={0}>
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
              <td><a className="btn small" data-dispatch-order={o.id} href={'#/order/'+encodeURIComponent(o.id)} aria-label={'Открыть заявку №'+o.number}>Открыть</a></td>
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
        <p className="note" role="status">{demand.loading?'Обновляем историю…':demandRead.data?'История: '+snapshotTime(demandRead.data.at):'История недоступна'}</p>
        {!demandCurrent?<Loading error={demand.error}/>:<>
          <p className="note">{preview.complete?`Показано ${preview.items.length} из ${preview.total}`:'Показана часть общей выборки; полный остаток неизвестен.'}</p>
          {preview.items.length===0&&<span className="note">{preview.complete?'Необработанных обращений нет.':'В показанной части обращений нет; очередь может быть неполной.'}</span>}
          {preview.items.map(o=><a key={o.id} href={'#/order/'+encodeURIComponent(o.id)} className="list-item" aria-label={'Открыть заявку №'+o.number}>
            <b>№{o.number} · {service(o.service)}</b>
            <span className="note">{queueAddress(o.address)} · {o.review_state==='investigating'?'В разборе':'Открыто'} · Открыть ›</span>
          </a>)}
        </>}
      </section>
      <section className="card stack">
        <b>Быстрые действия диспетчера</b>
        <a className="btn ghost" href="#/admin/section/search">Найти клиента или заявку</a>
        <a className="btn ghost" href="#/admin/section/dispatch">Распределение вызовов</a>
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
