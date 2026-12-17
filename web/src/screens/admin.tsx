import '../adminExperience.css';
import { ApprovedEmptyScene } from '../approvedEmptyScene.tsx';
import { AdminServices } from './base.tsx';
import { ModQueue } from './moderation.tsx';
import { AdminSummary } from './adminSummary.tsx';
import { AdminCaseCenter } from './adminCaseCenter.tsx';
import { DispatcherDesk } from './DispatcherDesk.tsx';
import { EcuAdminStations } from './ecuHandoffs.tsx';
import {rawWholeNumber} from './plannedVisitRecovery20261209.ts';
import { AdminSettings } from './adminSettings.tsx';
import { AdminDiagnostics } from './adminDiagnostics.tsx';
import { AdminTechnicalOverview } from './adminTechnicalOverview.tsx';
import { AdminTechBaseMaterialGaps } from './adminTechBaseMaterialGaps.tsx';
import { AdminAccountAccess } from './adminAccountAccess.tsx';
import { AdminRegistry } from './adminRegistry.tsx';
import { AdminGlobalSearch } from './adminGlobalSearch20261213.tsx';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import { AdminServiceFinance } from './adminServiceFinance.tsx';
import { AdminLedgerReconciliation } from './adminLedgerReconciliation.tsx';
import { useState, useEffect, useRef } from 'react';
import { SupportQueue } from './support.tsx';
import { Stats } from './stats.tsx';
import { OpsDashboard, WorkerCommunications } from './ops.tsx';
import { VehicleServicesQueue } from './vehicleServicesAdmin.tsx';
import { get, post, put, rub, fmtPhone, fmtTime, authedImage, ApiError } from '../api.ts';
import { STATUS, SERVICES, LINE } from '../dict.ts';
import { useLoad, useAction, Loading, useMe } from '../ui.tsx';
import { Markdown } from '../markdown.tsx';
import { validBoundary, firstMoscowPublicationDay, offerMoscowTime, validOfferDate, validOfferVersion, validOfferEdition, type OfferDraft, type PublicationBoundary } from './adminOfferStatsQa20261210.ts';
import { TRAKBOT_TERMS, type TrakBotOfferAudience } from '../trakbotTerms.ts';

type AdminSection = 'ecu' | 'cases' | 'stats' | 'search' | 'support' | 'verify' | 'people' | 'access' | 'orders' | 'dispatch' | 'payments' | 'offers' | 'flagged' | 'bases' | 'queue' | 'summary' | 'settings' | 'demand' | 'announcements' | 'vehicleServices' | 'diagnostics' | 'serviceFinance' | 'registry';
type AdminNavItem = { id: AdminSection; name: string; description: string; symbol: string };
const ADMIN_GROUPS: { name: string; items: AdminNavItem[] }[] = [
  { name: 'Операционная работа', items: [
    { id: 'queue', name: 'Модерация', description: 'Очередь проверок и обращений', symbol: '01' },
    { id: 'summary', name: 'Сводка', description: 'Общее состояние платформы', symbol: '02' },
    { id: 'cases', name: 'Заявки и мультизаявки', description: 'Номера, история, модерация и расчёты', symbol: '03' },
    { id: 'orders', name: 'Все заказы', description: 'Отдельные рабочие заказы исполнителей', symbol: '03+' },
    { id: 'dispatch', name: 'Распределение', description: 'Назначения и управление вызовами', symbol: '04' },
    { id: 'demand', name: 'Проблемные заявки', description: 'Найти и устранить задержки', symbol: '05' },
    { id: 'support', name: 'Обращения', description: 'Поддержка пользователей и партнёров', symbol: '06' },
  ] },
  { name: 'Люди и партнёры', items: [
    { id: 'registry', name: 'Единая база', description: 'Компании, водители, мастера, эвакуаторы, СТО — поиск, регионы, CSV', symbol: 'CRM' },
    { id: 'search', name: 'Поиск', description: 'Люди, заявки и история', symbol: '07' },
    { id: 'people', name: 'Все люди', description: 'Пользователи и их права', symbol: '08' },
    { id: 'access', name: 'Регистрация и доступы', description: 'Создать учётную запись, выбрать роли и передать проблему разработчику', symbol: '08+' },
    { id: 'verify', name: 'Проверка', description: 'Документы и допуск исполнителей', symbol: '09' },
    { id: 'bases', name: 'Рембазы', description: 'Партнёрские станции ремонта', symbol: '10' },
    { id: 'ecu', name: 'Стационарные ЭБУ', description: 'Проверка адресов ремонтников электронных блоков', symbol: '10+' },
    { id: 'vehicleServices', name: 'Страхование и ТО', description: 'Заявки и контроль партнёров', symbol: '11' },
  ] },
  { name: 'Финансы и документы', items: [
    { id: 'serviceFinance', name: 'Счета и выплаты СТО', description: 'Поступления, возвраты и две независимые комиссии', symbol: 'СТО' },
    { id: 'payments', name: 'Деньги', description: 'Комиссии, отчёты и выплаты', symbol: '12' },
    { id: 'offers', name: 'Оферты', description: 'Документы для пользователей', symbol: '13' },
    { id: 'announcements', name: 'Объявления и комиссии', description: 'Оповещения и условия работы', symbol: '14' },
  ] },
  { name: 'Контроль платформы', items: [
    { id: 'stats', name: 'Статистика', description: 'Реальные показатели сервиса', symbol: '15' },
    { id: 'flagged', name: 'Подозрительное', description: 'Сигналы и проверки безопасности', symbol: '16' },
    { id: 'diagnostics', name: 'Журнал ошибок', description: 'Сбои, фильтры и выгрузка CSV', symbol: '18' },
    { id: 'settings', name: 'Настройки', description: 'Параметры системы, расчётов и реквизиты', symbol: '17' },
  ] },
];
const ADMIN_SECTIONS: AdminSection[] = ADMIN_GROUPS.flatMap(group => group.items.map(item => item.id));
// Search vocabulary is not a new navigation entry or permission.
const ADMIN_SEARCH_ALIASES: Partial<Record<AdminSection,string>> = {
  vehicleServices: 'осаго каско техосмотр технический осмотр страховой полис страховка страховки',
  access: 'выдать права выдача прав назначить роль назначение ролей предоставление доступа',
  diagnostics: 'ошибки сбой сбои журнал ошибок',
  support: 'тикет тикеты обращения поддержка',
  dispatch: 'диспетчер диспетчеризация распределение вызовов',
};
const normalizeAdminSearch=(value:string)=>value.toLocaleLowerCase('ru-RU').replace(/ё/g,'е').trim().replace(/\s+/g,' ');
const adminSearchWords=(value:string)=>normalizeAdminSearch(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function adminSearchRank(item:AdminNavItem, query:string):number {
  const name=normalizeAdminSearch(item.name);
  const description=normalizeAdminSearch(item.description);
  const aliases=normalizeAdminSearch(ADMIN_SEARCH_ALIASES[item.id]??'');
  const words=adminSearchWords(query);
  if(!words.length)return 0;
  if(name===query)return 1000;
  const nameWords=adminSearchWords(name), aliasWords=adminSearchWords(aliases), descriptionWords=adminSearchWords(description);
  let score=0;
  for(const word of words){
    if(nameWords.includes(word))score+=100;
    else if(aliasWords.includes(word))score+=80;
    else if(descriptionWords.includes(word))score+=60;
    else if(word.length>=3&&name.includes(word))score+=30;
    else if(word.length>=3&&aliases.includes(word))score+=20;
    else if(word.length>=3&&description.includes(word))score+=10;
    else return 0;
  }
  return score/words.length;
}
function filterAdminGroups(query:string){
  if(!query)return ADMIN_GROUPS;
  return ADMIN_GROUPS.map(group=>{
    const ranked=group.items.map(item=>({item,score:adminSearchRank(item,query)}))
      .filter(entry=>entry.score>0).sort((a,b)=>b.score-a.score);
    return {name:group.name,items:ranked.map(entry=>entry.item),score:ranked[0]?.score??0};
  }).filter(group=>group.score>0).sort((a,b)=>b.score-a.score);
}


// The browser history carries only an opaque marker; typed filters stay in
// bounded memory and are discarded on session changes or a full reload.
const adminNavMemory = new Map<string,{account:string;hash:string;filter:string}>();
let adminPendingFocus:{account:string;hash:string}|null=null;
const adminHistoryMarker='traksosAdminSectionNav';
if(typeof window!=='undefined')window.addEventListener('traksos-auth-session-change',()=>{
  adminNavMemory.clear();adminPendingFocus=null;
});
function restoreAdminSearch(account:string|null){
  const key=history.state?.[adminHistoryMarker];
  const saved=typeof key==='string'?adminNavMemory.get(key):undefined;
  return saved&&saved.account===account&&saved.hash===location.hash?saved:null;
}
function rememberAdminSearch(account:string,filter:string){
  const state=history.state&&typeof history.state==='object'?{...history.state}:{};
  const previous=state[adminHistoryMarker];
  if(typeof previous==='string')adminNavMemory.delete(previous);
  delete state[adminHistoryMarker];
  if(filter.trim()){
    const key=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    adminNavMemory.set(key,{account,hash:location.hash,filter});
    if(adminNavMemory.size>40){
      const oldest=adminNavMemory.keys().next().value;
      if(oldest!==undefined)adminNavMemory.delete(oldest);
    }
    state[adminHistoryMarker]=key;
  }
  history.replaceState(state,'');
}

export function Admin(props: { initialSection?: string }) {
  const account=useMe()?.me?.id??null;
  return <ScopedAdmin key={account??''} {...props} account={account}/>;
}
function ScopedAdmin({ initialSection, account }: { initialSection?: string; account:string|null }) {
  const [tab, setTab] = useState<AdminSection>(() =>
    ADMIN_SECTIONS.includes(initialSection as AdminSection) ? initialSection as AdminSection : 'summary');
  const [restored]=useState(()=>restoreAdminSearch(account));
  const [navOpen, setNavOpen] = useState(!!restored);
  const [filter, setFilter] = useState(restored?.filter??'');
  const invalidated=useRef(false);
  useEffect(()=>{
    const clear=()=>{invalidated.current=true;setFilter('');setNavOpen(false);};
    window.addEventListener('traksos-auth-session-change',clear);
    return ()=>window.removeEventListener('traksos-auth-session-change',clear);
  },[]);
  const searchRef=useRef<HTMLInputElement>(null);
  const workRef=useRef<HTMLElement>(null);
  const dispatchSettings=useRef<HTMLDetailsElement>(null);
  const navToggle=useRef<HTMLButtonElement>(null);
  const openDispatchSettings=()=>{
    const details=dispatchSettings.current;
    const summary=details?.querySelector('summary');
    if(!details||!summary)return;
    details.open=true;
    summary.focus({preventScroll:true});
    summary.scrollIntoView({block:'center',inline:'nearest'});
  };
  const focusWork=()=>{
    const section=workRef.current;
    const heading=section?.querySelector<HTMLElement>('.admin-stage-head h2');
    const target=heading?.getClientRects().length?heading:section;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',inline:'nearest'});
  };
  useEffect(()=>{
    const focusSearch=!!restored&&restored.account===account&&restored.hash===location.hash;
    const focusSection=adminPendingFocus?.account===account&&adminPendingFocus?.hash===location.hash;
    adminPendingFocus=null;
    if(!focusSearch&&!focusSection)return;
    const frame=requestAnimationFrame(()=>{
      if(invalidated.current)return;
      if(focusSearch){
        searchRef.current?.focus({preventScroll:true});
        searchRef.current?.scrollIntoView({block:'center',inline:'nearest'});
      }else focusWork();
    });
    return ()=>cancelAnimationFrame(frame);
  },[account,restored]);
  const selected = ADMIN_GROUPS.flatMap(group => group.items).find(item => item.id === tab)!;
  const search = normalizeAdminSearch(filter);
  const groups = filterAdminGroups(search);
  const navigate = (id: AdminSection) => {
    // Route changes already remount Admin with a fresh initialSection in main.tsx.
    // Do not render a temporary tab before changing the hash: fast input would be
    // detached during that second mount (admin search losing what was typed).
    const target='#/admin/section/'+id;
    setNavOpen(false);
    if(location.hash===target){
      requestAnimationFrame(focusWork);
      return;
    }
    if(account&&!invalidated.current){
      try{rememberAdminSearch(account,filter);}catch{/* Navigation must work even when history writes are unavailable. */}
      adminPendingFocus={account,hash:target};
    }
    location.hash=target;
  };
  return (
    <main className="admin-workspace">
      {/* The original landing hero is never repeated inside a selected admin
          work section: that section already has its own title and actions. */}
      {!initialSection && <section className="admin-command-hero">
        <div className="admin-command-art" aria-hidden="true"><span>◈</span><i/><i/><i/></div>
        <span className="admin-command-eyebrow">TRAKSOS · ОПЕРАЦИОННЫЙ ЦЕНТР</span>
        <h1>Рабочий стол</h1>
        <p>Заявки, партнёры, страхование, финансы и качество сервиса — в одном рабочем пространстве.</p>
        <div className="and20-admin-actions" aria-label="Основные действия администратора">
          {([
            ['demand','Проблемные заявки'],['verify','Проверка партнёров'],
            ['support','Обращения'],['registry','Реестр пользователей'],
          ] as [AdminSection,string][]).map(([id,label])=><button key={id} type="button"
            className="and20-admin-action" onClick={()=>navigate(id)}>{label}<span aria-hidden="true">›</span>
          </button>)}
        </div>
        <div className="admin-command-actions">
          <button type="button" className="btn" onClick={() => navigate('summary')}>Общая сводка</button>
          <a className="btn ghost" href="#/admin/test-center">Тестирование кабинетов ролей</a>
        </div>
      </section>}
      <div className="admin-shell">
        <button ref={navToggle} type="button" className="admin-nav-toggle" aria-controls="admin-section-navigation"
          aria-expanded={navOpen} onClick={() => setNavOpen(open => !open)}>
          <span><small>Разделы управления</small><b>{selected.name}</b></span>
          <span aria-hidden="true">{navOpen ? '−' : '+'}</span>
        </button>
        <nav id="admin-section-navigation" className={'admin-navigation' + (navOpen ? ' expanded' : '')}
          aria-label="Разделы администрации" onKeyDown={event=>{
            const toggle=navToggle.current;
            if(event.key!=='Escape'||!navOpen||!toggle?.getClientRects().length)return;
            event.preventDefault();event.stopPropagation();setNavOpen(false);
            toggle.focus({preventScroll:true});toggle.scrollIntoView({block:'center',inline:'nearest'});
          }}>
          <div className="admin-nav-intro"><b>Управление TrakSOS</b><span>Все рабочие инструменты в одном месте</span></div>
          <label className="admin-nav-search"><span className="label">Быстрый поиск раздела</span>
            <input className="field" type="search" placeholder="Например, заявки или страхование"
              ref={searchRef} aria-label="Поиск раздела администрации" value={filter} onChange={event => setFilter(event.target.value)} />
          </label>
          {groups.map(group => <section className="admin-nav-group" key={group.name}>
            <h2>{group.name}</h2>
            {group.items.map(item => <button key={item.id} type="button"
              className={'admin-nav-item' + (tab === item.id ? ' active' : '')}
              aria-label={item.name} aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => navigate(item.id)}>
              <span className="admin-nav-symbol" aria-hidden="true">{item.symbol}</span>
              <span className="admin-nav-item-copy"><b>{item.name}</b><small>{item.description}</small></span>
              <span className="admin-nav-chevron" aria-hidden="true">›</span>
            </button>)}
          </section>)}
          {groups.length === 0 && <p className="admin-nav-no-results">Ничего не найдено. Попробуйте другое слово.</p>}
        </nav>
        <section ref={workRef} tabIndex={-1} className="admin-stage" aria-label={'Рабочий раздел: ' + selected.name}>
          <header className="admin-stage-head">
            <span className="admin-stage-kicker">РАБОЧИЙ РАЗДЕЛ · TRAKSOS</span>
            <h2 tabIndex={-1}>{selected.name}</h2>
            <p>{selected.description}</p>
          </header>
          <div className="admin-stage-content">
            {tab === 'stats' && <Stats />}
            {tab === 'demand' && <OpsDashboard />}
            {tab === 'announcements' && <WorkerCommunications />}
            {tab === 'registry' && <AdminRegistry />}
            {tab === 'search' && <AdminGlobalSearch />}
            {tab === 'support' && <SupportQueue />}
            {tab === 'verify' && <Verify />}
            {tab === 'bases' && <AdminServices />}
            {tab === 'ecu' && <EcuAdminStations />}
            {tab === 'queue' && <ModQueue />}
            {tab === 'summary' && <AdminSummary />}
            {tab === 'vehicleServices' && <>
              <a className="btn ghost small" href="#/admin/section/access">Управлять регистрацией страховых агентов</a>
              <VehicleServicesQueue />
            </>}
            {tab === 'settings' && <AdminSettings />}
            {tab === 'offers' && <Offers />}
            {tab === 'people' && <People />}
            {tab === 'access' && <AdminAccountAccess />}
            {tab === 'cases' && <AdminCaseCenter />}
            {tab === 'orders' && <AllOrders />}
            {tab === 'dispatch' && <div className="stack">
              <DispatcherDesk onOpenSettings={openDispatchSettings}/>
              <details ref={dispatchSettings} className="card">
                <summary>Настройки распределения и торгов</summary>
                <Dispatch />
              </details>
            </div>}
            {tab === 'payments' && <Payments />}
            {tab === 'serviceFinance' && <AdminServiceFinance />}
            {tab === 'flagged' && <Flagged />}
            {tab === 'diagnostics' && <div className="stack">
              <details className="card">
                <summary>Техническое состояние платформы</summary>
                <AdminTechnicalOverview />
              </details>
              <AdminDiagnostics />
              <AdminTechBaseMaterialGaps />
            </div>}
          </div>
          <div className="admin-mobile-quick">
            <div className="admin-mobile-quick-heading"><b>Быстрые переходы</b><small>Частые задачи администратора</small></div>
            <div className="admin-mobile-quick-grid">
              {(['registry','access','verify','dispatch','payments','search','support','stats'] as AdminSection[]).map(id => {
                const item = ADMIN_GROUPS.flatMap(group => group.items).find(entry => entry.id === id)!;
                return <button type="button" key={id} aria-label={item.name}
                  className="admin-mobile-quick-item" onClick={() => navigate(id)}>
                  <span aria-hidden="true">{item.symbol}</span><b>{item.name}</b><i aria-hidden="true">›</i>
                </button>;
              })}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function People() {
  const [q, setQ] = useState('');
  const list = useLoad(() => get(`/api/admin/users?q=${encodeURIComponent(q)}`), [q]);
  const { busy, run } = useAction();
  const act = (path: string, body: unknown, text: string) => run(() => post(path, body), text).then((r) => r && list.reload());
  return (
    <div className="stack">
      <a className="btn ghost small" href="#/admin/section/access">+ Создать пользователя / сообщить разработчику</a>
      <input className="field" placeholder="Телефон или имя" value={q} onChange={(e) => setQ(e.target.value)} />
      {!list.data ? <Loading error={list.error} /> : list.data.map((u: any) => (
        <div key={u.id} className="card">
          <div className="between">
            <a href={`#/admin/user/${u.id}`}><b>{u.name ?? 'Без имени'} · {fmtPhone(u.phone)}</b></a>
            {u.status === 'blocked' && <span className="pill bad">Заблокирован</span>}
          </div>
          <span className="note">{u.roles.join(', ')}{u.kind ? ` · ${LINE[u.line_status] ?? ''} · проверка: ${u.verification}` : ''}{u.rating ? ` · ★ ${u.rating.toFixed(2)}` : ''}</span>
          <div className="row">
            {u.kind && u.verification !== 'approved' && <button className="btn small" disabled={busy} onClick={() => act(`/api/admin/performers/${u.id}/verify`, { decision: 'approved' }, 'Проверка пройдена')}>Одобрить</button>}
            {u.kind && u.verification === 'pending' && <a className="btn ghost small" href="#/admin/section/verify">Проверить документы / отказать с причиной</a>}
            {u.kind && <button className="btn ghost small" disabled={busy} onClick={() => act(`/api/admin/performers/${u.id}/priority`, { isPriority: !u.is_priority }, u.is_priority ? 'Убран из первых' : 'Теперь получает заявки первым')}>{u.is_priority ? '★ Первый в очереди' : 'Сделать первым в очереди'}</button>}
            <button className="btn bad small" disabled={busy} onClick={() => act(`/api/admin/users/${u.id}/block`, { blocked: u.status !== 'blocked' }, u.status === 'blocked' ? 'Разблокирован' : 'Заблокирован')}>{u.status === 'blocked' ? 'Разблокировать' : 'Заблокировать'}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function AllOrders() {
  const list = useLoad(() => get('/api/admin/orders'), [], (e) => e.type === 'order');
  if (!list.data) return (
    <section className="admin-orders-zero" role="status" aria-live="polite" aria-label={list.error ? 'Не удалось загрузить заказы' : 'Загрузка заказов'}>
      <ApprovedEmptyScene kind="orders" />
      <h3>{list.error ? 'Не удалось загрузить заказы' : 'Загружаем рабочие заявки'}</h3>
      <p className="note">{list.error ?? 'Проверяем актуальный список заказов исполнителей. Данные не заменяются демонстрационными.'}</p>
      <div className="admin-orders-actions">
        {list.error && <button type="button" className="btn" onClick={list.reload}>Повторить загрузку</button>}
        <a className="btn ghost" href="#/admin/section/cases">Заявки и мультизаявки</a>
      </div>
    </section>
  );
  if (list.data.length === 0) return (
    <section className="admin-orders-zero" role="status" aria-label="Нет заказов">
      <ApprovedEmptyScene kind="orders" />
      <h3>Заказов пока нет</h3>
      <p className="note">Когда появятся заказы исполнителей, здесь будут их номера, статусы и переходы в карточки. Данные не подменяются демонстрационными.</p>
      <div className="admin-orders-actions">
        <a className="btn" href="#/admin/section/cases">Открыть заявки и мультизаявки</a>
        <a className="btn ghost" href="#/admin/section/dispatch">Проверить распределение заявок</a>
      </div>
    </section>
  );
  return (
    <section className="admin-orders-list" aria-label="Список заказов">
      <header className="admin-orders-list-heading">
        <div><span className="admin-stage-kicker">АКТУАЛЬНЫЕ ДАННЫЕ</span><h3>Рабочие заказы исполнителей</h3></div>
        <span className="pill">{list.data.length} заказов</span>
      </header>
      <div className="admin-orders-list-items">{list.data.map((o: any) => (
        <a key={o.id} href={`#/order/${o.id}`} className="admin-order-item">
          <span className="admin-order-icon" aria-hidden="true">▣</span>
          <span className="admin-order-copy">
            <b>№{o.number} · {SERVICES[o.service]?.name ?? 'Заказ'}{o.is_sos ? ' · SOS' : ''}</b>
            <small>{fmtTime(o.created_at)} · {fmtPhone(o.client_phone)}{o.performer_name ? ` → ${o.performer_name}` : ''}</small>
          </span>
          <span className={`pill ${STATUS[o.status]?.tone}`}>{STATUS[o.status]?.name ?? o.status}</span>
          <span className="admin-order-chevron" aria-hidden="true">›</span>
        </a>
      ))}</div>
    </section>
  );
}

function Payments() {
  const settings = useLoad(() => get('/api/admin/settings'), []);
  const { busy, run } = useAction();
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [report, setReport] = useState<any[] | null>(null);
  if (!settings.data) return <Loading error={settings.error} />;
  const fees = settings.data.fees;

  return (
    <div className="stack">
      <div className="card">
        <b>Способы оплаты</b>
        <div className="banner warn">Реальные банковские платежи ещё не подключены. Тестовые списания и счета не разрешается выдавать за полученные деньги.</div>
        <div className="sum"><span>СБП / карта</span><b>Не подключено</b></div>
        <div className="sum"><span>Счета компаний</span><b>Подготовка документов через Точку, без приёма платежей</b></div>
        <div className="note">Наличные для новых заказов исключены. Подключение оплаты требует отдельного банковского и юридического выпуска, а не переключателя администратора.</div>
      </div>
      <div className="card">
        <b>Комиссии</b>
        <div className="sum"><span>Сбор с клиента</span><span>{fees.clientFeePct}%</span></div>
        <div className="sum"><span>Вознаграждение с исполнителя</span><span>{fees.performerCommissionPct}%</span></div>
        <div className="note">Исторические задолженности доступны в учёте, но новые наличные заказы не создаются.</div>
        <FeesEditor fees={fees} onDone={settings.reload} />
      </div>
      <div className="card">
        <b>Выплаты исполнителям</b>
        <div className="banner warn">Автоматические банковские выплаты ещё не подключены. Отправка заблокирована: тестовые суммы нельзя отмечать реальными переводами.</div>
      </div>
      <AdminLedgerReconciliation />
      <div className="card">
        <b>Отчёт агента</b>
        <div className="compose">
          <input className="field" value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="ГГГГ-ММ" />
          <button className="btn small" disabled={busy} onClick={async () => { const r = await run(() => get(`/api/admin/agent-report?period=${period}`)); if (r) setReport(r); }}>Собрать</button>
        </div>
        {report && (report.length === 0 ? <span className="note">За этот месяц завершённых заявок нет</span> : report.map((r) => (
          <div key={r.performer_id} className="stack" style={{ gap: 4 }}>
            <b>{r.name ?? 'Исполнитель'} · ИНН {r.inn ?? '—'}</b>
            <div className="sum"><span>Заявок (наличными)</span><span>{r.orders} ({r.cash_orders})</span></div>
            <div className="sum"><span>Сумма услуг исполнителя</span><span>{rub(r.principal_amount)}</span></div>
            <div className="sum"><span>Вознаграждение агента</span><span>{rub(r.online_commission + r.cash_commission)}</span></div>
            <div className="sum"><span>Перечислено исполнителю</span><span>{rub(r.to_performer)}</span></div>
          </div>
        )))}
      </div>
    </div>
  );
}

export function Flagged() {
  const list = useLoad(() => get('/api/admin/chat/flagged'), []);
  if (!list.data) return <Loading error={list.error} />;
  if (!list.data.length) return <div className="empty">Ничего подозрительного</div>;
  return (
    <div className="rows">
      {list.data.map((m: any) => (
        <a key={m.id} href={`#/order/${m.order_id}`} className="list-item">
          <div className="stack" style={{ gap: 2 }}>
            <span>{m.body}</span>
            <span className="note">{fmtTime(m.created_at)} · {m.phone ? fmtPhone(m.phone) : ''}</span>
          </div>
        </a>
      ))}
    </div>
  );
}

type DispatchSnapshot={priorityFirst:boolean;ringSeconds:number;auctionMinutes:number;sosAuctionSeconds:number;offerFloor:number;offerCeil:number};
async function readDispatchSnapshot():Promise<DispatchSnapshot>{
  const response=await get('/api/admin/settings/dispatch/compare');
  const d=response?.dispatch;
  if(!d||Array.isArray(d)||typeof d.priorityFirst!=='boolean'||
    ![d.ringSeconds,d.auctionMinutes,d.sosAuctionSeconds,d.offerFloor,d.offerCeil].every(Number.isFinite))
    throw Error('Некорректный ответ настроек распределения');
  return d;
}
function Dispatch() {
  const {me}=useMe();
  return <DispatchForAdmin key={me?.id??'signed-out'}/>;
}
function DispatchForAdmin(){
  const settings = useLoad(readDispatchSnapshot,[]);
  const { busy, run } = useAction();
  const labels={auctionMinutes:'Обычная заявка, мин',sosAuctionSeconds:'SOS, секунд',offerFloor:'Пол цены, % обычной',offerCeil:'Потолок, %'} as const;
  type Field=keyof typeof labels;
  const [draft,setDraft]=useState<Partial<Record<Field,{text:string;expected:number}>>>({});
  const [issue,setIssue]=useState('');
  const [checked,setChecked]=useState(false);
  const [rechecking,setRechecking]=useState(false);
  const [uncertain,setUncertain]=useState<'priority'|'compare'|null>(null);
  const operationLock=useRef(false);
  const generation=useRef(0);
  useEffect(()=>{
    generation.current++;operationLock.current=false;
    setDraft({});setRechecking(false);setUncertain(null);
    return ()=>{generation.current++;};
  },[]);
  const readSettings=async()=>{
    if(operationLock.current)return;
    const owner=generation.current;
    operationLock.current=true;setRechecking(true);
    try{
      if(!settings.data||settings.error){await settings.reload();return;}
      const latest=await readDispatchSnapshot();
      if(generation.current===owner){settings.setData(latest);setChecked(true);}
    }catch{if(generation.current===owner){setChecked(false);setIssue('Не удалось перечитать настройки. Черновик сохранён.');}}
    finally{if(generation.current===owner){operationLock.current=false;setRechecking(false);}}
  };
  if (!settings.data||settings.error) return <div className="stack">
    {settings.error?<div role="alert" className="banner warn">{settings.error}</div>:<Loading/>}
    {uncertain&&<p role="status" className="note">Результат записи не подтверждён. Новые изменения заблокированы до проверки настроек.</p>}
    {settings.error&&<button type="button" className="btn ghost" disabled={rechecking||busy} onClick={()=>void readSettings()}>Повторить загрузку настроек</button>}
  </div>;
  const d = settings.data;
  const keys=Object.keys(labels) as Field[];
  const factor=(k:Field)=>k==='offerFloor'||k==='offerCeil'?100:1;
  const display=(k:Field,value:number)=>String(Math.round(value*factor(k)));
  const input=(k:Field)=>draft[k]?.text??display(k,d[k]);
  const edited=keys.filter(k=>draft[k]&&input(k)!==display(k,draft[k]!.expected));
  const blocked=busy||rechecking||!!uncertain;
  const save = async (target:string,patch:unknown,text:string,clearDraft:boolean)=>{
    if(operationLock.current||blocked)return;
    const owner=generation.current;
    operationLock.current=true;setRechecking(true);setChecked(false);
    try{
      const result=await run(async()=>{
        try{await put(target,patch);return true;}
        catch(e){
          if(generation.current===owner)setIssue(e instanceof ApiError&&e.code==='settings_changed'
            ?'Другой администратор изменил одно из полей. Ваши значения не сохранены.'
            :'Результат сохранения не подтверждён. Не отправляйте ту же правку вслепую.');
          throw e;
        }
      },text);
      if(generation.current!==owner)return;
      if(result===true){if(clearDraft)setDraft({});await settings.reload();}
      else {
        setUncertain(clearDraft?'compare':'priority');
        if(!clearDraft)await settings.reload();
      }
    }finally{if(generation.current===owner){operationLock.current=false;setRechecking(false);}}
  };
  const ranges={auctionMinutes:[1,Number.MAX_SAFE_INTEGER],sosAuctionSeconds:[30,Number.MAX_SAFE_INTEGER],offerFloor:[50,100],offerCeil:[100,200]} as const;
  const parsed=(k:Field)=>rawWholeNumber(input(k),ranges[k][0],ranges[k][1]);
  const valid=edited.every(k=>parsed(k)!==null);
  const saveDraft=()=>{
    if(!valid||!edited.length)return;
    const patch=Object.fromEntries(edited.map(k=>[k,parsed(k)!/factor(k)]));
    const expected=Object.fromEntries(edited.map(k=>[k,draft[k]!.expected]));
    void save('/api/admin/settings/dispatch/compare',{patch,expected},'Сохранено',true);
  };

  return (
    <div className="stack">
      {uncertain&&<div className="banner warn stack" role="alert">
        <span>{issue} Сначала перечитайте настройки; повтор автоматически не отправляется.</span>
        {checked&&edited.length>0&&<div>{edited.map(k=><div key={k}>{labels[k]}: сейчас <b>{display(k,d[k])}</b> · в черновике {input(k)}</div>)}</div>}
        <button type="button" className="btn ghost small" disabled={rechecking||busy} onClick={()=>void readSettings()}>Перечитать настройки</button>
        {(checked||uncertain==='priority')&&<button type="button" className="btn ghost small" disabled={rechecking||busy}
          onClick={()=>{
            if(operationLock.current)return;
            if(uncertain==='priority'){
              if(!window.confirm('Проверили текущее состояние? Разрешить новое изменение?'))return;
            }else{
              if(edited.length&&!window.confirm('Сбросить черновик и открыть актуальные настройки?'))return;
              setDraft({});
            }
            setUncertain(null);setIssue('');setChecked(false);
          }}>
          {uncertain==='priority'?'Разрешить новое изменение':edited.length?'Сбросить черновик и продолжить':'Продолжить с актуальными настройками'}
        </button>}
      </div>}
      {rechecking&&<p role="status" className="note">Сверяем настройки распределения…</p>}
      <button className="opt" aria-pressed={d.priorityFirst} disabled={blocked}
        onClick={() => save('/api/admin/settings/dispatch',{ priorityFirst: !d.priorityFirst }, d.priorityFirst ? 'Заявки сразу идут на общие торги' : 'Заявки сначала звонят вам', false)}>
        <div className="between"><b>Сначала заявки нам</b><span className={`pill ${d.priorityFirst ? 'good' : ''}`}>{d.priorityFirst ? 'Включено' : 'Выключено'}</span></div>
        <small>{d.priorityFirst
          ? `Каждая заявка сначала ${d.ringSeconds} секунд звонит исполнителям с пометкой «Первый в очереди» (вкладка «Люди»), потом уходит на торги.`
          : 'Заявки сразу уходят на общие торги — вы откликаетесь наравне со всеми. Удобно на старте, чтобы мастера получали заказы и оставались на площадке.'}</small>
      </button>

      <div className="card">
        <b>Торги</b>
        <div className="grid2">{keys.map(k=><label key={k} className="stack" style={{gap:6}}>
          <span className="label">{labels[k]}</span>
          <input className="field" inputMode="numeric" value={input(k)} disabled={blocked}
            aria-invalid={parsed(k)===null} onChange={event=>{
              const text=event.currentTarget.value;
              setDraft(old=>({...old,[k]:{text,expected:old[k]?.expected??d[k]}}));
            }}/>
          {parsed(k)===null&&<span className="note">Введите целое число {k==='offerFloor'?'50–100':k==='offerCeil'?'100–200':'не меньше '+ranges[k][0]}.</span>}
        </label>)}</div>
        {!valid&&<span role="status" className="note">Исправьте выделенные поля, чтобы сохранить настройки.</span>}
        <span className="note">SOS: исполнитель выбирается клиентом. Окончание времени сбора предложений не означает автоназначение. Пол не даёт цене упасть до дна.</span>
        <button className="btn" disabled={blocked||!edited.length||!valid} onClick={saveDraft}>Сохранить</button>
      </div>
    </div>
  );
}

// Проверка исполнителей -------------------------------------------------------

export function Verify() {
  const q = useLoad(() => get('/api/admin/verification'), [], (e) => e.type === 'verification_queue');
  if (q.error) return <div className="empty" role="alert">{q.error}<button className="btn ghost" onClick={()=>void q.reload()}>Повторить загрузку</button></div>;
  if (!q.data) return <Loading />;
  if (!q.data.length) return <div className="empty">Нет документов, ожидающих проверки</div>;
  return <div className="stack">{q.data.map((u: any) => <VerifyCard key={u.id} u={u} onDone={q.reload} />)}</div>;
}

const KIND_NAMES: Record<string, string> = { master: 'Мастер', tow: 'Эвакуатор', service: 'Сервис', ecu: 'Блоки управления' };

function VerifyCard({ u, onDone }: { u: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const [reason, setReason] = useState('');
  const [reviewedFlags,setReviewedFlags]=useState('');
  const flagKey=JSON.stringify(u.flags);
  const flagsAcknowledged=!u.flags.length||reviewedFlags===flagKey;
  const allOk = u.docs.length > 0 && u.missing.length === 0 && u.docs.every((d: any) => d.status === 'approved');
  return (
    <div className="card">
      <div className="between">
        <b>{u.name ?? 'Без имени'} · {fmtPhone(u.phone)}</b>
        <span className="pill">{KIND_NAMES[u.kind] ?? u.kind}</span>
      </div>
      <span className="note">
        Отправил {fmtTime(u.submitted_at)} · {u.tax_status === 'self_employed' ? 'самозанятый' : u.tax_status === 'ip' ? 'ИП' : 'статус не указан'}{u.inn ? `, ИНН ${u.inn}` : ''}
        {u.car ? ` · ${u.car.brand}${u.car.color ? ', ' + u.car.color : ''}, ${u.car.plate}` : ''}
      </span>
      {u.flags.map((f: string) => <span key={f} className="pill bad" style={{ alignSelf: 'flex-start' }}>⚠ {f}</span>)}
      {!!u.flags.length&&<label className="row"><input type="checkbox" checked={flagsAcknowledged} onChange={e=>setReviewedFlags(e.target.checked?flagKey:'')}/> Я проверил указанные замечания</label>}
      {u.missing.length > 0 && <span className="err">Нет фото: {u.missing.join(', ')}</span>}
      {u.docs.map((d: any) => <DocReview key={d.id} d={d} onDone={onDone} />)}
      <input className="field" placeholder="Причина отказа — исполнитель её увидит" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="grid2">
        <button className="btn bad" disabled={busy || reason.trim().length < 3} onClick={() =>
          run(() => post(`/api/admin/performers/${u.id}/verify`, { decision: 'rejected', note: reason.trim() }), 'Отказано').then((r) => r && onDone())}>Отказать</button>
        <button className="btn good" disabled={busy || !allOk || !flagsAcknowledged} onClick={() =>
          run(() => post(`/api/admin/performers/${u.id}/verify`, { decision: 'approved' }), 'Одобрен — может выходить на линию').then((r) => r && onDone())}>Одобрить</button>
      </div>
      {!allOk && <span className="note">«Одобрить» станет доступна, когда все фото приняты.</span>}
    </div>
  );
}

function DocReview({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const [src, setSrc] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  const [note, setNote] = useState('');
  const [retake, setRetake] = useState(false);
  const [photoError,setPhotoError]=useState(false);
  const [photoReady,setPhotoReady]=useState(false);
  const [retryPhoto,setRetryPhoto]=useState(0);
  useEffect(() => {
    let url: string | null = null;
    let active=true;
    const controller=new AbortController();
    setSrc(null);setPhotoError(false);setPhotoReady(false);
    authedImage(`/api/documents/${d.id}/file`,{signal:controller.signal}).then(x=>{
      if(!active){URL.revokeObjectURL(x);return;}
      url=x;setSrc(x);
    }).catch(()=>{if(active)setPhotoError(true);});
    return () => {active=false;controller.abort();if(url)URL.revokeObjectURL(url);};
  }, [d.id,retryPhoto]);
  const review = (status: 'approved' | 'rejected') =>
    run(() => post(`/api/admin/documents/${d.id}`, status === 'rejected' ? { status, note:note.trim() } : { status }), status === 'approved' ? 'Принято' : 'Попросили переснять').then((r) => r && onDone());
  return (
    <div className="stack" onFocusCapture={e=>keepQueueControlVisible(e.target as HTMLElement)} style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <div className="between">
        <b style={{ fontSize: 14 }}>{d.name}</b>
        <span className={`pill ${d.status === 'approved' ? 'good' : d.status === 'rejected' ? 'bad' : ''}`}>
          {d.status === 'approved' ? 'Принято' : d.status === 'rejected' ? 'Ждём новое фото' : 'Новое'}
        </span>
      </div>
      {d.status==='rejected'&&d.note&&<span className="note">Причина: {d.note}</span>}
      {photoError?<div role="alert">Не удалось открыть документ. <button className="btn ghost small" onClick={()=>setRetryPhoto(n=>n+1)}>Повторить загрузку фото</button></div>:!photoReady&&<span role="status">Загружаем фото…</span>}
      {src && !photoError && <img src={src} alt={d.name} onLoad={()=>setPhotoReady(true)} onError={()=>{setPhotoReady(false);setPhotoError(true);}} onClick={() => setBig(!big)} style={{ width: '100%', maxHeight: big ? 'none' : 180, objectFit: big ? 'contain' : 'cover', borderRadius: 10, cursor: 'zoom-in' }} />}
      {d.status === 'pending' && (retake ? (
        <div className="compose">
          <input className="field" placeholder="Что переснять: номер не читается…" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn small" disabled={busy || note.trim().length < 3} onClick={() => review('rejected')}>Отправить</button>
          <button className="btn ghost small" disabled={busy} onClick={()=>{setRetake(false);setNote('');}}>Отмена</button>
        </div>
      ) : (
        <div className="grid2">
          <button className="btn ghost small" onClick={() => setRetake(true)}>Переснять</button>
          <button className="btn small" disabled={busy||!photoReady||photoError} onClick={() => review('approved')}>Принять</button>
        </div>
      ))}
    </div>
  );
}

// Комиссии ---------------------------------------------------------------------

function FeesEditor({ fees, onDone }: { fees: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const [f, setF] = useState({ client: String(fees.clientFeePct), perf: String(fees.performerCommissionPct), debt: String(fees.cashDebtLimit / 100), free: fees.freeUntil ?? '' });
  const num = (v: string) => Number(v.replace(',', '.'));
  const valid = num(f.client) >= 0 && num(f.client) <= 30 && num(f.perf) >= 0 && num(f.perf) <= 30 && num(f.debt) >= 0;
  return (
    <div className="stack">
      <div className="grid2">
        <label className="stack" style={{ gap: 6 }}><span className="label">Сбор с клиента, %</span><input className="field" inputMode="decimal" value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} /></label>
        <label className="stack" style={{ gap: 6 }}><span className="label">С исполнителя, %</span><input className="field" inputMode="decimal" value={f.perf} onChange={(e) => setF({ ...f, perf: e.target.value })} /></label>
      </div>
      <div className="grid2">
        <label className="stack" style={{ gap: 6 }}><span className="label">Пауза при долге, ₽</span><input className="field" inputMode="numeric" value={f.debt} onChange={(e) => setF({ ...f, debt: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="stack" style={{ gap: 6 }}><span className="label">Без комиссии до</span><input className="field" type="date" value={f.free} onChange={(e) => setF({ ...f, free: e.target.value })} /></label>
      </div>
      <span className="note">Изменение процентов немедленно меняет расчёты новых заявок и справку. До такого изменения необходимо подготовить юридически согласованную новую редакцию оферты; её публикация и повторное согласие пользователей — отдельные обязательные шаги. Для исполнителей действует срок уведомления, поэтому без согласованного перехода тарифы менять нельзя.</span>
      <span className="note">Новые проценты — для новых заявок. «Без комиссии до» — первый месяц для мастеров, включительно.</span>
      <button className="btn small" disabled={busy || !valid} onClick={() => run(() => put('/api/admin/settings/fees', {
        clientFeePct: num(f.client), performerCommissionPct: num(f.perf), cashDebtLimit: num(f.debt) * 100, freeUntil: f.free || null,
      }), 'Комиссии сохранены').then((r) => r && onDone())}>Сохранить комиссии</button>
    </div>
  );
}

// Оферты -----------------------------------------------------------------------

const AUD: Record<string, string> = { client: 'Оферта для клиентов', performer: 'Агентский договор для исполнителей и рембаз', insurer:'Договор страхового партнёра', inspection:'Договор оператора ТО', privacy: 'Согласие на обработку ПДн' };

function Offers() {
  const list = useLoad(() => get('/api/admin/offers'), []);
  const economicsAudit = useLoad(() => get('/api/admin/offers/economics-audit'), []);
  const { busy, run } = useAction();
  const [audience,setAudience]=useState('client');
  const [drafts,setDrafts]=useState<Record<string,OfferDraft>>({});
  const [boundary,setBoundary]=useState<PublicationBoundary|null>(null);
  const [loading,setLoading]=useState(false);
  const [loadError,setLoadError]=useState(false);
  const [archive,setArchive]=useState<{id:string;audience:string;version:string}|null>(null);
  const serial=useRef(0);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;serial.current++;};},[]);
  const f=drafts[audience];
  const setF=(draft:OfferDraft)=>setDrafts(prev=>({...prev,[draft.audience]:draft}));
  const loaded=!!f&&!!boundary&&boundary.audience===audience&&!loading&&!loadError;
  const loadCurrent = async (aud: string) => {
    if(busy)return;
    const n=++serial.current;
    setAudience(aud);setLoading(true);setLoadError(false);setBoundary(null);
    try{
      const [cur,limit]=await Promise.all([get(`/api/offers/current/${aud}`),get(`/api/admin/offers/publication-boundary/${aud}`)]);
      if(!active.current||n!==serial.current)return;
      if((cur!==null&&!validOfferEdition(cur,aud))||!validBoundary(limit,aud))throw new Error('incomplete_offer');
      setDrafts(prev=>prev[aud]?prev:{...prev,[aud]:{audience:aud,body:cur?.body??'',version:cur?.version?bump(cur.version):'1.0',summary:'',effectiveAt:limit.requiresNotice?firstMoscowPublicationDay(limit.earliestAt):''}});
      setBoundary(limit);
    }catch{if(active.current&&n===serial.current)setLoadError(true);}
    finally{if(active.current&&n===serial.current)setLoading(false);}
  };
  const minDay=boundary?firstMoscowPublicationDay(boundary.earliestAt):'';
  const dateValid=!!f&&(!f.effectiveAt?!boundary?.requiresNotice:validOfferDate(f.effectiveAt,minDay));
  const canPublish=loaded&&dateValid&&validOfferVersion(f.version)&&f.body.trim().length>=50&&!busy;
  const publish=async()=>{
    if(!canPublish||!boundary)return;
    const draft={...f,version:f.version.trim()};
    const when=draft.effectiveAt?draft.effectiveAt+' 00:00 МСК':'сразу после публикации';
    if(!window.confirm(`Опубликовать документ?\nАудитория: ${AUD[draft.audience]}\nРедакция: ${draft.version}\nВступление: ${when}\nРезюме: ${draft.summary||'не указано'}\nПользователям будет направлено уведомление.`))return;
    const result=await run(()=>post('/api/admin/offers',{audience:draft.audience,version:draft.version,summary:draft.summary||undefined,body:draft.body,effectiveAt:draft.effectiveAt?new Date(draft.effectiveAt+'T00:00:00+03:00').toISOString():undefined}),'Редакция опубликована');
    if(result&&active.current){setDrafts(prev=>{const next={...prev};delete next[draft.audience];return next;});setBoundary(null);void list.reload();void economicsAudit.reload();}
  };
  return (
    <div className="stack">
      <div className="card stack" aria-label="Сверка экономики с офертами">
        <b>Контроль: тарифы и действующие редакции</b>
        <p className="note">Цифры справки обновляются из настроек автоматически. Юридически принятые редакции неизменны: новые ставки, бонусы и рефералы необходимо утвердить новой версией оферты. Финансовый раздел приложения к ней при публикации формируется из действующих настроек.</p>
        {(economicsAudit.data as any[]|undefined)?.map((record:any)=><div className="between" style={{gap:10,flexWrap:'wrap'}} key={record.audience}>
          <span>{AUD[record.audience] ?? record.audience} · {record.version??'не опубликована'}</span>
          <strong style={{color:record.requiresReview?'var(--warn, #bc6020)':'var(--accent, #2f84df)'}}>
            {record.requiresReview?'Нужна новая редакция':'Расчёты совпадают'}
          </strong>
        </div>)}
        {economicsAudit.error && <span className="note">Не удалось проверить соответствие экономических условий опубликованным редакциям.</span>}
      </div>
      <div className="card">
        <b>Новая редакция</b>
        <span className="note">После публикации всем, кого касается, придёт уведомление, а при входе — окно «Условия изменились» с галочкой. Пока не примут, клиент не создаст заявку, исполнитель не выйдет на линию. Для исполнителей — не раньше чем через 15 дней (закон о платформах).</span>
        <div className="scroll-x">{Object.entries(AUD).map(([k, n]) => (
          <button key={k} className="chip" aria-pressed={audience === k} disabled={busy} onClick={() => void loadCurrent(k)}>{n}</button>
        ))}</div>
        {loading&&<p role="status">Загружаем выбранную редакцию…</p>}
        {loadError&&<div role="alert" className="stack"><p>Не удалось прочитать редакцию или срок уведомления. Черновик сохранён в этом разделе, публикация недоступна.</p><button className="btn ghost" onClick={()=>void loadCurrent(audience)}>Повторить чтение</button></div>}
        {loaded && (
          <fieldset disabled={busy} className="stack" style={{border:0,padding:0,margin:0,minWidth:0}}>
            <div className="grid2">
              <label className="stack">Номер редакции (до 20 символов)<input className="field" maxLength={20} aria-invalid={!validOfferVersion(f.version)} placeholder="Номер редакции" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} /></label>
              <label className="stack">Дата вступления (00:00 МСК)<input className="field" type="date" min={minDay} aria-invalid={!dateValid} value={f.effectiveAt} onChange={(e) => setF({ ...f, effectiveAt: e.target.value })} /></label>
            </div>
            <span className="note">Серверная граница на момент чтения: {offerMoscowTime(boundary?.earliestAt)}. {boundary?.requiresNotice?'Нужна дата не ранее '+minDay+' (00:00 МСК). Сервер повторно проверит срок при публикации.':'Без выбранной даты — вступление сразу.'}</span>
            {!dateValid&&<p role="alert">Выберите допустимую дату вступления.</p>
            <input className="field" placeholder="Что изменилось — одной строкой, люди увидят первым" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} />
            <div className="card flat" style={{ gap: 8 }}>
              <b>Дополнения TrakBot — черновик, нужен юридический просмотр</b>
              <span className="note">Три отдельных раздела для клиента, исполнителя и персональных данных. Уже принятые редакции не редактируются: создаётся новая версия с датой вступления. Для исполнителей сохраняется уведомление минимум за 15 дней.</span>
              <button type="button" className="btn ghost small" onClick={() => {
                const section = TRAKBOT_TERMS[f.audience as TrakBotOfferAudience];
                if (!section || f.body.includes('## TrakBot')) return;
                setF({ ...f, body: f.body.trimEnd() + '\\n\\n' + section.trim() + '\\n',
                  summary: f.summary || 'Добавлены правила справочного ИИ TrakBot и дистанционных консультаций' });
              }}>Добавить проект раздела TrakBot в эту редакцию</button>
            </div>
            <textarea className="field" style={{ minHeight: 260, fontFamily: 'ui-monospace, monospace', fontSize: 13 }} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })}
              placeholder={'# Заголовок\n\nТекст. **Жирный** выделяется звёздочками.\n\n1. Пункт\n2. Пункт'} />
            <button className="btn" disabled={!canPublish} onClick={()=>void publish()}>Опубликовать</button>
          </fieldset>
        )}
      </div>
      <span className="label">История</span>
      {!list.data ? <Loading error={list.error} /> : !list.data.length ? <div className="empty">Ещё ничего не опубликовано</div> : (
        <div className="rows">{list.data.map((o: any) => (
          <button type="button" key={o.id} onClick={()=>setArchive({id:o.id,audience:o.audience,version:o.version})} className="list-item" aria-label={`Открыть редакцию ${AUD[o.audience]} ${o.version}`}>
            <div className="stack" style={{ gap: 2 }}>
              <b>{AUD[o.audience]} · {o.version}</b>
              <span className="note">с {offerMoscowTime(o.effective_at)}{o.summary ? ` · ${o.summary}` : ''}</span>
            </div>
            <span className="pill">приняли {o.accepted}</span>
          </button>
        ))}</div>
      )}
      {archive&&<OfferArchive key={archive.id} target={archive} close={()=>setArchive(null)}/>}
    </div>
  );
}

function OfferArchive({target,close}:{target:{id:string;audience:string;version:string};close:()=>void}){
  const read=useLoad(()=>get(`/api/offers/${encodeURIComponent(target.id)}`),[target.id]);
  const valid=validOfferEdition(read.data,target.audience,target.id)&&read.data.version===target.version;
  return <section className="card stack" aria-label="Архивная редакция"><div className="between"><b>{AUD[target.audience]} · {target.version} (архив)</b><button className="btn ghost small" onClick={close}>Закрыть</button></div>
    {read.error||read.data&&!valid?<div role="alert">Не удалось подтвердить точную редакцию. <button className="btn ghost" onClick={()=>void read.reload()}>Повторить</button></div>:valid?<><span className="note">с {offerMoscowTime(read.data.effective_at)}</span><Markdown text={read.data.body}/></>:<Loading/>}
  </section>;
}

function bump(v: string) {
  const m = /^(\d+)\.(\d+)/.exec(v);
  return m ? `${m[1]}.${Number(m[2]) + 1}` : v + '-2';
}
