// «Мой парк» владельца и вход водителя по QR-наклейке в кабине.
import { useEffect, useRef, useState } from 'react';
import { ApiError, get, getSessionEpoch, post, put, patch, rub, fmtTime, API_URL } from '../api.ts';
import { freshFleetDraft, reconcileFleetDraft, fleetDriverLabel, type FleetSettingsDraft } from './fleetArchiveQa20261210.ts';
import { SERVICES, STATUS } from '../dict.ts';
import { usePrivateRead } from './privateRead20261124.ts';
import { useLoad, useAction, useMe, go, Loading, Field, Back, RubInput } from '../ui.tsx';
import { qrSvg } from '../qr.ts';
import { Login } from './login.tsx';
import { VehicleModelPhoto, vehicleReferencePhoto } from '../vehicleVisual.tsx';
import { FleetMaintenanceDatesPanel, FleetMaintenanceReminderPanel } from './fleetMaintenancePanel.tsx';
import { InsuranceReminderSettings } from './insuranceReminderSettings.tsx';

const ALLOW: [string, string, string][] = [
  ['repair', 'Вызов мастера', 'электрик, пневматика, автономка, шиномонтаж'],
  ['tow', 'Эвакуатор', 'вне SOS'],
  ['consult', 'Консультация по телефону', '700 ₽'],
  ['service', 'Запись в сервис', 'рембазы-партнёры'],
  ['shop', 'Магазин', 'покупки запчастей'],
  ['insurance', 'Страхование', 'подача заявок только с разрешения владельца'],
  ['inspection', 'Техосмотр', 'запись и подача заявок только с разрешения владельца'],
];
const esc = (x: unknown) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);
const stickerUrl = (code: string) => `${API_URL || location.origin}/#/qr/${code}`;

// Limits are stored as integer kopecks, but the draft retains decimal input.
function parseFleetLimit(raw:string,max:number):number|null {
  if(raw.trim()==='')return null;
  const normalized=raw.trim().replace(',','.');
  if(!/^\d+(?:\.\d{1,2})?$/.test(normalized))throw Error('Введите рубли, не более двух знаков после запятой.');
  const cents=Math.round(Number(normalized)*100);
  if(!Number.isSafeInteger(cents)||cents<0||cents>max)throw Error('Допустимо от 0 до '+(max/100).toLocaleString('ru-RU')+' ₽.');
  return cents;
}
// Unsaved permissions stay in memory only, scoped to the current authenticated session.
let cachedFleetDraft:{scope:string;draft:FleetSettingsDraft;conflict:string}|null=null;
type FleetReturn={scope:string;carId:string;entryId:string};
function fleetReturn(scope:string):FleetReturn|null {
  const value=history.state?.fleetReturn;
  return value?.scope===scope&&typeof value.carId==='string'&&typeof value.entryId==='string'?value:null;
}
export function Fleet() {
  const {me}=useMe();
  const scope=(me?.id??'signed-out')+':'+getSessionEpoch();
  return <ScopedFleet key={scope} scope={scope}/>;
}
function ScopedFleet({scope}:{scope:string}) {
  const f = useLoad(() => get('/api/fleet'), [], (e) => e.type === 'order' || e.type === 'fleet' || e.type === 'connection_restored');
  const { me, reload } = useMe();
  const { busy, run } = useAction();
  const restored=cachedFleetDraft?.scope===scope?cachedFleetDraft:null;
  const [s, setS] = useState<any>(()=>restored?.draft.settings??null);
  const [baseline,setBaseline]=useState<any>(()=>restored?.draft.baseline??null);
  const [limits,setLimits]=useState(()=>restored?.draft.limits??{perOrder:'',perMonth:''});
  const [settingsMessage,setSettingsMessage]=useState(()=>restored?.conflict??'');
  const [conflict,setConflict]=useState(()=>restored?.conflict??'');
  const settingsDirty=!!baseline&&!!s&&(s.mode!==baseline.mode||limits.perOrder!==(baseline.perOrder==null?'':String(baseline.perOrder/100))||limits.perMonth!==(baseline.perMonth==null?'':String(baseline.perMonth/100))||ALLOW.some(([k])=>s.allow[k]!==baseline.allow[k]));
  const [pdfMessage,setPdfMessage]=useState('');
  const [edo, setEdo] = useState({ edoOperator: '', edoId: '' });
  const [qrFor, setQrFor] = useState<string | null>(null);
  const [returnTo]=useState(()=>fleetReturn(scope));
  const [expandedCar, setExpandedCar] = useState<string | null>(returnTo?.carId??null);
  const initialEdo=useRef(false);
  useEffect(() => {
    if(!f.data||busy)return;
    const next=s&&baseline?reconcileFleetDraft({settings:s,baseline,limits},f.data.settings):{...freshFleetDraft(f.data.settings),conflicts:[]};
    setS(next.settings);setBaseline(next.baseline);setLimits(next.limits);
    if(next.conflicts.length){const message='Настройки изменились на сервере. Ваш ввод сохранён; проверьте расхождения перед сохранением: '+next.conflicts.join(', ')+'.';setConflict(message);setSettingsMessage(message);}
    if(!initialEdo.current){initialEdo.current=true;setEdo({ edoOperator: f.data.company.edoOperator ?? '', edoId: f.data.company.edoId ?? '' });}
  }, [f.data,busy]); // eslint-disable-line
  useEffect(()=>{
    if(settingsDirty&&s&&baseline)cachedFleetDraft={scope,draft:{settings:s,baseline,limits},conflict};
    else cachedFleetDraft=null;
  },[scope,s,baseline,limits,settingsDirty,conflict]);
  if (me?.owner_id) return <main><div className="empty">Парком управляет владелец машины.</div></main>;
  if (!f.data || !s) return <main><Back to="garage" label="Гараж" /><Loading error={f.error} />{f.error&&<button type="button" className="btn ghost" onClick={f.reload}>Повторить загрузку автопарка</button>}</main>;
  const d = f.data;
  const decide = async (id: string, approve: boolean) => { if (await run(() => post(`/api/orders/${id}/owner-decision`, { approve }), approve ? 'Подтверждено — ищем исполнителя' : 'Отклонено — водитель увидит в чате')) f.reload(); };
  const parseLimit=(key:'perOrder'|'perMonth')=>{
    try{return {value:parseFleetLimit(limits[key],key==='perOrder'?100_000_000:1_000_000_000),error:''};}
    catch(e){return {value:null,error:(e as Error).message};}
  };
  const perOrder=parseLimit('perOrder'),perMonth=parseLimit('perMonth');
  async function save() {
    if(!baseline||busy||perOrder.error||perMonth.error)return;
    if(conflict&&!confirm('Серверные настройки изменились. Сохранить именно ваши изменённые параметры?'))return;
    const body:Record<string,unknown>={};
    if(s.mode!==baseline.mode)body.mode=s.mode;
    if(perOrder.value!==(baseline.perOrder??null))body.perOrder=perOrder.value;
    if(perMonth.value!==(baseline.perMonth??null))body.perMonth=perMonth.value;
    const changedAllow=Object.fromEntries(ALLOW.filter(([k])=>s.allow[k]!==baseline.allow[k]).map(([k])=>[k,s.allow[k]]));
    if(Object.keys(changedAllow).length)body.allow=changedAllow;
    if(!Object.keys(body).length){setSettingsMessage('Нет изменённых параметров.');return;}
    setSettingsMessage('');
    const r = await run(() => put('/api/fleet',body), 'Сохранено');
    if(r){f.setData(r);setS(r.settings);setBaseline(r.settings);setLimits({perOrder:r.settings.perOrder==null?'':String(r.settings.perOrder/100),perMonth:r.settings.perMonth==null?'':String(r.settings.perMonth/100)});setConflict('');cachedFleetDraft=null;setSettingsMessage('Изменённые параметры сохранены.');}
    else setSettingsMessage('Сохранение не подтверждено. Черновик оставлен; сверяйте текущие данные перед повтором.');
  }

  // One approved fleet-management component for PC, Android and mobile web.
  // Old Fleet markup is retired. Same protected real APIs and action handlers.
  return <main className="fleet-mobile-approved and19-workspace and19-client">
    <nav className="fleet-mobile-back"><a href="#/">‹ Рабочий стол</a><span>TRAKSOS · АВТОПАРК</span></nav>
    <header className="fleet-mobile-heading">
      <span className="label">УПРАВЛЕНИЕ АВТОПАРКОМ</span>
      <h1>Мои машины</h1>
      <p>Автомобили, водители и заявки — все данные вашего автопарка.</p>
    </header>
    <div className="fleet-mobile-stats" aria-label="Состояние автопарка">
      <div><strong>{d.cars.length}</strong><small>Машин</small></div>
      <div><strong>{d.cars.filter((c:any)=>!!c.driver).length}</strong><small>С водителем</small></div>
      <div><strong>{d.pending.length}</strong><small>Ждут решения</small></div>
    </div>
    {d.pending.length>0&&<section className="fleet-mobile-block">
      <h2>Ожидают подтверждения</h2>
      {d.pending.map((o:any)=><article key={o.id} className="fleet-mobile-pending">
        <strong>{o.driver_name??'Водитель'} · {o.brand??''} {o.plate??''}</strong>
        <p>{o.number!=null?'Заявка №'+o.number:'Заявка'}{o.created_at?' · '+fmtTime(o.created_at):''}</p>
        <p>{SERVICES[o.service]?.name??o.service} · Базовая цена выезда: {o.amount==null?'уточняется':rub(o.amount)}. Итоговый расчёт может отличаться.</p>
        {o.description&&<p>{o.description}</p>}
        <div className="fleet-mobile-actions">
          <button className="btn" disabled={busy} onClick={()=>decide(o.id,true)}>Подтвердить</button>
          <button className="btn ghost" disabled={busy} onClick={()=>decide(o.id,false)}>Отклонить</button>
        </div>
        <a href={`#/order/${o.id}`}>Открыть заявку ›</a>
      </article>)}
    </section>}
    <section className="fleet-mobile-block">
      <div className="fleet-mobile-block-title"><h2>Моя техника</h2><a href="#/garage">В гараж ›</a></div>
      {!d.cars.length&&<p>Автомобилей пока нет. <a href="#/garage">Добавьте машину</a>.</p>}
      {d.cars.map((c:any)=><article key={c.id} className="fleet-mobile-car">
        <a className="fleet-mobile-car-link" href={`#/garage/${c.id}`}
           aria-label={`История и документы автомобиля ${c.brand} ${c.model??''}`}>
          <div className="fleet-mobile-photo">
            <VehicleModelPhoto brand={c.brand} model={c.model} year={c.year}/>
          </div>
          <div className="fleet-mobile-car-info">
            <small>ТЕХНИКА АВТОПАРКА</small>
            <strong>{c.brand} {c.model??''}</strong>
            <span>{[c.year&&c.year+' г.',c.plate].filter(Boolean).join(' · ')||'Данные уточняются'}</span>
            <em>История и документы ›</em>
          </div>
        </a>
        {vehicleReferencePhoto(c.brand,c.model,c.year)&&<a className="fleet-mobile-credit"
          href="/vehicle-photo-credits.html" target="_blank" rel="noopener noreferrer">Источник фото модели</a>}
        <div className="fleet-mobile-driver">
          <strong>{c.driver?'Водитель: '+fleetDriverLabel(c.driver):'Водитель не назначен'}</strong>
          <small>{c.driver?'За месяц '+rub(c.driver.monthSpent):'Выдайте доступ по QR-наклейке'}</small>
        </div>
        <button className="fleet-mobile-expand" type="button" aria-expanded={expandedCar===c.id}
          onClick={()=>setExpandedCar(expandedCar===c.id?null:c.id)}>
          {expandedCar===c.id?'Свернуть данные':'Характеристики, ремонты, запчасти'}
          <span aria-hidden="true">{expandedCar===c.id?'⌃':'›'}</span>
        </button>
        {expandedCar===c.id&&<FleetVehicleDetails key={`${me?.id}:${c.id}`} car={c} scope={scope} returnEntry={returnTo?.carId===c.id?returnTo.entryId:null}/>}
        <div className="fleet-mobile-actions">
          <button className="btn ghost small" type="button" aria-expanded={qrFor===c.id} aria-controls={'fleet-qr-'+c.id}
            onClick={()=>setQrFor(qrFor===c.id?null:c.id)}>{qrFor===c.id?'Скрыть QR':'QR-наклейка'}</button>
          <button className="btn ghost small" type="button" disabled={busy} onClick={async()=>{
            if(!confirm('Выпустить новую наклейку? Старая перестанет пускать, текущий водитель потеряет доступ.'))return;
            const r=await run(()=>post(`/api/fleet/vehicles/${c.id}/new-qr`),
              'Новая наклейка: прежний водитель потерял доступ');
            if(r)f.setData(r);
          }}>Новая наклейка</button>
        </div>
        <div id={'fleet-qr-'+c.id} hidden={qrFor!==c.id}>{qrFor===c.id&&<Sticker car={c}/>}</div>
      </article>)}
    </section>
    <details className="fleet-mobile-settings" open={settingsDirty||undefined}>
      <summary>Оплата и разрешения водителей <span aria-hidden="true">⌄</span></summary>
      <div className="fleet-mobile-settings-body">
        <strong>Кто подтверждает заявки</strong>
        <div className="fleet-mobile-actions">
          <button type="button" className="seg" aria-pressed={s.mode!=='approve'}
            disabled={busy} onClick={()=>setS({...s,mode:'limit'})}>Сам до лимита</button>
          <button type="button" className="seg" aria-pressed={s.mode==='approve'}
            disabled={busy} onClick={()=>setS({...s,mode:'approve'})}>Всё через меня</button>
        </div>
        {s.mode!=='approve'?<div className="fleet-mobile-fields">
          <Field label="На заказ, ₽" hint="До 1 000 000 ₽; пусто — без лимита."><input className="field" inputMode="decimal" disabled={busy} aria-invalid={!!perOrder.error} value={limits.perOrder} onChange={e=>setLimits(v=>({...v,perOrder:e.target.value}))} placeholder="без лимита"/>{perOrder.error&&<span role="alert">{perOrder.error}</span>}</Field>
          <Field label="В месяц, ₽" hint="До 10 000 000 ₽; пусто — без лимита."><input className="field" inputMode="decimal" disabled={busy} aria-invalid={!!perMonth.error} value={limits.perMonth} onChange={e=>setLimits(v=>({...v,perMonth:e.target.value}))} placeholder="без лимита"/>{perMonth.error&&<span role="alert">{perMonth.error}</span>}</Field>
        </div>:<p>Заявки водителей поступают вам на подтверждение.</p>}
        <strong>Доступные услуги</strong>
        {ALLOW.map(([k,n,h])=><label className="fleet-mobile-permission" key={k}>
          <input type="checkbox" disabled={busy} checked={k==='insurance'||k==='inspection'?s.allow[k]===true:s.allow[k]!==false}
            onChange={e=>setS({...s,allow:{...s.allow,[k]:e.target.checked}})}/>
          <span><strong>{n}</strong><small>{h}</small></span>
        </label>)}
        <p>Срочный SOS доступен водителю независимо от ограничений.</p>
        <button className="btn" disabled={busy||!!perOrder.error||!!perMonth.error} onClick={save}>Сохранить настройки</button>
        {settingsMessage&&<p role="status">{settingsMessage}</p>}
        {settingsDirty&&<p className="note">Несохранённые изменения сохранены в памяти текущей сессии.</p>}
        {conflict&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>{const next=freshFleetDraft(f.data.settings);setS(next.settings);setBaseline(next.baseline);setLimits(next.limits);setConflict('');setSettingsMessage('Показаны текущие настройки сервера.');}}>Использовать настройки сервера</button>}
      </div>
    </details>
    <details className="fleet-mobile-settings">
      <summary>Напоминания о страховке <span aria-hidden="true">⌄</span></summary>
      <div className="fleet-mobile-settings-body"><InsuranceReminderSettings/></div>
    </details>
    <details className="fleet-mobile-settings">
      <summary>Сроки ТО и техосмотра <span aria-hidden="true">⌄</span></summary>
      <div className="fleet-mobile-settings-body"><FleetMaintenanceReminderPanel key={me?.id}/></div>
    </details>
    <details className="fleet-mobile-settings">
      <summary>Документы и ЭДО <span aria-hidden="true">⌄</span></summary>
      <div className="fleet-mobile-settings-body">
        <div className="fleet-mobile-fields">
          <Field label="Оператор ЭДО" hint="Не более 50 символов"><input className="field" maxLength={50} placeholder="СБИС, Диадок…"
            value={edo.edoOperator} onChange={e=>setEdo({...edo,edoOperator:e.target.value})}/></Field>
          <Field label="ID участника" hint="Не более 100 символов"><input className="field" maxLength={100} placeholder="ID участника"
            value={edo.edoId} onChange={e=>setEdo({...edo,edoId:e.target.value})}/></Field>
        </div>
        <label className="fleet-mobile-permission">
          <input type="checkbox" disabled={busy} checked={d.company.pdfOnly} onChange={async e=>{
            setPdfMessage('');
            const r=await run(()=>put('/api/fleet',{edoPdfOnly:e.target.checked}),'Сохранено');
            if(r){f.setData(r);setPdfMessage('Настройка PDF сохранена.');}
            else setPdfMessage('Изменение не подтверждено. Показано прежнее значение; проверьте его на сервере.');
          }}/><span><strong>Получать документы только в PDF</strong></span>
        </label>
        {pdfMessage&&<p role="status">{pdfMessage}</p>}
        <button type="button" className="btn ghost small" disabled={busy} onClick={async()=>{
          const current=await run(()=>get('/api/fleet'));
          if(current){f.setData(current);setPdfMessage('Показана актуальная настройка PDF с сервера.');}
          else setPdfMessage('Не удалось сверить настройку PDF. Попробуйте снова.');
        }}>Проверить настройку PDF</button>
        <button className="btn ghost" disabled={busy||edo.edoOperator.length>50||edo.edoId.length>100} onClick={async()=>{
          if(await run(()=>patch('/api/me',{edoOperator:edo.edoOperator||null,edoId:edo.edoId||null}),
            'ЭДО сохранено'))reload();
        }}>Сохранить ЭДО</button>
        {!d.company.inn&&<p>Укажите ИНН компании в <a href="#/profile">профиле</a>.</p>}
      </div>
    </details>
  </main>;

}


// Detailed vehicle workspace reuses the same real history endpoint as the
// client's garage. No invented repairs, prices or fictional model photos.
function FleetVehicleDetails({ car,scope,returnEntry }: { car:any;scope:string;returnEntry:string|null }) {
  const [tab,setTab]=useState<'spec'|'history'|'parts'>(returnEntry?'history':'spec');
  const restoredEntry=useRef(false);
  const {me}=useMe();
  const history=usePrivateRead<{items:any[]}>(()=>get(`/api/vehicles/${car.id}/history`),
    'fleet-repair-history:'+me?.id+':'+car.id,e=>e.type==='order'||e.type==='fleet'||e.type==='connection_restored');
  useEffect(()=>{
    if(!returnEntry||restoredEntry.current||tab!=='history'||!history.data)return;
    const frame=requestAnimationFrame(()=>{
      const el=document.getElementById('fleet-history-'+car.id+'-'+returnEntry);
      if(el){restoredEntry.current=true;el.focus({preventScroll:true});el.scrollIntoView({block:'center',behavior:'auto'});}
    });
    return ()=>cancelAnimationFrame(frame);
  },[returnEntry,tab,history.data,car.id]);
  const bookingStatuses:Record<string,string>={new:'Новая заявка',clarify:'Нужно уточнение',expected:'Ожидается машина',arrived:'Машина приехала',diagnostics:'Диагностика',in_work:'В работе',waiting_part:'Ждём запчасть',agreeing:'Согласуем с клиентом',closed:'Закрыта',requested:'Запрошена',submitted:'Передана',pending:'Ожидает подтверждения',confirmed:'Подтверждена',accepted:'Принята',in_progress:'Машина в СТО',ready:'Работы завершены',invoiced:'Счёт выставлен',disputed:'Спор по счёту',declined:'Отклонена',cancelled:'Отменена',completed:'Завершена'};
  const tabs: Array<['spec'|'history'|'parts',string]>=[
    ['spec','Характеристики'],['history','История ремонтов'],['parts','Запчасти'],
  ];
  return <section className="fleet-vehicle-detail" aria-label={'Карточка '+car.brand+' '+(car.model||'')}>
    <nav className="fleet-detail-tabs" aria-label="Разделы машины">
      {tabs.map(([id,name])=><button key={id} type="button" className="chip"
        aria-pressed={tab===id} onClick={()=>setTab(id)}>{name}</button>)}
    </nav>
    {tab==='spec'&&<div className="fleet-vehicle-spec">
      <div><span>Марка</span><b>{car.brand}</b></div>
      <div><span>Модель</span><b>{car.model||'Не заполнена'}</b></div>
      <div><span>Год выпуска</span><b>{car.year||'Не указан'}</b></div>
      <div><span>Госномер</span><b>{car.plate||'Не указан'}</b></div>
      <div><span>Водитель</span><b>{fleetDriverLabel(car.driver)}</b></div>
      <div><span>Полуприцеп</span><b>{car.trailerPlate||'Не указан'}</b></div>
      <p className="note">Марку, модель и год выбирают в «Моём гараже». Важные технические сведения должны подтверждаться по документам автомобиля.</p>
      <a className="btn ghost small" href={`#/garage/${encodeURIComponent(car.id)}?section=details`}>Мой гараж · изменить транспорт</a>
      <FleetMaintenanceDatesPanel vehicleId={car.id}/>
    </div>}
    {tab==='history'&&<div className="fleet-repair-history stack">
      {!history.data?<div className="stack"><Loading error={history.error}/>{history.error&&<button type="button" className="btn ghost small" onClick={()=>void history.reload()}>Повторить загрузку истории ремонтов</button>}</div>:history.data.items.length===0
        ?<div className="empty">По этой машине пока нет обращений.</div>
        :history.data.items.map((o:any)=><a key={o.id} id={'fleet-history-'+car.id+'-'+o.id} className="fleet-history-entry" href={o.kind==='service'?`#/booking/${o.id}`:`#/order/${o.id}`}
          onClick={()=>window.history.replaceState({...window.history.state,fleetReturn:{scope,carId:car.id,entryId:o.id}},'')}>
          <span className="fleet-history-date">{fmtTime(o.created_at)}</span>
          <b>{o.kind==='service'?'Ремонт на СТО':SERVICES[o.service]?.name||'Помощь на дороге'} · {(o.kind==='service'?bookingStatuses[o.status]:STATUS[o.status]?.name)??'Статус уточняется'}</b>
          {o.description&&<span>{o.description}</span>}
          {o.result_note&&<small>Комментарий мастера: {o.result_note}</small>}
          <small>Открыть запись →</small>
        </a>)}
    </div>}
    {tab==='parts'&&<div className="fleet-vehicle-spec">
      <b>История покупок и запчастей</b>
      <p className="note">Покупки из TrakSOS привязываются к этой машине. Для полной истории переходите в журнал — реальные записи без придуманных товаров.</p>
      <a className="btn" href={`#/shop/history/${car.id}`}>Открыть историю запчастей →</a>
    </div>}
  </section>;
}

function Sticker({ car }: { car: any }) {
  const url = stickerUrl(car.qrCode);
  const svg = qrSvg(url);
  const [message,setMessage]=useState('');
  function print() {
    setMessage('');
    const w = window.open('', '_blank');
    if (!w){setMessage('Окно печати недоступно. Сохраните QR-код или откройте эту страницу в браузере для печати.');return;}
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Наклейка TrakSOS</title><body style="font-family:sans-serif;text-align:center;padding:24px">
      <div style="max-width:320px;margin:auto;border:2px solid #000;border-radius:16px;padding:16px">
      <h2 style="margin:0 0 4px">TrakSOS — помощь на дороге</h2><div>${esc(car.brand)} ${esc(car.model)} · ${esc(car.plate)}</div>
      <div style="width:240px;margin:12px auto">${svg}</div>
      <div>Сканируйте QR → войдите по паролю.<br>Нет аккаунта? Регистрация с SMS.<br>Затем подтвердите привязку к машине.</div></div><script>setTimeout(()=>print(),300)</script>`);
    w.document.close();
  }
  return (
    <div className="stack" style={{ alignItems: 'center' }}>
      <div style={{ width: 200, background: '#fff', borderRadius: 12, padding: 8 }} dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label={`QR-код для входа водителя ${car.brand} ${car.plate ?? ''}`} />
      <span className="note" style={{ textAlign: 'center' }}>Водитель сканирует наклейку: с аккаунтом входит по паролю, без аккаунта регистрируется и подтверждает номер по SMS один раз. Затем нажимает «Я водитель этой машины», чтобы получить доступ. Предыдущий водитель теряет доступ.</span>
      <div className="grid2" style={{ width: '100%' }}>
        <button className="btn ghost small" onClick={print}>Распечатать</button>
        <button className="btn ghost small" onClick={async () => {try{if(!navigator.clipboard)throw Error('clipboard');await navigator.clipboard.writeText(url);setMessage('Ссылка скопирована.');}catch{setMessage('Не удалось скопировать. Выделите ссылку вручную ниже.');}}}>Скопировать ссылку</button>
      </div>
      {message&&<p role="status">{message}</p>}
      <a className="btn ghost small" download="TrakSOS-QR.svg" href={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)}>Сохранить QR-код</a>
      <Field label="Ссылка для водителя"><input className="field" readOnly value={url} onFocus={e=>e.target.select()}/></Field>
    </div>
  );
}

/** QR-страница: пароль для существующего аккаунта или SMS при регистрации; привязка — только после явного подтверждения. */
export function QrJoin({ code }: { code: string }) {
  return <QrJoinCase key={code} code={code}/>;
}
function QrJoinCase({code}:{code:string}){
  const { me, reload } = useMe();
  const [info,setInfo]=useState<any>(null),[readError,setReadError]=useState(''),[loading,setLoading]=useState(true);
  const [attempt,setAttempt]=useState(0),[inactive,setInactive]=useState(false);
  const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[status,setStatus]=useState('');
  const [verified,setVerified]=useState(false);
  const lock=useRef(false),epoch=useRef(0);
  const path='/api/qr/'+encodeURIComponent(code);
  useEffect(()=>{
    try{sessionStorage.setItem('traksos.qr',code);}catch{/* private browsing */}
    let wasOffline=false;
    const restored=(e:Event)=>{const online=(e as CustomEvent).detail?.online;if(online===false)wasOffline=true;else if(online===true&&wasOffline){wasOffline=false;setAttempt(n=>n+1);}};
    window.addEventListener('traksos-connection',restored);
    window.addEventListener('online',retry);
    function retry(){setAttempt(n=>n+1);}
    return()=>{window.removeEventListener('traksos-connection',restored);window.removeEventListener('online',retry);};
  },[code]);
  useEffect(()=>{
    let active=true;setLoading(true);setReadError('');
    get(path).then(v=>{
      if(!v||typeof v.brand!=='string')throw Error('response');
      if(active){setInfo(v);setInactive(false);}
    }).catch(e=>{if(active){setInactive(e instanceof ApiError&&e.status===404);setReadError(e instanceof ApiError&&e.status===404?'Наклейка не действует — попросите у владельца новую.':'Не удалось проверить наклейку. Повторите чтение.');}}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[path,attempt]);
  useEffect(()=>{epoch.current++;lock.current=false;setBusy(false);setUncertain(false);setVerified(false);setStatus('');return()=>{epoch.current++;};},[me?.id]);
  async function checkJoin(e=epoch.current){
    try{
      const result=await get(path+'/status');
      if(e!==epoch.current)return;
      if(!result||typeof result.joined!=='boolean')throw Error('response');
      setVerified(result.joined);
      if(result.joined){setStatus('Сервер подтвердил привязку к этой машине.');}
      else setStatus('Привязка не подтверждена. После сверки можно отдельно подтвердить новую попытку.');
    }catch{if(e===epoch.current)setStatus('Не удалось сверить привязку. Повторите только чтение.');}
  }
  async function finish(){
    try{sessionStorage.removeItem('traksos.qr');}catch{/* private browsing */}
    await reload();go('');
  }
  async function join(){
    if(lock.current||uncertain||loading||readError)return;
    const e=epoch.current;lock.current=true;setBusy(true);setStatus('');setVerified(false);
    try{
      const r=await post(path+'/join');
      if(e!==epoch.current)return;
      if(!r||typeof r.vehicleId!=='string')throw Error('receipt');
      await finish();
    }catch(error){
      if(e!==epoch.current)return;
      if(error instanceof ApiError&&error.status>=400&&error.status<500){setStatus(error.message);return;}
      setUncertain(true);setStatus('Ответ привязки неизвестен. Сначала сверим состояние.');await checkJoin(e);
    }finally{if(e===epoch.current){lock.current=false;setBusy(false);}}
  }
  async function retryCheck(){if(lock.current)return;const e=epoch.current;lock.current=true;setBusy(true);try{await checkJoin(e);}finally{if(e===epoch.current){lock.current=false;setBusy(false);}}}
  if(!info||inactive)return <main className="stack"><h1>QR-наклейка автомобиля</h1>{loading?<Loading/>:<p role="alert">{readError}</p>}{!loading&&!inactive&&<button className="btn ghost" onClick={()=>setAttempt(n=>n+1)}>Повторить</button>}<a href="#/" onClick={()=>{try{sessionStorage.removeItem('traksos.qr');}catch{/* private browsing */}}}>На главную</a></main>;
  return <main className="stack">
    <div><h1>{info.brand} {info.model??''}</h1><div className="sub">{info.plate??''} · парк «{info.owner}». Войдите в аккаунт, затем подтвердите привязку к этой машине.</div></div>
    {readError&&<p role="alert">{readError} <button className="btn ghost" onClick={()=>setAttempt(n=>n+1)}>Повторить</button></p>}
    {me?<div className="card stack"><b>Вы вошли как {me.name??me.phone}</b><span className="note">Прежний водитель этой машины потеряет доступ. Все ваши заказы и чаты по ней видит владелец.</span>
      {status&&<p role="status">{status}</p>}
      {verified?<button className="btn" disabled={busy} onClick={()=>void finish()}>Перейти в кабинет</button>:uncertain?<><button className="btn ghost" disabled={busy} onClick={()=>void retryCheck()}>Сверить привязку</button>{status.startsWith('Привязка не подтверждена.')&&<button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('После сверки начать отдельную попытку привязки?')){setUncertain(false);setStatus('');}}}>Разрешить новую попытку</button>}</>:<button className="btn" disabled={busy||loading||!!readError} onClick={()=>void join()}>Я водитель этой машины</button>}
    </div>:<Login driver qrContext={[info.brand,info.model,info.plate,info.owner].filter(Boolean).join(' · ')}/>}
  </main>;
}

/** Водителю в форме заявки: что разрешено и до какой суммы */
export function DriverRules() {
  const { me } = useMe();
  const r = useLoad(() => (me?.owner_id ? get('/api/fleet/rules') : Promise.resolve(null)), [me?.owner_id]);
  if (!r.data) return null;
  const d = r.data;
  return (
    <div className="banner col">
      <b>Вы водитель парка «{d.owner}»</b>
      <span className="note">{d.mode === 'approve' ? 'Каждый заказ подтверждает владелец — ему придёт уведомление.'
        : d.perOrder != null || d.perMonth != null ? `Сами — до ${d.perOrder != null ? rub(d.perOrder) + ' за заказ' : ''}${d.perOrder != null && d.perMonth != null ? ' и ' : ''}${d.perMonth != null ? rub(d.perMonth) + ` в месяц (потрачено ${rub(d.monthSpent)})` : ''}. Дороже — подтвердит владелец.`
        : 'Без лимита — заказы идут сразу.'} SOS — всегда.</span>
    </div>
  );
}
