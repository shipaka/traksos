// «Мой парк» владельца и вход водителя по QR-наклейке в кабине.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, getSessionEpoch, onEvent, post, put, patch, rub, fmtTime, API_URL, ApiError } from '../api.ts';
import { freshFleetDraft, reconcileFleetDraft, fleetDriverLabel, type FleetSettingsDraft } from './fleetArchiveQa20261210.ts';
import { SERVICES, STATUS } from '../dict.ts';
import { usePrivateRead } from './privateRead20261124.ts';
import {useOwnerDecision} from './ownerDecision.ts';
import { useAction, useMe, go, Loading, Field, Back, RubInput } from '../ui.tsx';
import { qrSvg } from '../qr.ts';
import { Login } from './login.tsx';
import { VehicleModelPhoto, vehicleReferencePhoto } from '../vehicleVisual.tsx';
import { FleetMaintenanceDatesPanel, FleetMaintenanceReminderPanel } from './fleetMaintenancePanel.tsx';
import { InsuranceReminderSettings } from './insuranceReminderSettings.tsx';
import {fleetSettingsDirty} from './fleetGarageQa20261210.ts';

const ALLOW: [string, string, string][] = [
  ['repair', 'Вызов мастера', 'электрик, пневматика, автономка, шиномонтаж'],
  ['tow', 'Эвакуатор', 'вне SOS'],
  ['consult', 'Консультация по телефону', 'Стоимость уточняется в форме консультации'],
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
type FleetReturn={scope:string;carId:string;entryId:string;page?:number};
function fleetReturn(scope:string):FleetReturn|null {
  const value=history.state?.fleetReturn;
  return value?.scope===scope&&typeof value.carId==='string'&&typeof value.entryId==='string'?value:null;
}
export function Fleet() {
  const {me}=useMe();
  const scope=(me?.id??'signed-out')+':'+getSessionEpoch();
  return <ScopedFleet key={scope} scope={scope}/>;
}
type FleetSnapshot = { data:any; error:string|null; checking:boolean; checkedAt:string|null };
function useFleetOverview() {
  const [snapshot,setSnapshot]=useState<FleetSnapshot>({data:null,error:null,checking:true,checkedAt:null});
  const latest=useRef(0), fresh=useRef(false), mounted=useRef(false);
  const reload=useCallback(async()=>{
    if(!mounted.current)return;
    const read=++latest.current;
    fresh.current=false;
    setSnapshot(old=>({...old,checking:true}));
    try {
      const data=await get('/api/fleet');
      if(!data?.settings||!data.company||!Array.isArray(data.pending)||!Array.isArray(data.cars))
        throw Error('Получен неполный ответ автопарка.');
      if(!mounted.current||read!==latest.current)return;
      fresh.current=true;
      setSnapshot({data,error:null,checking:false,checkedAt:new Date().toISOString()});
    } catch(e) {
      if(!mounted.current||read!==latest.current)return;
      const hide=e instanceof ApiError&&(e.code==='session_changed'||(e.status>=400&&e.status<500&&e.status!==429));
      setSnapshot(old=>({data:hide?null:old.data,checkedAt:hide?null:old.checkedAt,
        error:e instanceof Error?e.message:'Не удалось получить автопарк.',checking:false}));
    }
  },[]);
  useEffect(()=>{
    mounted.current=true;
    const unsubscribe=onEvent(e=>{
      if(e.type==='order'||e.type==='fleet'||e.type==='connection_restored')void reload();
    });
    void reload();
    return ()=>{mounted.current=false;latest.current++;fresh.current=false;unsubscribe();};
  },[reload]);
  // Settings and QR responses may contain a full object but must not make a
  // previously failed or still pending queue read look current.
  const setData=(data:any)=>setSnapshot(old=>old.data
    ?{...old,data:{...data,pending:old.data.pending}}
    :old);
  return {...snapshot,reload,setData,fresh};
}
function ScopedFleet({scope}:{scope:string}) {
  const f=useFleetOverview();
  const fleetHeading=useRef<HTMLHeadingElement>(null);
  const pendingHeading=useRef<HTMLHeadingElement>(null);
  const retryFrom=useRef<{opener:HTMLButtonElement;preferQueue:boolean}|null>(null);
  const decision=useOwnerDecision(f.reload);
  const queueBlocked=f.checking||!!f.error;
  const retryFleet=(opener:HTMLButtonElement,preferQueue:boolean)=>{
    if(f.checking)return;
    retryFrom.current={opener,preferQueue};
    void f.reload();
  };
  const { me, reload } = useMe();
  const { busy, run } = useAction();
  const restored=cachedFleetDraft?.scope===scope?cachedFleetDraft:null;
  const [s, setS] = useState<any>(()=>restored?.draft.settings??null);
  const [baseline,setBaseline]=useState<any>(()=>restored?.draft.baseline??null);
  const [limits,setLimits]=useState(()=>restored?.draft.limits??{perOrder:'',perMonth:''});
  const [settingsMessage,setSettingsMessage]=useState(()=>restored?.conflict??'');
  const [conflict,setConflict]=useState(()=>restored?.conflict??'');
  const settingsDirty=fleetSettingsDirty(s,baseline,limits);
  const [settingsExpanded,setSettingsExpanded]=useState(settingsDirty);
  const settingsStatus=useRef<HTMLParagraphElement>(null);
  const settingsFocusFrom=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>{if(settingsDirty)setSettingsExpanded(true);},[settingsDirty]);
  useLayoutEffect(()=>{
    const opener=settingsFocusFrom.current;
    if(!opener||conflict||!settingsStatus.current)return;
    settingsFocusFrom.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==opener)return;
    const target=settingsStatus.current;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center',behavior:'instant'});
  },[conflict,settingsMessage,settingsExpanded]);
  const [pdfMessage,setPdfMessage]=useState('');
  const [edo, setEdo] = useState({ edoOperator: '', edoId: '' });
  type EdoValues={edoOperator:string|null;edoId:string|null};
  const [edoBase,setEdoBase]=useState<EdoValues|null>(null);
  const [edoMessage,setEdoMessage]=useState('');
  const [edoBusy,setEdoBusy]=useState(false),[edoUncertain,setEdoUncertain]=useState(false);
  const [edoReview,setEdoReview]=useState(false);
  const edoLock=useRef(false);
  const edoStatus=useRef<HTMLParagraphElement>(null);
  const focusEdoStatus=useRef<{opener:HTMLButtonElement;moved:boolean}|null>(null);
  useLayoutEffect(()=>{
    const trackFocus=(e:FocusEvent)=>{
      const request=focusEdoStatus.current;
      if(request&&e.target!==request.opener&&e.target!==document.body&&e.target!==edoStatus.current)request.moved=true;
    };
    document.addEventListener('focusin',trackFocus);
    return ()=>document.removeEventListener('focusin',trackFocus);
  },[]);
  useLayoutEffect(()=>{
    const request=focusEdoStatus.current,target=edoStatus.current;
    if(edoBusy||!request||!target||!edoMessage)return;
    focusEdoStatus.current=null;
    if(request.moved||!target.closest('details')?.open||
      (document.activeElement!==document.body&&document.activeElement!==request.opener))return;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center',behavior:'instant'});
  },[edoBusy,edoMessage,edoReview]);
  const readEdo=(profile:any):EdoValues=>{
    if(!profile||!('edo_operator' in profile)||!('edo_id' in profile))throw Error('Некорректный ответ ЭДО');
    return {edoOperator:profile.edo_operator??null,edoId:profile.edo_id??null};
  };
  const edoForm=(v:EdoValues)=>({edoOperator:v.edoOperator??'',edoId:v.edoId??''});
  const hasEdoDraft=!!edoBase&&(edo.edoOperator!==(edoBase.edoOperator??'')||edo.edoId!==(edoBase.edoId??''));
  function decideEdoReview(discard:boolean,opener:HTMLButtonElement){
    if(edoLock.current||edoUncertain||!edoBase||!edoReview)return;
    if(discard)setEdo(edoForm(edoBase));
    focusEdoStatus.current={opener,moved:false};
    setEdoReview(false);
    setEdoMessage(discard?'В форме показаны реквизиты последней сверки. Сервер не изменён.':'Черновик оставлен. Сервер не изменён, пока вы не сохраните ЭДО.');
  }
  async function checkEdo(opener:HTMLButtonElement){
    if(edoLock.current)return;
    focusEdoStatus.current={opener,moved:false};setEdoReview(false);
    edoLock.current=true;setEdoBusy(true);
    try{
      const current=readEdo(await get('/api/me'));
      const currentForm=edoForm(current);
      const next=edoBase?{
        edoOperator:edo.edoOperator===(edoBase.edoOperator??'')?currentForm.edoOperator:edo.edoOperator,
        edoId:edo.edoId===(edoBase.edoId??'')?currentForm.edoId:edo.edoId,
      }:currentForm;
      const needsComparison=next.edoOperator!==currentForm.edoOperator||next.edoId!==currentForm.edoId;
      setEdo(next);setEdoBase(current);setEdoUncertain(false);setEdoReview(needsComparison);
      setEdoMessage(needsComparison
        ?'Проверено на сервере. Сравните текущие реквизиты с оставшимся черновиком.'
        :'Проверено на сервере. В форме актуальные реквизиты.');
      f.reload();
    }catch{setEdoMessage('Не удалось сверить ЭДО. Повторите только чтение.');}
    finally{edoLock.current=false;setEdoBusy(false);}
  }
  async function saveEdo(){
    if(edoLock.current||!edoBase||edoUncertain)return;
    const values:EdoValues={edoOperator:edo.edoOperator.trim()||null,edoId:edo.edoId.trim()||null};
    const changes:Partial<EdoValues>={},expectedEdo:Partial<EdoValues>={};
    for(const k of ['edoOperator','edoId'] as const)if(edo[k]!== (edoBase[k]??'')){
      changes[k]=values[k];expectedEdo[k]=edoBase[k];
    }
    if(!Object.keys(changes).length){setEdoMessage('Нет изменённых реквизитов.');return;}
    edoLock.current=true;setEdoBusy(true);setEdoReview(false);setEdoMessage('');
    try{
      const current=readEdo(await patch('/api/me',{...changes,expectedEdo}));
      if((Object.keys(changes) as (keyof EdoValues)[]).some(k=>current[k]!==changes[k])){
        setEdoUncertain(true);setEdoMessage('Ответ не совпадает с отправленными реквизитами. Сверьте ЭДО.');return;
      }
      setEdoBase(current);setEdo(edoForm(current));setEdoMessage('ЭДО сохранено и подтверждено сервером.');
      reload();f.reload();
    }catch{setEdoUncertain(true);setEdoMessage('Сохранение не подтверждено. Возможен конфликт реквизитов или потеря ответа. Сначала проверьте ЭДО.');}
    finally{edoLock.current=false;setEdoBusy(false);}
  }
  const [qrFor, setQrFor] = useState<string | null>(null);
  const [returnTo]=useState(()=>fleetReturn(scope));
  const [expandedCar, setExpandedCar] = useState<string | null>(returnTo?.carId??null);
  const initialEdo=useRef(false);
  useEffect(() => {
    if(!f.data||busy)return;
    const next=s&&baseline?reconcileFleetDraft({settings:s,baseline,limits},f.data.settings):{...freshFleetDraft(f.data.settings),conflicts:[]};
    setS(next.settings);setBaseline(next.baseline);setLimits(next.limits);
    if(next.conflicts.length){const message='Настройки изменились на сервере. Ваш ввод сохранён; проверьте расхождения перед сохранением: '+next.conflicts.join(', ')+'.';setConflict(message);setSettingsMessage(message);}
    if(!initialEdo.current){initialEdo.current=true;const initial={edoOperator:f.data.company.edoOperator??null,edoId:f.data.company.edoId??null};setEdoBase(initial);setEdo(edoForm(initial));}
  }, [f.data,busy]); // eslint-disable-line
  useEffect(()=>{
    if(settingsDirty&&s&&baseline)cachedFleetDraft={scope,draft:{settings:s,baseline,limits},conflict};
    else cachedFleetDraft=null;
  },[scope,s,baseline,limits,settingsDirty,conflict]);
  useLayoutEffect(()=>{
    const retry=retryFrom.current;
    if(!retry||f.checking)return;
    if(f.error){retryFrom.current=null;return;}
    if(!s||!fleetHeading.current)return;
    retryFrom.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==retry.opener)return;
    const target=(retry.preferQueue?pendingHeading.current:null)??fleetHeading.current;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest',behavior:'instant'});
  },[f.data,f.checking,f.error,s]);
  if (me?.owner_id) return <main><div className="empty">Парком управляет владелец машины.</div></main>;
  if (!f.data || !s) return <main><Back to="garage" label="Гараж" />
    {!f.error?<Loading/>:<><Loading error={f.error}/>
      <button type="button" className="btn ghost" aria-disabled={f.checking} onClick={e=>retryFleet(e.currentTarget,false)}>
        {f.checking?'Перечитываем автопарк…':'Повторить загрузку автопарка'}
      </button></>}
  </main>;
  const d = f.data;
  const decide = async (id: string, approve: boolean) => {
    if(!f.fresh.current||queueBlocked||busy||decision.busy)return;
    await decision.decide(id,approve);
  };
  const parseLimit=(key:'perOrder'|'perMonth')=>{
    try{return {value:parseFleetLimit(limits[key],key==='perOrder'?100_000_000:1_000_000_000),error:''};}
    catch(e){return {value:null,error:(e as Error).message};}
  };
  const perOrder=parseLimit('perOrder'),perMonth=parseLimit('perMonth');
  const hiddenLimits=s.mode==='approve';
  async function save() {
    if(!baseline||busy||conflict||(!hiddenLimits&&(perOrder.error||perMonth.error)))return;
    const body:Record<string,unknown>={};
    if(s.mode!==baseline.mode)body.mode=s.mode;
    if(!hiddenLimits&&perOrder.value!==(baseline.perOrder??null))body.perOrder=perOrder.value;
    if(!hiddenLimits&&perMonth.value!==(baseline.perMonth??null))body.perMonth=perMonth.value;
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
    <nav className="fleet-mobile-back" aria-label="Навигация по автопарку"><a href="#/">‹ Рабочий стол</a><span>TRAKSOS · АВТОПАРК</span></nav>
    <header className="fleet-mobile-heading">
      <span className="label">УПРАВЛЕНИЕ АВТОПАРКОМ</span>
      <h1 ref={fleetHeading} tabIndex={-1}>Мои машины</h1>
      <p>Автомобили, водители и заявки вашего автопарка.</p>
      {d.pending.length>0&&<button type="button" className="btn small fleet-owner-queue-jump"
        onClick={()=>{const heading=document.getElementById('fleet-owner-pending');heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'start',behavior:'auto'});}}>
        К заявкам на подтверждение · {d.pending.length}
      </button>}
    </header>
    <div className="fleet-mobile-stats" aria-label="Состояние автопарка">
      <div><strong>{d.cars.length}</strong><small>Машин</small></div>
      <div><strong>{d.cars.filter((c:any)=>!!c.driver).length}</strong><small>С водителем</small></div>
      <div><strong>{queueBlocked?'—':d.pending.length}</strong><small>Ждут решения</small></div>
    </div>
    {(d.pending.length>0||queueBlocked)&&<section className="fleet-mobile-block" aria-labelledby="fleet-owner-pending">
      <h2 id="fleet-owner-pending" ref={pendingHeading} tabIndex={-1}>Ожидают подтверждения</h2>
      {queueBlocked&&<div className={'banner '+(f.error?'warn':'info')} style={{display:'grid',justifyItems:'start',gap:6}}>
        <p role="status" style={{margin:0}}>{f.checking?'Проверяем актуальность заявок…':'Не удалось обновить очередь. Решения недоступны до успешной проверки.'}</p>
        {f.checkedAt&&<p className="note" style={{margin:0}}>Последняя успешная проверка: {fmtTime(f.checkedAt)}.</p>}
        {f.error&&<button type="button" className="btn ghost small" aria-disabled={f.checking} onClick={e=>retryFleet(e.currentTarget,true)}>
          {f.checking?'Перечитываем очередь…':'Повторить загрузку очереди'}
        </button>}
      </div>}
      {d.pending.map((o:any)=><article key={o.id} className="fleet-mobile-pending">
        <strong>{o.driver_name??'Водитель'} · {o.brand??''} {o.plate??''}</strong>
        <p>{o.number!=null?'Заявка №'+o.number:'Заявка'}{o.created_at?' · '+fmtTime(o.created_at):''}</p>
        <p>{SERVICES[o.service]?.name??o.service} · {o.service==='consult'?'Фиксированная стоимость консультации':'Базовая цена выезда'}: {o.amount==null?'уточняется':rub(o.amount)}. Итоговый расчёт может отличаться.</p>
        {o.description&&<p>{o.description}</p>}
        <div className="fleet-mobile-actions">
          <button className="btn" disabled={busy||queueBlocked||decision.busy} onClick={()=>decide(o.id,true)}>Подтвердить</button>
          <button className="btn ghost" disabled={busy||queueBlocked||decision.busy} onClick={()=>decide(o.id,false)}>Отклонить</button>
        </div>
        <a href={`#/order/${o.id}`}>Открыть заявку ›</a>
      </article>)}
    </section>}
    <section className="fleet-mobile-block">
      <div className="fleet-mobile-block-title"><h2>Моя техника</h2><a href="#/garage">В гараж ›</a></div>
      {!d.cars.length&&<p>Автомобилей пока нет. <a href="#/garage">Добавьте машину</a>.</p>}
      {d.cars.map((c:any)=><article key={c.id} className="fleet-mobile-car">
        <a className="fleet-mobile-car-link" href={`#/garage/${c.id}`}
           aria-label={`История и документы автомобиля ${[c.brand,c.model,c.plate||c.vin||c.year||c.id].filter(Boolean).join(' ')}`}>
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
          <small>{c.driver?'По заявкам водителя за месяц: '+rub(c.driver.monthSpent):'Выдайте доступ по QR-наклейке'}</small>
          {c.driver&&<small>Учитываются заявки в работе и предварительные суммы; это не сумма оплат машины.</small>}
        </div>
        <button className="fleet-mobile-expand" type="button" aria-expanded={expandedCar===c.id}
          onClick={()=>setExpandedCar(expandedCar===c.id?null:c.id)}>
          {expandedCar===c.id?'Свернуть данные':'Характеристики, ремонты, запчасти'}
          <span aria-hidden="true">{expandedCar===c.id?'⌃':'›'}</span>
        </button>
        {expandedCar===c.id&&<FleetVehicleDetails key={`${me?.id}:${c.id}`} car={c} scope={scope} returnTo={returnTo?.carId===c.id?returnTo:null}/>}
        <div className="fleet-mobile-actions">
          <button className="btn ghost small" type="button" aria-expanded={qrFor===c.id} aria-controls={'fleet-qr-'+c.id}
            onClick={()=>setQrFor(qrFor===c.id?null:c.id)}>{qrFor===c.id?'Скрыть QR':'QR-наклейка'}</button>
          <button className="btn ghost small" type="button" disabled={busy} onClick={async()=>{
            if(!confirm(`Выпустить новую наклейку для ${[c.brand,c.model,c.plate||c.vin||c.id].filter(Boolean).join(' ')}? Старая наклейка перестанет пускать. ${c.driver?'Текущий водитель потеряет доступ.':'Водитель сейчас не назначен.'}`))return;
            const r=await run(()=>post(`/api/fleet/vehicles/${c.id}/new-qr`),
              c.driver?'Новая наклейка: прежний водитель потерял доступ':'Новая наклейка выпущена');
            if(r)f.setData(r);
          }}>Новая наклейка</button>
        </div>
        <div id={'fleet-qr-'+c.id} hidden={qrFor!==c.id}>{qrFor===c.id&&<Sticker car={c}/>}</div>
      </article>)}
    </section>
    <details className="fleet-mobile-settings" open={settingsExpanded} onToggle={e=>setSettingsExpanded(e.currentTarget.open)}>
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
        <button className="btn" disabled={busy||!!conflict||(!hiddenLimits&&(!!perOrder.error||!!perMonth.error))} onClick={save}>Сохранить настройки</button>
        {settingsMessage&&<p ref={settingsStatus} tabIndex={-1} role="status">{settingsMessage}</p>}
        {settingsDirty&&<p className="note">Несохранённые изменения сохранены в памяти текущей сессии.</p>}
        {conflict&&<button type="button" className="btn ghost small" disabled={busy} onClick={e=>{
          if(!confirm('Заменить черновик актуальными настройками сервера?'))return;
          settingsFocusFrom.current=e.currentTarget;
          setSettingsExpanded(true);
          const next=freshFleetDraft(f.data.settings);
          setS(next.settings);setBaseline(next.baseline);setLimits(next.limits);setConflict('');
          setSettingsMessage('Показаны текущие настройки сервера.');
        }}>Использовать настройки сервера</button>}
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
        <form className="stack" onSubmit={e=>{e.preventDefault();void saveEdo();}}>
        <div className="fleet-mobile-fields">
          <Field label="Оператор ЭДО" hint="Не более 50 символов"><input className="field" maxLength={50} placeholder="СБИС, Диадок…"
            disabled={edoBusy||edoUncertain} value={edo.edoOperator} onChange={e=>setEdo({...edo,edoOperator:e.target.value})}/></Field>
          <Field label="ID участника" hint="Не более 100 символов"><input className="field" maxLength={100} placeholder="ID участника"
            disabled={edoBusy||edoUncertain} value={edo.edoId} onChange={e=>setEdo({...edo,edoId:e.target.value})}/></Field>
        </div>
        {edoBase&&<p className="note fleet-edo-server-values">На сервере (последняя сверка): {edoBase.edoOperator??'оператор не указан'} · {edoBase.edoId??'ID не указан'}</p>}
        <button type="submit" className="btn ghost" disabled={busy||edoBusy||edoUncertain||!edoBase||edo.edoOperator.length>50||edo.edoId.length>100}>Сохранить ЭДО</button>
        <button type="button" className="btn ghost small" disabled={busy||edoBusy} onClick={e=>void checkEdo(e.currentTarget)}>Проверить реквизиты ЭДО</button>
        <p ref={edoStatus} className="fleet-edo-review-status" tabIndex={-1} role="status" aria-atomic="true">{edoMessage}</p>
        {edoReview&&hasEdoDraft&&!edoUncertain&&<div className="card stack" role="group" aria-label="Выбор после сверки ЭДО">
          <p className="note">Черновик отличается от последней сверки.</p>
          <div className="row">
            <button type="button" className="btn ghost small" disabled={busy||edoBusy} onClick={e=>decideEdoReview(true,e.currentTarget)}>Использовать данные сервера</button>
            <button type="button" className="btn ghost small" disabled={busy||edoBusy} onClick={e=>decideEdoReview(false,e.currentTarget)}>Оставить черновик</button>
          </div>
        </div>}
        </form>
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
        {!d.company.inn&&<p>Укажите ИНН компании в <a href="#/profile">профиле</a>.</p>}
      </div>
    </details>
  </main>;

}


// Detailed vehicle workspace reuses the same real history endpoint as the
// client's garage. No invented repairs, prices or fictional model photos.
function FleetVehicleDetails({ car,scope,returnTo }: { car:any;scope:string;returnTo:FleetReturn|null }) {
  const returnEntry=returnTo?.entryId;
  const [tab,setTab]=useState<'spec'|'history'|'parts'>(returnEntry?'history':'spec');
  const restoredEntry=useRef(false);
  const [page,setPage]=useState(()=>Number.isSafeInteger(returnTo?.page)&&returnTo!.page!>0?returnTo!.page!:1);
  const [returnNotice,setReturnNotice]=useState(false);
  const historyNotice=useRef<HTMLParagraphElement>(null);
  const pageLabel=useRef<HTMLSpanElement>(null);
  const focusPage=useRef<{page:number;anchor:HTMLElement}|null>(null);
  const historyRetry=useRef<HTMLButtonElement>(null);
  const historyError=useRef<HTMLDivElement>(null);
  const {me}=useMe();
  const history=usePrivateRead<{items:any[];nextPage:number|null}>(()=>get(`/api/vehicles/${car.id}/history?page=${page}`),
    'fleet-repair-history:'+me?.id+':'+car.id+':'+page,e=>e.type==='order'||e.type==='fleet'||e.type==='connection_restored');
  useEffect(()=>{
    if(tab!=='history'||!history.data)return;
    const frame=requestAnimationFrame(()=>{
      if(returnEntry&&!restoredEntry.current){
        restoredEntry.current=true;
        const el=document.getElementById('fleet-history-'+car.id+'-'+returnEntry);
        if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'center',behavior:'auto'});}
        else setReturnNotice(true);
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[returnEntry,tab,history.data,car.id]);
  useEffect(()=>{if(returnNotice&&tab==='history')historyNotice.current?.focus();},[returnNotice,tab]);
  useLayoutEffect(()=>{
    const next=focusPage.current;
    if(tab!=='history'){focusPage.current=null;return;}
    if(!next||next.page!==page||history.loading)return;
    const target=history.error?historyRetry.current:history.data?pageLabel.current:null;
    if(!target)return;
    focusPage.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==next.anchor)return;
    target.focus({preventScroll:true});
    (history.error?historyError.current:target)?.scrollIntoView({block:history.error?'center':'nearest',behavior:'instant'});
  },[tab,page,history.loading,history.error,history.data]);
  function changePage(next:number,anchor:HTMLElement){
    restoredEntry.current=true;focusPage.current={page:next,anchor};setReturnNotice(false);setPage(next);
  }
  const bookingStatuses:Record<string,string>={new:'Новая заявка',clarify:'Нужно уточнение',expected:'Ожидается машина',arrived:'Машина приехала',diagnostics:'Диагностика',in_work:'В работе',waiting_part:'Ждём запчасть',agreeing:'Согласуем с клиентом',closed:'Закрыта',requested:'Запрошена',submitted:'Передана',pending:'Ожидает подтверждения',confirmed:'Подтверждена',accepted:'Принята',in_progress:'Машина в СТО',ready:'Работы завершены',invoiced:'Счёт выставлен',disputed:'Спор по счёту',declined:'Отклонена',cancelled:'Отменена',completed:'Завершена'};
  const tabs: Array<['spec'|'history'|'parts',string]>=[
    ['spec','Характеристики'],['history','История ремонтов'],['parts','Запчасти'],
  ];
  return <section className="fleet-vehicle-detail" aria-label={'Карточка '+car.brand+' '+(car.model||'')}>
    <nav className="fleet-detail-tabs" aria-label="Разделы машины">
      {tabs.map(([id,name])=><button key={id} type="button" className="chip"
        aria-pressed={tab===id} onClick={()=>setTab(id)}>{name}</button>)}
    </nav>
    <div className="fleet-vehicle-spec" hidden={tab!=='spec'} style={tab!=='spec'?{display:'none'}:undefined}>
      <div><span>Марка</span><b>{car.brand}</b></div>
      <div><span>Модель</span><b>{car.model||'Не заполнена'}</b></div>
      <div><span>Год выпуска</span><b>{car.year||'Не указан'}</b></div>
      <div><span>Госномер</span><b>{car.plate||'Не указан'}</b></div>
      <div><span>Водитель</span><b>{fleetDriverLabel(car.driver)}</b></div>
      <div><span>Полуприцеп</span><b>{car.trailerPlate||'Не указан'}</b></div>
      <p className="note">Марку, модель и год выбирают в «Моём гараже». Важные технические сведения должны подтверждаться по документам автомобиля.</p>
      <a className="btn ghost small" href={`#/garage/${encodeURIComponent(car.id)}?section=details`}>Мой гараж · изменить транспорт</a>
      <FleetMaintenanceDatesPanel vehicleId={car.id}/>
    </div>
    {tab==='history'&&<div className="fleet-repair-history stack">
      {returnNotice&&<div className="stack">
        <p className="note" role="status" tabIndex={-1} ref={historyNotice}>Этой записи больше нет на прежней странице. Проверьте соседние страницы или откройте историю с начала.</p>
        <button type="button" className="btn ghost small" onClick={e=>{
          if(page===1){
            focusPage.current={page:1,anchor:e.currentTarget};setReturnNotice(false);void history.reload();
          }else changePage(1,e.currentTarget);
        }}>К началу истории</button>
      </div>}
      {history.error?<div className="stack" ref={historyError} style={{scrollMarginBlock:'84px 76px'}}>
        <p className="note" role="alert">Не удалось загрузить историю ремонтов.</p>
        <button ref={historyRetry} type="button" className="btn ghost small" onClick={e=>{
          focusPage.current={page,anchor:e.currentTarget};void history.reload();
        }}>Повторить загрузку истории ремонтов</button>
      </div>:!history.data?<Loading/>:history.data.items.length===0
        ?<div className="empty">{page>1?'На этой странице больше нет записей.':'По этой машине пока нет обращений.'}</div>
        :history.data.items.map((o:any)=><a key={o.id} id={'fleet-history-'+car.id+'-'+o.id} className="fleet-history-entry" href={o.kind==='service'?`#/booking/${o.id}`:`#/order/${o.id}`}
          onClick={e=>{if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey)window.history.replaceState({...window.history.state,fleetReturn:{scope,carId:car.id,entryId:o.id,page}},'');}}>
          <span className="fleet-history-date">{fmtTime(o.created_at)}</span>
          <div className="fleet-history-title"><b>{o.kind==='service'?'Ремонт на СТО':SERVICES[o.service]?.name||'Помощь на дороге'}</b>
            <span className="fleet-history-status">{(o.kind==='service'?bookingStatuses[o.status]:STATUS[o.status]?.name)??'Статус уточняется'}</span></div>
          {o.description&&<span>{o.description}</span>}
          {o.result_note&&<small>Комментарий мастера: {o.result_note}</small>}
          <small className="fleet-history-open">Открыть запись <span aria-hidden="true">→</span></small>
        </a>)}
      {(page>1||history.data?.nextPage)&&<nav className="fleet-history-pagination" aria-label="Страницы истории ремонтов">
        <button type="button" className="btn ghost small" disabled={page===1||history.loading} onClick={e=>changePage(page-1,e.currentTarget)}>Назад</button>
        <span ref={pageLabel} tabIndex={-1}>Страница {page}</span>
        <button type="button" className="btn ghost small" disabled={!history.data?.nextPage} onClick={e=>changePage(history.data!.nextPage!,e.currentTarget)}>Далее</button>
      </nav>}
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
      <div>Сканируйте QR → войдите по паролю.<br>Нет аккаунта? Регистрация с SMS.<br>Если открылся первый обзор, завершите его.<br>Затем нажмите «Я водитель этой машины».<br>Если страница закрылась, отсканируйте наклейку снова.</div></div><script>setTimeout(()=>print(),300)</script>`);
    w.document.close();
  }
  return (
    <div className="stack" style={{ alignItems: 'center' }}>
      <div style={{ width: 200, background: '#fff', borderRadius: 12, padding: 8 }} dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label={`QR-код для входа водителя ${car.brand} ${car.plate ?? ''}`} />
      <span className="note" style={{ textAlign: 'center' }}>Водитель сканирует наклейку: с аккаунтом входит по паролю, без аккаунта регистрируется и подтверждает номер по SMS один раз. Если открылся первый обзор, завершает его. Затем нажимает «Я водитель этой машины», чтобы получить доступ. Если страница закрылась, сканирует наклейку снова. Предыдущий водитель теряет доступ.</span>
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
  const { me, reload } = useMe();
  const info = usePrivateRead(async()=>{
    try{return await get(`/api/qr/${code}`);}
    catch(e){if(e instanceof ApiError&&(e.status===404||e.status===410))throw Error('Наклейка не найдена или больше не действует. Попросите владельца проверить QR.');throw e;}
  },'qr:'+code+':'+(me?.id??'guest')+':'+getSessionEpoch());
  const { busy, run } = useAction();
  useEffect(() => { try { sessionStorage.setItem('traksos.qr', code); } catch { /* */ } }, [code]);
  if (!info.data) return <main><Loading error={info.error} />{info.error&&<button type="button" className="btn ghost" disabled={info.loading} onClick={()=>{void info.reload();}}>Повторить проверку наклейки</button>}</main>;
  const v = info.data;
  const join = async () => {
    const r = await run(() => post(`/api/qr/${code}/join`), 'Готово — вы водитель этой машины');
    // A failed join must keep the QR intent for retry after a transient error.
    // Never clear it before the server confirms that vehicle access was granted.
    if (r) {
      try { sessionStorage.removeItem('traksos.qr'); } catch { /* private browsing */ }
      await reload();
      go('');
    }
  };
  return (
    <main>
      <div>
        <h1>{v.brand} {v.model ?? ''}</h1>
        <div className="sub">{v.plate ?? ''} · парк «{v.owner}». Войдите в аккаунт, затем подтвердите привязку к этой машине. После привязки будут доступны разрешённые действия: SOS, мастер, эвакуатор.</div>
      </div>
      {me ? (
        <div className="card">
          <b>Вы вошли как {me.name ?? me.phone}</b>
          <span className="note">Прежний водитель этой машины потеряет доступ. Все ваши заказы и чаты по ней видит владелец.</span>
          <button className="btn" disabled={busy} onClick={join}>Я водитель этой машины</button>
        </div>
      ) : <Login driver />}
    </main>
  );
}

/** Водителю в форме заявки: что разрешено и до какой суммы */
export function DriverRules() {
  const { me } = useMe();
  const r=usePrivateRead<any>(()=>me?.owner_id?get('/api/fleet/rules'):Promise.resolve(null),'driver-rules:'+me?.id+':'+me?.owner_id+':'+getSessionEpoch(),e=>e.type==='connection_restored'||e.type==='fleet');
  if(!me?.owner_id)return null;
  if (!r.data) return <div className="banner warn" role="status">{r.error?'Правила парка пока не проверены.':'Проверяем правила парка…'}{r.error&&<button type="button" className="btn ghost small" onClick={()=>{void r.reload();}}>Повторить проверку правил</button>}</div>;
  const d = r.data;
  return (
    <div className="banner col">
      <b>Вы водитель парка «{d.owner}»</b>
      <span className="note">{d.mode === 'approve' ? 'Обычные заявки оформляются после подтверждения владельцем.'
        : d.perOrder != null || d.perMonth != null ? `Лимит самостоятельного оформления: ${d.perOrder != null ? rub(d.perOrder) + ' за заказ' : ''}${d.perOrder != null && d.perMonth != null ? ' и ' : ''}${d.perMonth != null ? rub(d.perMonth) + ' в месяц' : ''}. При превышении требуется подтверждение владельца.`
        : 'Для разрешённых услуг лимит суммы при оформлении не задан.'}</span>
      {d.mode!=='approve'&&d.perMonth!=null&&<span className="note">В месячном лимите учтено {rub(d.monthSpent)} по вашим заявкам в этом парке, включая заявки в работе и предварительные суммы. Это не сумма оплат.</span>}
      <span className="note">При оформлении выезда учитывается предварительная стоимость выезда, при консультации — её фиксированная стоимость. Лимит не гарантирует итоговую стоимость выезда: расчёт работ подтверждается отдельно.</span>
      <span className="note">При SOS предварительное подтверждение по правилам парка не требуется.</span>
    </div>
  );
}
