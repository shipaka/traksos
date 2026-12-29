import {InnInput,validInnLength} from '../innInput.tsx';
// Кабинет исполнителя по разделам: профиль — отдельно, фильтр заявок — отдельно, деньги — отдельно.
// Каждый раздел — своя короткая страница со своей кнопкой «Сохранить», ничего не листается до конца.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {ledgerOperationMatches} from './slaFinancePresentation20261209.ts';
import {performerKindLabel,scheduleTimeOptions,adjustScheduleStart,adjustScheduleEnd,hasWorkingDay,carRemovalPrompt} from './performerSchedulePresentation20261211.ts';
import { get, put, post, rub, fmtTime, fmtPhone, getSessionEpoch, onEvent } from '../api.ts';
import { BRANDS, BRAND_LEVELS, SERVICES } from '../dict.ts';
import {sameSettingsDraft,partitionBrands,filterBrandNames,changeBrandSelection,optionalNumericReset} from './performerBrandSettings20261211.ts';
import {wholeExtraDraft,validWholeExtra,tariffHint,extraErrorTab} from './performerPriceDraft20261211.ts';
import { FEE_PURPOSE } from '../dict.ts';
import { PerformerPeriodFinance } from './performerPeriodFinance.tsx';
import { useLoad, useAction, useMe, go, Loading, Field, RubInput, Back } from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';

const SPECIALTIES: { id: string; name: string }[] = [
  { id: 'electric', name: 'Электрика' }, { id: 'diag', name: 'Диагностика' }, { id: 'air', name: 'Пневма, тормоза' },
  { id: 'autonomy', name: 'Автономки' }, { id: 'tyre', name: 'Шиномонтаж' }, { id: 'hydraulics', name: 'Гидравлика' }, { id: 'consult', name: 'Консультации' },
];

/** Сохранить часть профиля: kind обязателен, остальное — только то, что меняем */
function useSave() {
  const { me, reload } = useMe();
  const { busy, run } = useAction();
  const kind = me?.performer?.kind ?? (me?.roles.includes('tow') ? 'tow' : 'master');
  const save = async (patch: Record<string, unknown>, text = 'Сохранено') => {
    const r = await run(() => put('/api/performer/profile', { kind, ...patch }), text);
    if (r) await reload();
    return r;
  };
  return { busy, save, kind };
}

// Профиль: список разделов ----------------------------------------------------

export function PerformerHub() {
  const { me } = useMe();
  const p = me?.performer;
  if (!p) return <PerformerOnboarding />;
  const cars = (p.cars?.length ? p.cars : p.car ? [p.car] : []) as any[];
  const rows: [string, string, string][] = [
    ['work/me/about', 'Кто вы', `${me?.name ?? 'Имя не указано'} · ${performerKindLabel(p.kind)}`],
    ['work/me/phone', 'Телефон и вход', fmtPhone(me!.phone)],
    ...(p.kind === 'ecu' ? [['work', 'Моя стационарная мастерская ЭБУ', 'Адрес, диагностика и входящие заключения']] as [string,string,string][] : [['work/me/cars', p.kind === 'tow' ? 'Эвакуаторы' : 'Машины', cars.length ? `${cars.length} из 3 · сегодня: ${p.car?.brand ?? '—'} ${p.car?.plate ?? ''}` : 'не добавлены']] as [string,string,string][]),
    ['work/me/schedule', 'Распорядок', p.schedule?.on ? `${dayList(p.schedule.days)} · выезды ${p.schedule.from}–${p.schedule.to} · телефон до ${p.schedule.phoneTo} МСК` : 'не задан — заявки идут, пока вы на линии'],
    ['work/me/tax', 'Налоговый статус', p.tax_status ? `${p.tax_status === 'ip' ? 'ИП' : 'Самозанятый'} · ИНН ${p.inn ?? '—'}` : 'не указан'],
    ['work/me/money', 'Финансы', 'баланс, начисления, списания, выплаты'],
    ...(me && me.roles.includes('master') && p.kind==='master' && 'masterWorkTemplatesEnabled' in me && me.masterWorkTemplatesEnabled===true
      ? [['work/me/work-templates','Личные шаблоны работ','черновики типовых работ и история']] as [string,string,string][] : []),
    ['invite', 'Пригласить и получать баллы', 'баллы используются по действующим правилам программы'],
    ['work/me/level', 'Мой уровень и точность', 'Новичок · Проверенный · Лучший, точность подсказок по телефону'],
    ['work/docs', 'Проверка и фото', p.verification === 'approved' ? 'пройдена' : p.submitted_at ? 'на проверке' : 'нужно пройти'],
    ['support', 'Поддержка', 'обращения и ответы'],
    ['help', 'Справка', 'как приходят заявки, комиссия, опоздания'],
    ['privacy', 'Персональные данные', 'скачать, исправить, удалить'],
    ['reviews', 'Отзывы обо мне', 'оспорить несправедливый'],
    ['rules', 'Правила площадки', 'комиссия, нарушения, что влияет на поиск'],
    ['appeal', 'Оспорить нарушение', 'открыто всегда'],
    ...(me?.roles.includes('service')
      ? [['base', 'Моя СТО', 'отдельный кабинет стационарного ремонта и записи']] as [string, string, string][]
      : [['base/me', 'Подключить свою СТО', 'отдельная карточка, специализации и проверка СТО']] as [string, string, string][]),
    ['profile', 'Аккаунт', 'личные данные, защита входа и выход'],
  ];
  return (
    <main className="performer-workspace stack">
      <section className="internal-role-hero internal-role-hero-performer"><span>TRAKSOS · {p.kind==='ecu' ? 'СТАЦИОНАРНЫЙ СПЕЦИАЛИСТ ЭБУ' : 'ВЫЕЗДНОЙ СПЕЦИАЛИСТ'}</span><h1>Профиль</h1><p>Всё по разделам — откройте нужный.</p><a className="btn" href="#/work">← На линию и к заявкам</a></section>
      <section className="performer-live-insights" aria-label="Обзор профиля исполнителя">
        {p.kind!=='ecu' && <div><span>Моя техника</span><strong>{cars.length}</strong><small>{p.kind==='tow'?'эвакуаторов':'автомобилей'}</small></div>}
        <div><span>Проверка</span><strong className="performer-verify">{p.verification==='approved'?'✓':p.verification==='rejected'?'!':'…'}</strong>
          <small>{p.verification==='approved'?'пройдена':p.verification==='rejected'?'требует исправления':'в процессе'}</small></div>
        <div><span>График</span><strong className="performer-verify">{p.schedule?.on?'●':'○'}</strong>
          <small>{p.schedule?.on?'установлен':'не задан'}</small></div>
      </section>
      <div className="stack">
        {rows.map(([to, t, sub]) => (
          <button key={to} className="linkrow" onClick={() => go(to)}><span><b>{t}</b><small>{sub}</small></span><span aria-hidden="true">›</span></button>
        ))}
      </div>
    </main>
  );
}

/** Первый вход исполнителя: только то, без чего нельзя начать, — остальное потом в разделах */
function PerformerOnboarding() {
  const { me, reload } = useMe();
  const { busy, run } = useAction();
  const [kind, setKind] = useState(me?.roles.includes('tow') ? 'tow' : 'master');
  const canTow = !!me?.roles.includes('tow');
  const canMaster = !!me?.roles.includes('master') || (!!me?.roles.includes('service') && !me?.roles.includes('tow'));
  const [name, setName] = useState(me?.name ?? '');
  const [spec, setSpec] = useState<string[]>(() => {
    // Apply the specializations chosen at partner sign-up, but validate ids.
    try {
      const picked = JSON.parse(sessionStorage.getItem('traksos.masterSpecialties') || 'null');
      const valid = Array.isArray(picked)
        ? picked.filter((id): id is string => typeof id === 'string' && SPECIALTIES.some(s => s.id === id))
        : [];
      return valid.length ? [...new Set<string>(valid)] : ['electric'];
    } catch { return ['electric']; }
  });
  const [car, setCar] = useState({ brand: '', color: '', plate: '' });
  const [taxStatus, setTax] = useState('');
  const [inn, setInn] = useState('');
  const isTow = kind === 'tow';
  const isEcu = kind === 'ecu';
  const taxIncomplete=!!(taxStatus||inn)&&(!taxStatus||!validInnLength(inn,true));
  async function save() {
    if(taxIncomplete)return;
    const cleanCar = { brand: car.brand.trim(), color: car.color.trim(), plate: car.plate.trim().toUpperCase() };
    const hasCar = !isEcu && !!cleanCar.brand && !!cleanCar.plate;
    const body: any = { kind, name: name.trim() || undefined, taxStatus: taxStatus || null, inn: inn || null,
      cars: hasCar ? [cleanCar] : [], car: hasCar ? cleanCar : null };
    if (!isTow && !isEcu) body.specialties = spec;
    if (await run(() => put('/api/performer/profile', body), 'Профиль сохранён. Фото для добровольной проверки можно добавить отдельно')) {
      try { sessionStorage.removeItem('traksos.masterSpecialties'); } catch {}
      await reload(); go('work/docs');
    }
  }
  return (
    <main className="performer-onboarding">
      <div><h1>Станьте исполнителем</h1><div className="sub">Четыре коротких шага. Марки, цены и остальное настроите потом в профиле.</div></div>
      <div className="step-card">
        <div className="step-head"><span className="step-n">1</span><b>Кто вы</b></div>
        <div className="grid2">
          {canMaster && <button type="button" className="seg" aria-pressed={kind === 'master'} onClick={() => setKind('master')}>Мастер</button>}
          {canMaster && <button type="button" className="seg" aria-pressed={kind === 'ecu'} onClick={() => setKind('ecu')}>Ремонт ЭБУ · стационарно</button>}
          {canTow && <button type="button" className="seg" aria-pressed={kind === 'tow'} onClick={() => setKind('tow')}>Эвакуатор</button>}
        </div>
        <input className="field" placeholder="Имя, как увидят клиенты" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {!isTow && !isEcu && (
        <div className="step-card">
          <div className="step-head"><span className="step-n">2</span><b>Что делаете</b></div>
          <div className="row">{SPECIALTIES.map((s) => (
            <button key={s.id} type="button" className="chip" aria-pressed={spec.includes(s.id)}
              onClick={() => setSpec(spec.includes(s.id) ? spec.filter((x) => x !== s.id) : [...spec, s.id])}>{s.name}</button>
          ))}</div>
        </div>
      )}
      {!isEcu && <div className="step-card">
        <div className="step-head"><span className="step-n">{isTow ? 2 : 3}</span><b>{isTow ? 'Эвакуатор' : 'Машина, на которой приезжаете'}</b></div>
        <CarInputs car={car} onChange={setCar} tow={isTow} />
      </div>}
      <div className="step-card">
        <div className="step-head"><span className="step-n">{isEcu ? 2 : isTow ? 3 : 4}</span><b>Налоговый статус</b></div>
        <TaxInputs taxStatus={taxStatus} inn={inn} onChange={(t, i) => { setTax(t); setInn(i); }} />
      </div>
      <button className="btn" disabled={busy || taxIncomplete || !name || (!isTow && !isEcu && !spec.length)} onClick={save}>Дальше — добровольная проверка</button>
    </main>
  );
}

// Кто вы ----------------------------------------------------------------------

export function AboutSection() {
  const { me } = useMe();
  // An account switch must discard the previous user's form draft and API data.
  return <AboutSectionForUser key={me?.id ?? 'signed-out'} />;
}
function AboutSectionForUser() {
  const { me } = useMe();
  const p = me!.performer!;
  const { busy, save } = useSave();
  const [name, setName] = useState(me?.name ?? '');
  return (
    <main>
      <Back to="work/me" label="Профиль" />
      <h1>Кто вы</h1>
      <Field label="Имя, как увидят клиенты"><input className="field" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="card">
        <dl className="kv">
          <dt>Кто</dt><dd>{p.kind === 'tow' ? 'Эвакуатор' : p.kind === 'ecu' ? 'Ремонтник ЭБУ (стационарно)' : 'Мастер'}</dd>
          <dt>Рейтинг</dt><dd>{me?.rating ? `★ ${Number(me.rating).toFixed(1)} · ${me.rating_count} оценок` : 'пока нет оценок'}</dd>
          <dt>Проверка</dt><dd>{p.verification === 'approved' ? 'Пройдена' : p.verification === 'rejected' ? 'Не пройдена' : 'Ещё не пройдена'}</dd>
        </dl>
        <span className="note">Услуги, марки и цены — в «Фильтре заявок».</span>
      </div>
      <button className="btn" disabled={busy || !name.trim()} onClick={() => save({ name: name.trim() })}>Сохранить</button>
    </main>
  );
}

// Телефон и вход --------------------------------------------------------------

export function PhoneSection() {
  const { me } = useMe();
  return (
    <main>
      <Back to="work/me" label="Профиль" />
      <h1>Телефон и вход</h1>
      <div className="card">
        <dl className="kv"><dt>Номер</dt><dd>{fmtPhone(me!.phone)}</dd></dl>
        <span className="note">Вход — по этому номеру и паролю, без SMS. SMS-код нужен только для регистрации и восстановления доступа. Клиенты ваш номер не видят: звонки идут через TrakSOS.</span>
      </div>
      <a className="btn ghost" href="#/support/new">Сменить номер — через поддержку</a>
      <span className="note">Номер меняем только после проверки, что это вы: на нём ваши выплаты и рейтинг.</span>
    </main>
  );
}

// Машины ----------------------------------------------------------------------

function CarInputs({ car, onChange, tow }: { car: { brand: string; color?: string; plate: string }; onChange: (c: any) => void; tow?: boolean }) {
  return (
    <>
      <Field label={tow?'Марка эвакуатора':'Марка'}><input className="field" maxLength={50} placeholder={tow ? 'Марка эвакуатора: MAN TGS' : 'Марка: Lada Largus'} value={car.brand} onChange={(e) => onChange({ ...car, brand: e.target.value })} /></Field>
      <div className="grid2">
        <Field label="Цвет"><input className="field" maxLength={30} placeholder="Цвет" value={car.color ?? ''} onChange={(e) => onChange({ ...car, color: e.target.value })} /></Field>
        <Field label="Госномер"><input className="field" maxLength={15} placeholder="Госномер" value={car.plate} onChange={(e) => onChange({ ...car, plate: e.target.value.toUpperCase() })} /></Field>
      </div>
    </>
  );
}

export function CarsSection() {
  const { me } = useMe();
  // An account switch must discard the previous user's form draft and API data.
  return <CarsSectionForUser key={me?.id ?? 'signed-out'} />;
}
function CarsSectionForUser() {
  const { me } = useMe();
  const p = me!.performer!;
  const { busy, save } = useSave();
  const [cars, setCars] = useState<any[]>(p.cars?.length ? p.cars : p.car ? [p.car] : []);
  const [today, setToday] = useState<string>(p.car?.plate ?? cars[0]?.plate ?? '');
  const [add, setAdd] = useState({ brand: '', color: '', plate: '' });
  const cleanAdd = { brand: add.brand.trim(), color: add.color.trim(), plate: add.plate.trim().toUpperCase() };
  const plateKey=(value:string)=>value.toUpperCase().replace(/[\s-]/g,'').replace(/[ABEKMHOPCTYX]/g,c=>({'A':'А','B':'В','E':'Е','K':'К','M':'М','H':'Н','O':'О','P':'Р','C':'С','T':'Т','Y':'У','X':'Х'} as Record<string,string>)[c]);
  const duplicateCar = cleanAdd.plate ? cars.find(c => plateKey(String(c.plate)) === plateKey(cleanAdd.plate)) : undefined;
  const duplicatePlate = !!duplicateCar;
  const dirty=!!(add.brand.trim()||add.color.trim()||add.plate.trim());
  useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
  const [checking,setChecking]=useState(false);
  const [carNotice,setCarNotice]=useState('');
  const [uncertain,setUncertain]=useState(false);
  const readCars=async()=>{
    setChecking(true);
    try{const current=await get<any>('/api/me');if(current.id!==me!.id||!current.performer)throw Error('Профиль изменился');const next=current.performer;const list=next.cars?.length?next.cars:next.car?[next.car]:[];setCars(list);setToday(next.car?.plate??'');setUncertain(false);setCarNotice('Сверено с сервером: текущая машина '+(next.car?.plate??'не выбрана'));}
    catch{setUncertain(true);setCarNotice('Не удалось проверить сохранённые машины. Повторите чтение, не запись.');}
    finally{setChecking(false);}
  };
  const tow = p.kind === 'tow';
  const commit = async(list:any[],t:string)=>{
    if(checking||uncertain)return;
    const result=await save({cars:list,car:list.find(c=>c.plate===t)??list[0]??null},'Машины сохранены');
    if(!result)await readCars();else setCarNotice('');
    return result;
  };
  return (
    <main>
      <Back to="work/me" label="Профиль" />
      <div><h1>{tow ? 'Эвакуаторы' : 'Машины'}</h1><div className="sub">До трёх. Клиент видит ту, на которой вы сегодня, — и сверяет госномер, когда вы приедете.</div></div>
      {carNotice&&<div role="status" className="note">{carNotice}{uncertain&&<button type="button" className="btn ghost small" disabled={checking} onClick={()=>void readCars()}>Сверить машины</button>}</div>}
      {cars.map((c) => (
        <div key={c.plate} id={'performer-car-'+encodeURIComponent(c.plate)} tabIndex={-1} className={`card ${today === c.plate ? 'hi' : ''}`}>
          <div className="between"><b>{c.brand}{c.color ? `, ${c.color}` : ''}</b><span className="pill">{c.plate}</span></div>
          <div className="row">
            {today === c.plate ? <span className="pill good">Сегодня на ней</span>
              : <button className="btn ghost small" disabled={busy||checking||uncertain} onClick={async () => { if (await commit(cars, c.plate)) setToday(c.plate); }}>Сегодня на этой</button>}
            <button className="btn bad small" disabled={busy||checking||uncertain || cars.length === 1} onClick={async () => {
              const list = cars.filter((x) => x.plate !== c.plate);
              const t = today === c.plate ? list[0]?.plate ?? '' : today;
              if(!window.confirm(carRemovalPrompt(c,today,list.find(x=>x.plate===t))))return;
              if (await commit(list, t)) { setCars(list); setToday(t); }
            }}>Убрать</button>
          </div>
        </div>
      ))}
      {cars.length < 3 && (
        <div className="card">
          <b>Добавить {tow ? 'эвакуатор' : 'машину'}</b>
          <CarInputs car={add} onChange={setAdd} tow={tow} />
          <button className="btn" disabled={busy||checking||uncertain || !cleanAdd.brand || !cleanAdd.plate || duplicatePlate} onClick={async () => {
            const list = [...cars, cleanAdd];
            const t = today || cleanAdd.plate;
            if (await commit(list, t)) { setCars(list); setToday(t); setAdd({ brand: '', color: '', plate: '' }); }
          }}>Добавить</button>
          {duplicateCar&&<div className="stack"><span className="note" role="alert">Машина с таким госномером уже добавлена: {duplicateCar.plate}.</span><button type="button" className="btn ghost small" onClick={()=>document.getElementById('performer-car-'+encodeURIComponent(duplicateCar.plate))?.focus()}>Перейти к существующей машине</button></div>}
          {cars.length > 0 && <span className="note">Новую машину модератор может попросить подтвердить фото.</span>}
        </div>
      )}
    </main>
  );
}

// Распорядок -------------------------------------------------------------------

const WEEK: [string, string][] = [['mon', 'Пн'], ['tue', 'Вт'], ['wed', 'Ср'], ['thu', 'Чт'], ['fri', 'Пт'], ['sat', 'Сб'], ['sun', 'Вс']];
const dayList = (d: Record<string, boolean>) => WEEK.filter(([k]) => d?.[k]).map(([, n]) => n).join(', ') || 'нет рабочих дней';

export function ScheduleSection() {
  const { me } = useMe();
  // An account switch must discard the previous user's form draft and API data.
  return <ScheduleSectionForUser key={me?.id ?? 'signed-out'} />;
}
function ScheduleSectionForUser() {
  const { me } = useMe();
  const p = me!.performer!;
  const { busy, run } = useAction();
  // Mobile 618: start with two short disclosures instead of a tall form.
  // Keep each disclosure state when a user selects a working day/time.
  const [daysExpanded, setDaysExpanded] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 900);
  const [hoursExpanded, setHoursExpanded] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 900);
  const { reload } = useMe();
  const [s, setS] = useState(() => p.schedule ? {...p.schedule,phoneTo:p.schedule.phoneTo??p.schedule.to} : { on: false, days: { mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false }, from: '09:00', to: '18:00', phoneTo: '20:00' });
  type AdjustedTimes=Partial<Pick<typeof s,'to'|'phoneTo'>>;
  const [adjusted,setAdjusted]=useState<AdjustedTimes>({});
  // Each hint records the value the form actually chose for that field.
  // Manual edits clear only that field; a new automatic change replaces it.
  const noteAdjustment=(next:{to:string;phoneTo:string},manual?:keyof AdjustedTimes)=>{
    setAdjusted(previous=>{
      const values={...previous};
      for(const field of ['to','phoneTo'] as const){
        if(field===manual)delete values[field];
        else if(next[field]!==s[field])values[field]=next[field];
      }
      return values;
    });
  };
  const emptyDays=s.on&&!hasWorkingDay(s.days);
  const scheduleKey=(value:typeof s)=>JSON.stringify([value.on,value.from,value.to,value.phoneTo,...WEEK.map(([day])=>!!value.days?.[day])]);
  const copyDraft=(value:typeof s)=>({...value,days:{...value.days}});
  const [savedDraft,setSavedDraft]=useState(()=>copyDraft(s));
  const [unconfirmedSave,setUnconfirmedSave]=useState(false);
  const scheduleToggle=useRef<HTMLButtonElement>(null);
  const dirty=scheduleKey(s)!==scheduleKey(savedDraft);
  const cancelDraft=()=>{
    if(busy||unconfirmedSave)return;
    scheduleToggle.current?.focus();
    setS(copyDraft(savedDraft));
    setAdjusted({});
  };
  const adjustment=dirty?[
    adjusted.to===s.to?'Конец выездов: '+s.to:'',
    adjusted.phoneTo===s.phoneTo?'Телефон до: '+s.phoneTo:'',
  ].filter(Boolean).join(' · '):'';
  useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
  const sel = (v: string, on: (x: string) => void, min?: string, strictlyLater = false, stopBeforeLast = false) => (
    <select className="field" disabled={busy} value={v} onChange={(e) => on(e.target.value)}>
      {scheduleTimeOptions(v,min,strictlyLater,stopBeforeLast)
        .map((t) => <option key={t} value={t}>{t}</option>)}
    </select>
  );
  // Keep all three times valid after changing the beginning of the day.
  const changeStart = (from: string) => {
    const next=adjustScheduleStart(s,from);
    noteAdjustment(next);
    setS({...s,...next});
  };
  return (
    <main className="performer-schedule stack">
      <a className="note" href="#/work/me" style={{ textDecoration: 'none' }} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        if (busy || (dirty && !window.confirm('Выйти в профиль без сохранения графика?'))) event.preventDefault();
      }}>← Профиль</a>
      <div><h1>Распорядок</h1><div className="sub">Все часы — московское время (МСК). Вне рабочих часов заявки не предлагаются; ручной выход на линию может временно продлить работу.</div></div>
      <VacationToggle />
      {emptyDays&&<p role="alert" className="err">Нет рабочих дней: автоматически заявки не будут предлагаться. Выберите рабочий день или включите паузу в отдельной настройке выше. «Без графика» не является паузой.</p>}
      <button ref={scheduleToggle} className="opt performer-schedule-enabled" disabled={busy} aria-pressed={s.on} onClick={() => setS({ ...s, on: !s.on })}>
        <b>{s.on ? '✓ Работаю по графику' : 'Без графика'}</b><small>{s.on ? 'Заявки — только в рабочие дни и часы' : 'Заявки идут всегда, пока вы на линии'}</small>
      </button>
      {s.on && (
        <>
          <details className="performer-schedule-accordion" open={daysExpanded}
            onToggle={event => setDaysExpanded(event.currentTarget.open)}>
            <summary><span>Рабочие дни<small>{dayList(s.days)}</small></span><span aria-hidden="true">⌄</span></summary>
            <div className="performer-schedule-panel">
              <div className="grid7" role="group" aria-label="Выбрать рабочие дни">{WEEK.map(([k, n]) => (
                <button key={k} type="button" className="seg" disabled={busy} aria-pressed={!!s.days[k]}
                  onClick={() => setS({ ...s, days: { ...s.days, [k]: !s.days[k] } })}>{n}</button>
              ))}</div>
            </div>
          </details>
          <details className="performer-schedule-accordion" open={hoursExpanded}
            onToggle={event => setHoursExpanded(event.currentTarget.open)}>
            <summary><span>Выезды и телефон<small>Выезды {s.from}–{s.to} · связь до {s.phoneTo} МСК</small></span><span aria-hidden="true">⌄</span></summary>
            <div className="performer-schedule-panel">
              <div className="grid2">
                <label>Начало выездов{sel(s.from, changeStart, undefined, false, true)}</label>
                <label>Конец выездов{sel(s.to, v => {const next=adjustScheduleEnd(s,v);noteAdjustment(next,'to');setS({...s,...next});}, s.from, true)}</label>
              </div>
              <span className="note">В эти часы приходят все заявки. Интервал заканчивается в те же сутки МСК; ночная смена через полночь пока не поддерживается. Для работы вне графика используйте ручной выход на линию.</span>
              {adjustment&&<p role="status" className="note">Автоматическая подстройка: {adjustment}. Проверьте текущие значения.</p>}
              <label>На телефоне до{sel(s.phoneTo, v => {const next={...s,phoneTo:v};noteAdjustment(next,'phoneTo');setS(next);}, s.to)}</label>
              <span className="note">После выездов — только консультации по телефону. Не нужно — установите время окончания выездов.</span>
            </div>
          </details>
          <div className="card flat">
            <span className="note">Обед или заправка — статус «Перерыв» на «Линии»: 15 минут – 2 часа, потом снова «Свободен» сам.</span>
          </div>
        </>
      )}
      {dirty&&<span className="note">График изменён, но ещё не сохранён. Изменение графика завершит действующее временное исключение для ручного выхода на линию.</span>}
      {s.on&&adjustment&&dirty&&<p className="note">Проверьте перед сохранением: выезды {s.from}–{s.to}, телефон до {s.phoneTo} (МСК).</p>}
      {unconfirmedSave&&!busy&&<p className="note" role="status">Сохранение не подтверждено. Отмена черновика недоступна до подтверждения или повторного открытия распорядка.</p>}
      {dirty&&<button type="button" className="btn ghost" disabled={busy||unconfirmedSave} onClick={cancelDraft}>Отменить изменения</button>}
      <button className="btn" disabled={busy||!dirty||emptyDays} onClick={async () => { if(emptyDays)return;const submitted=copyDraft(s);setUnconfirmedSave(true);if (await run(async()=>{const result=await put<any>('/api/performer/schedule',submitted);const confirmed=result?.schedule;if(!confirmed||confirmed.on!==submitted.on||confirmed.from!==submitted.from||confirmed.to!==submitted.to||confirmed.phoneTo!==submitted.phoneTo||WEEK.some(([day])=>confirmed.days?.[day]!==submitted.days[day]))throw Error('Не удалось подтвердить сохранение распорядка');return true;}, 'Распорядок сохранён')) {setSavedDraft(submitted);setUnconfirmedSave(false);setAdjusted({});await reload();} }}>Сохранить</button>
    </main>
  );
}

function VacationToggle() {
  const { me, reload } = useMe();
  const { busy, run } = useAction();
  const on = !!me?.performer?.extras?.vacation;
  return (
    <button className="opt" aria-pressed={on} disabled={busy} onClick={async () => { if (await run(() => put('/api/performer/extras', { vacation: !on }), on ? 'С возвращением — заявки снова приходят, когда вы на линии' : 'Хорошего отдыха — заявки не приходят')) reload(); }}>
      <b>{on ? '✓ В отпуске' : 'Отпуск / не работаю'}</b><small>{on ? 'Заявки не приходят, даже если вы на линии. Нажмите, чтобы вернуться.' : 'Нажмите — и заявки перестанут приходить, пока не вернётесь'}</small>
    </button>
  );
}

// Налоги ----------------------------------------------------------------------

function TaxInputs({ taxStatus, inn, onChange }: { taxStatus: string; inn: string; onChange: (t: string, i: string) => void }) {
  return (
    <>
      <span className="note">Площадка работает как агент: принимает оплату за вас и перечисляет её. Нужен статус самозанятого или ИП.</span>
      <div className="grid2">
        <button type="button" className="seg" aria-pressed={taxStatus === 'self_employed'} onClick={() => onChange('self_employed', inn)}>Самозанятый</button>
        <button type="button" className="seg" aria-pressed={taxStatus === 'ip'} onClick={() => onChange('ip', inn)}>ИП</button>
      </div>
      <InnInput personal value={inn} placeholder="ИНН, 12 цифр" onChange={v=>onChange(taxStatus,v)} />
    </>
  );
}

export function TaxSection() {
  const { me } = useMe();
  // An account switch must discard the previous user's form draft and API data.
  return <TaxSectionForUser key={me?.id ?? 'signed-out'} />;
}
function TaxSectionForUser() {
  const { me } = useMe();
  const p = me!.performer!;
  const { busy, save } = useSave();
  const [taxStatus, setTax] = useState(p.tax_status ?? '');
  const [inn, setInn] = useState(p.inn ?? '');
  return (
    <main>
      <Back to="work/me" label="Профиль" />
      <h1>Налоговый статус</h1>
      <div className="card">
        <TaxInputs taxStatus={taxStatus} inn={inn} onChange={(t, i) => { setTax(t); setInn(i); }} />
        <span className="note">Новые платные заказы будут доступны после подключения проверенного банковского расчёта. Чеки, НПД и отчёты оформляются по фактически подтверждённым операциям и условиям договора; история прежних расчётов сохраняется.</span>
      </div>
      <button className="btn" disabled={busy || !taxStatus || !validInnLength(inn,true)} onClick={() => save({ taxStatus, inn })}>Сохранить</button>
    </main>
  );
}

// Финансы ---------------------------------------------------------------------

/** Что за операция — простыми словами */
const KIND: Record<string, [string, string]> = {
  earning: ['Начислено за заявку', 'Сумма работы и выезда за вычетом комиссии TrakSOS'],
  payout: ['Проводка выплаты', 'Запись в учёте; не подтверждение поступления на банковский счёт'],
  adjustment: ['Корректировка', 'Начисление или списание администратором — причина в комментарии'],
  refund_charge: ['Удержание за возврат', 'Клиенту вернули деньги по заявке — ваша доля удержана'],
  cash_commission: ['Расчёт по наличной заявке', 'Общая сумма TrakSOS к перечислению после принятой наличной оплаты'],
  cash_commission_paid: ['Расчёт погашен', 'Задолженность по наличной заявке погашена'],
  points: ['Комиссия оплачена баллами', 'Баллы за приглашения погасили часть комиссии — эти деньги ваши'],
};

/** Баллы в финансах: гасить ли ими комиссию и сколько максимум с заявки — решает сам исполнитель */
function PointsPref() {
  const { me, reload } = useMe();
  const { busy, run } = useAction();
  const pts = useLoad(() => get('/api/me/referral'), [], (e) => e.type === 'points' || e.type === 'order');
  const ex = me?.performer?.extras ?? {};
  const on = ex.pointsAuto !== false;
  const [max, setMax] = useState<number | null>(ex.pointsMax ?? null);
  if (pts.error||!pts.data) return <div className="stack"><div className="note" role={pts.error?'alert':'status'}>{pts.error?'Не удалось загрузить баланс баллов.':'Загружаем баланс баллов…'}</div>{pts.error&&<button type="button" className="btn ghost small" onClick={()=>void pts.reload()}>Повторить загрузку баллов</button>}</div>;
  const save = (body: any, ok: string) => run(() => put('/api/performer/extras', body), ok).then((r) => r && reload());
  return (
    <div className="card">
      <div className="between"><b>Баллы за приглашения</b><a href="#/invite" className="pill accent" style={{ textDecoration: 'none' }}>{Math.round(pts.data.balance / 100).toLocaleString('ru-RU')} баллов</a></div>
      <button type="button" className="opt" aria-pressed={on} disabled={busy} onClick={() => save({ pointsAuto: !on }, on ? 'Баллы копятся, комиссию платите деньгами' : 'Комиссия будет гаситься баллами')}>
        <b>{on ? 'Гасить комиссию баллами — включено' : 'Гасить комиссию баллами — выключено'}</b>
        <small>Сами, при подтверждении суммы клиентом: не больше {pts.data.rules.spendCapPct}% комиссии с заявки.</small>
      </button>
      {on && <>
        <Field label="Не больше с одной заявки, баллов" hint="Пусто — сколько можно">
          <RubInput value={max} onChange={setMax} placeholder="сколько можно" />
        </Field>
        {(max ?? null) !== (ex.pointsMax ?? null) && <button className="btn small" disabled={busy} onClick={() => save({ pointsMax: max }, 'Сохранено')}>Сохранить</button>}
      </>}
    </div>
  );
}

export function MoneySection() {
  const { me } = useMe();
  // An account switch must discard the previous user's form draft and API data.
  return <MoneySectionForUser key={me?.id ?? 'signed-out'} />;
}
function MoneySectionForUser() {
  const { me } = useMe();
  const balance = useLoad(() => get('/api/performer/balance'), [], (e) => e.type === 'balance' || e.type === 'order');
  const ledger = useLoad(() => get('/api/performer/ledger'), [], (e) => e.type === 'balance' || e.type === 'order');
  const reloadBalance=balance.reload,reloadLedger=ledger.reload;
  const [reconnecting,setReconnecting]=useState(false);
  useEffect(()=>{
    let generation=0;
    const unsubscribe=onEvent(event=>{
      if(event.type!=='connection_restored'||event.reconnected!==true)return;
      const reading=++generation;
      setReconnecting(true);
      void Promise.all([reloadBalance(),reloadLedger()]).finally(()=>{
        if(reading===generation)setReconnecting(false);
      });
    });
    return ()=>{generation++;unsubscribe();};
  },[reloadBalance,reloadLedger]);
  const [ask, setAsk] = useState<number | null>(null);
  const [questionDraft,setQuestionDraft]=useState('');
  const searchField=useRef<HTMLInputElement>(null);
  const [operationQuery,setOperationQuery]=useState('');
  const returnFocus=useRef<number|null>(null);
  useEffect(()=>{
    if(ask===null&&returnFocus.current!==null){
      (document.getElementById('ledger-question-'+returnFocus.current)??searchField.current)?.focus();returnFocus.current=null;
    }
  },[ask]);
  const entries=Array.isArray(ledger.data)?ledger.data:[];
  const visibleEntries=entries.filter((e:any)=>ledgerOperationMatches(e,operationQuery));
  const currentQuestionMissing=ask!==null&&!ledger.error&&!!ledger.data&&!entries.some((entry:any)=>entry.id===ask);
  const cancelQuestion=()=>{
    if(ask===null || (questionDraft.trim()&&!window.confirm('Отменить вопрос и удалить набранный текст?')))return;
    returnFocus.current=ask;setQuestionDraft('');setAsk(null);
  };
  return (
    <main>
      <Back to="work/me" label="Профиль" />
      <div><h1>Финансы</h1><div className="sub">Каждое движение денег — с причиной и заявкой. Непонятно — задайте вопрос прямо по операции.</div></div>
      {reconnecting&&<p className="note" role="status">Связь восстановлена. Сверяем баланс и операции…</p>}
      {balance.error ? <div className="stack" role="alert"><Loading error={'Не удалось подтвердить актуальный баланс. '+balance.error}/><button type="button" className="btn ghost small" onClick={()=>void balance.reload()}>Повторить загрузку баланса</button></div> : !balance.data ? <Loading /> : (
        <div className="card">
          <div className="sum total"><span>К выплате</span><span>{rub(balance.data.to_pay)}</span></div>
          <div className="sum"><span>Проводки выплат</span><span>{rub(balance.data.paid)}</span></div>
          <span className="note">Сумма проводок не подтверждает поступление денег на банковский счёт.</span>
          {balance.data.cash_debt > 0 && <>
            <div className="sum"><span>Исторические обязательства по прежним заказам</span><span>{rub(balance.data.cash_debt)}</span></div>
            <span className="note">Новые наличные заказы отключены. Этот остаток относится только к ранее оформленным обязательствам. Финансовые данные клиента здесь не раскрываются.</span>
          </>}
          {balance.data.paused && <span className="err">Долг больше {rub(balance.data.cashDebtLimit)} — новые заявки на паузе до оплаты.</span>}
          <span className="note">TrakSOS работает как агент: отчёт агента и акт — раз в месяц.</span>
          <span className="note">{FEE_PURPOSE}</span>
          <a className="note" href="#/invite">Баллы за приглашения — правила и остаток →</a>
        </div>
      )}
      {(me?.roles.includes('master') || me?.roles.includes('tow')) && <PerformerPeriodFinance />}
      <PointsPref />
      <span className="label">Операции</span>
      {(entries.length>0||operationQuery!==''||ask!==null)&&<label className="stack"><span>Поиск в загруженных операциях</span><input className="field" ref={searchField} disabled={ask!==null} value={operationQuery} onChange={event=>setOperationQuery(event.target.value)} placeholder="Номер операции, заявки или дата"/></label>}
      {currentQuestionMissing&&<div className="card stack"><p role="status">Операции больше нет в подтверждённом списке. Черновик сохранён, но отправить вопрос без операции нельзя.</p>
        {questionDraft&&<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{questionDraft}</p>}
        <button type="button" className="btn ghost small" onClick={cancelQuestion}>Отменить вопрос</button>
      </div>}
      {ledger.error ? <div className="stack" role="alert"><Loading error={'Не удалось подтвердить список операций. '+ledger.error}/><button type="button" className="btn ghost small" onClick={()=>void ledger.reload()}>Повторить загрузку операций</button></div> : !ledger.data ? <Loading /> : !ledger.data.length ? <div className="empty">Операций пока нет — появятся после первой заявки</div> : (
        <div className="stack">
          <span className="note">Загружено {entries.length} из не более 300 последних операций. Поиск только в этом списке; более ранние операции могут отсутствовать.</span>
          <span className="note" role="status">Найдено: {visibleEntries.length}</span>
          {ask!==null&&<span className="note">Чтобы открыть вопрос по другой операции, сначала завершите или отмените текущий вопрос.</span>}
          {visibleEntries.map((e: any) => {
            const [title, hint] = KIND[e.kind] ?? ['Прочая операция', ''];
            return (
              <div key={e.id} className="card" style={{ gap: 6 }}>
                <div className="between">
                  <b>{title}</b>
                  <b style={{ color: e.amount >= 0 ? 'var(--good-fg)' : 'var(--fg)' }}>{e.amount >= 0 ? '+' : '−'}{rub(Math.abs(e.amount))}</b>
                </div>
                <span className="note">
                  {fmtTime(e.created_at)} · операция №{e.id}
                  {e.order_number ? <> · <a href={`#/order/${e.order_id}`}>заявка №{e.order_number}{e.service ? ` · ${SERVICES[e.service]?.name ?? ''}` : ''}</a></> : null}
                </span>
                <span className="note" style={{ color: 'var(--fg-2)' }}>{e.note || hint}</span>
                {e.kind==='payout'&&e.note&&<span className="note">{hint}</span>}
                {e.ticket_id ? <a className="btn ghost small" href={`#/support/${e.ticket_id}`}>Ваш вопрос по операции →</a>
                  : ask === e.id ? <AskAbout entryId={e.id} text={questionDraft} setText={setQuestionDraft} onDone={(id) => go(`support/${id}`)} onCancel={cancelQuestion} />
                  : <button id={'ledger-question-'+e.id} className="btn ghost small" disabled={ask!==null} onClick={() => setAsk(e.id)}>Вопрос по операции</button>}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}

function AskAbout({ entryId, text, setText, onDone, onCancel }: { entryId: number; text:string; setText:(value:string)=>void; onDone: (ticketId: string) => void; onCancel: () => void }) {
  const { busy, run } = useAction();
  const field=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{field.current?.focus();},[entryId]);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <label className="stack"><span>Вопрос по операции №{entryId}</span><textarea ref={field} disabled={busy} className="field" placeholder="Что непонятно: за что списали, почему такая сумма…" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="grid2">
        <button className="btn small" disabled={busy || text.trim().length < 3} onClick={async () => {
          const r = await run(() => post('/api/support', { topic: 'Вопрос по операции', text, ledgerEntryId: entryId }), 'Вопрос отправлен — поддержка видит эту операцию');
          if (r) onDone(r.id);
        }}>Отправить</button>
        <button className="btn ghost small" disabled={busy} onClick={onCancel}>Отмена</button>
      </div>
    </div>
  );
}

// Фильтр заявок ---------------------------------------------------------------
const towKeys=['kmRate','prepMinutes','weekendPct','nightPct','holidayPct','waitRate','takes','towType','maxMass','prepAck'] as const;
const towSnapshot=(p:any):Record<string,unknown>=>Object.fromEntries(towKeys.map(k=>[k,k==='kmRate'?p?.km_rate??null:k==='prepMinutes'?p?.prep_minutes??0:p?.extras?.[k]??null]));
const towEqual=(k:string,a:unknown,b:unknown)=>JSON.stringify(a??(k==='takes'?[]:k==='prepAck'?false:null))===JSON.stringify(b??(k==='takes'?[]:k==='prepAck'?false:null));
type RequestFilterForm={specialties:string[];brands:Record<string,string>;tier:'eco'|'comfort'|'pro';callOutPrice:number|null;hourPrice:number|null;kmRate:number|null;prepMinutes:number;acceptsGroup:boolean};
let towDraftCache:{scope:string;form:RequestFilterForm;extras:any;baseline:Record<string,unknown>;uncertain:boolean}|null=null;

export function FilterSection() {
  const { me } = useMe();
  // An account switch must discard the previous user's form draft and API data.
  const scope=(me?.id??'signed-out')+':'+getSessionEpoch();
  return <FilterSectionForUser key={scope} scope={scope}/>;
}
function FilterSectionForUser({scope}:{scope:string}) {
  const { me, reload } = useMe();
  const p = me?.performer;
  const pricing = useLoad(() => get('/api/pricing'), []);
  const { busy, run } = useAction();
  const restored=p?.kind==='tow'&&towDraftCache?.scope===scope?towDraftCache:null;
  const [f, setF] = useState<RequestFilterForm>(() => (restored?.form??{
    specialties: (p?.specialties ?? ['electric']) as string[],
    brands: (p?.brands ?? {}) as Record<string, string>,
    tier: p?.tier ?? 'eco',
    callOutPrice: (p?.call_out_price ?? null) as number | null,
    hourPrice: (p?.hour_price ?? null) as number | null,
    kmRate: (p?.km_rate ?? null) as number | null,
    prepMinutes: p?.prep_minutes ?? 0,
    acceptsGroup: p?.accepts_group ?? true,
  }));
  const [x, setX] = useState<any>(() => (restored?.extras??{ prepay: 'low', stock: [], takes: [], ...(p?.extras ?? {}) }));
  const [towBase,setTowBase]=useState<Record<string,unknown>>(()=>restored?.baseline??towSnapshot(p));
  const [towUncertain,setTowUncertain]=useState(()=>restored?.uncertain??false);
  const [towChecking,setTowChecking]=useState(false),[towNotice,setTowNotice]=useState('');
  const towLock=useRef(false);
  const [tab, setTab] = useState<string>(p?.kind === 'tow' ? 'take' : 'services');
  const [brandPickerOpen,setBrandPickerOpen] = useState(false);
  const [brandQuery,setBrandQuery]=useState('');
  const [brandNotice,setBrandNotice]=useState('');
  const brandPickerSummary=useRef<HTMLElement|null>(null);
  const brandSearch=useRef<HTMLInputElement|null>(null);
  const brandRows=useRef(new Map<string,HTMLElement>());
  const brandFocus=useRef<{preferred?:string;trigger:HTMLButtonElement}|null>(null);
  const rememberedLevels=useRef(new Map<string,string>());
  const [savedSettings,setSavedSettings]=useState(()=>({form:f,extras:x}));
  useEffect(()=>{
    if(p?.kind!=='tow'){if(towDraftCache?.scope!==scope)towDraftCache=null;return;}
    const raw:Record<string,unknown>={...x,kmRate:f.kmRate,prepMinutes:f.prepMinutes};
    const dirty=towKeys.some(k=>!towEqual(k,(k==='waitRate'||k==='maxMass')&&raw[k]===''?null:k==='maxMass'&&typeof raw[k]==='string'&&raw[k]!==''&&Number.isFinite(Number((raw[k] as string).replace(',','.')))?Number((raw[k] as string).replace(',','.')):raw[k],towBase[k]));
    towDraftCache=dirty||towUncertain?{scope,form:f,extras:x,baseline:towBase,uncertain:towUncertain}:null;
  },[p?.kind,scope,f,x,towBase,towUncertain]);
  useLayoutEffect(()=>{
    const request=brandFocus.current;
    if(!request)return;
    brandFocus.current=null;
    const active=document.activeElement;
    if(active&&active!==document.body&&active!==request.trigger)return;
    const target=(request.preferred?brandRows.current.get(request.preferred):undefined)
      ??(brandPickerOpen?brandSearch.current:null)??brandPickerSummary.current;
    if(!target?.isConnected)return;
    target.focus({preventScroll:true});
    const box=target.getBoundingClientRect();
    const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
    if(!hit||!target.contains(hit))target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  },[f.brands,brandPickerOpen]);
  if (!p) return <PerformerOnboarding />;
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const isTow = p.kind === 'tow';
  const corridor = tariffHint(pricing.data,f.tier);
  const extraNumbers: [string, number, number, string][] = [
    ['weekendPct', 0, 100, 'Выходные'],
    ['nightPct', 0, 100, 'Ночь'],
    ['holidayPct', 0, 100, 'Праздники'],
    ['waitRate', 0, 1_000_000, 'Ожидание'],
    ['maxMass', 1, 100, 'Максимальная масса'],
  ];
  const massValue=typeof x.maxMass==='string'&&/^\d+(?:[.,]\d+)?$/.test(x.maxMass.trim())?Number(x.maxMass.trim().replace(',','.')):typeof x.maxMass==='number'?x.maxMass:NaN;
  const invalidExtra = extraNumbers.find(([key, min, max]) => {
    if(x[key]==null||x[key]==='')return false;
    if(key!=='maxMass')return !validWholeExtra(x[key],min,max);
    return !Number.isFinite(massValue)||massValue<min||massValue>max;
  });
  const invalidTab=invalidExtra?extraErrorTab(invalidExtra[0]):null;
  const availableBrands=BRANDS.filter(b=>b!=='Прочие');
  const {selected:selectedBrands,legacy:legacyBrands}=partitionBrands(availableBrands,f.brands);
  const filteredBrands=filterBrandNames(availableBrands,brandQuery);
  const tuned=selectedBrands.length+legacyBrands.length;
  const toggleBrand=(brand:string,selected:boolean)=>{
    if(brandNotice)setBrandNotice('');
    set({brands:changeBrandSelection(f.brands,rememberedLevels.current,brand,selected)});
  };
  const removeBrand=(brand:string,trigger:HTMLButtonElement)=>{
    const rows=[...legacyBrands,...selectedBrands];
    const index=rows.indexOf(brand);
    if(index<0)return;
    brandFocus.current={preferred:rows[index+1]??rows[index-1],trigger};
    setBrandNotice(`Марка «${brand}» убрана из черновика.`);
    set({brands:changeBrandSelection(f.brands,rememberedLevels.current,brand,false)});
  };
  const brandRowRef=(brand:string,node:HTMLElement|null)=>{
    if(node)brandRows.current.set(brand,node);
    else brandRows.current.delete(brand);
  };
  const body = () => isTow
    ? { kmRate: f.kmRate, prepMinutes: f.prepMinutes }
    : { specialties: f.specialties, brands: f.brands, tier: f.tier, callOutPrice: f.callOutPrice, hourPrice: f.hourPrice, kmRate: f.kmRate, acceptsGroup: f.acceptsGroup };
  const extrasBody = () => {
    const pick = (k: string) => (x[k] === '' || x[k] == null ? undefined : x[k]);
    const b: any = { weekendPct: pick('weekendPct'), nightPct: pick('nightPct'), holidayPct: pick('holidayPct'), waitRate: optionalNumericReset(x.waitRate) };
    if (isTow) Object.assign(b, { takes: x.takes, towType: pick('towType'), maxMass: x.maxMass===''?null:pick('maxMass')===undefined?undefined:massValue, prepAck: !!x.prepAck });
    else Object.assign(b, { stock: x.stock, prepay: x.prepay });
    return b;
  };
  function towChanges(){
    const profile:Record<string,unknown>={},extras:Record<string,unknown>={},expected:Record<string,unknown>={};
    const desired:Record<string,unknown>={...body(),...extrasBody()};
    for(const k of towKeys){
      if(desired[k]===undefined||towEqual(k,desired[k],towBase[k]))continue;
      (k==='kmRate'||k==='prepMinutes'?profile:extras)[k]=desired[k];expected[k]=towBase[k]??null;
    }
    return {profile,extras,expected,desired};
  }
  function applyTowRead(current:any,retainDraft:boolean){
    if(!current||current.kind!=='tow'||typeof current.prep_minutes!=='number'||typeof current.extras!=='object')throw Error('Не удалось проверить настройки эвакуатора');
    const fresh=towSnapshot(current),{expected,desired}=towChanges();
    if(retainDraft){
      const conflicts=Object.keys(expected).filter(k=>!towEqual(k,towBase[k],fresh[k])&&!towEqual(k,desired[k],fresh[k]));
      if(conflicts.length&&!window.confirm('Серверные настройки изменились: '+conflicts.map(k=>({kmRate:'цена за км',prepMinutes:'сборы',weekendPct:'выходные',nightPct:'ночь',holidayPct:'праздники',waitRate:'ожидание',takes:'виды груза',towType:'тип эвакуатора',maxMass:'масса',prepAck:'подтверждение сборов'} as Record<string,string>)[k]??k).join(', ')+'. Оставить ваш черновик этих полей для ручной проверки?')){setTowNotice('Сохранение заблокировано до сверки.');return false;}
    }
    const keep=(k:string)=>retainDraft&&Object.prototype.hasOwnProperty.call(expected,k);
    setF((old:typeof f)=>({...old,kmRate:keep('kmRate')?old.kmRate:current.km_rate??null,prepMinutes:keep('prepMinutes')?old.prepMinutes:current.prep_minutes}));
    setX((old:any)=>{const next={...old};for(const k of towKeys.filter(k=>k!=='kmRate'&&k!=='prepMinutes'))if(!keep(k))next[k]=fresh[k]??(k==='takes'?[]:k==='prepAck'?false:undefined);return next;});
    setTowBase(fresh);setTowUncertain(false);return true;
  }
  async function checkTow(){
    if(towLock.current)return;towLock.current=true;setTowChecking(true);
    try{if(applyTowRead(await get('/api/performer/profile'),true))setTowNotice('Настройки сверены. Неизменённые поля обновлены; проверьте оставшийся черновик.');}
    catch{setTowNotice('Не удалось проверить настройки. Повторите только чтение.');}
    finally{towLock.current=false;setTowChecking(false);}
  }
  async function saveTow(){
    if(towLock.current||towUncertain)return;
    const {profile,extras,expected,desired}=towChanges();
    if(!Object.keys(expected).length){setTowNotice('Нет изменённых настроек.');return;}
    towLock.current=true;setTowChecking(true);setTowNotice('');
    // Persist the uncertainty before issuing the request so navigation cannot
    // cause a blind replay on returning to this same session.
    towDraftCache={scope,form:f,extras:x,baseline:towBase,uncertain:true};
    setTowUncertain(true);
    try{
      const result=await put('/api/performer/request-settings',{profile:{kind:'tow',...profile},extras,expectedTow:expected});
      if(!result||Object.keys(expected).some(k=>!towEqual(k,towSnapshot(result)[k],desired[k]))||!applyTowRead(result,false))throw Error('Invalid settings response');
      setTowNotice('Сохранение настроек подтверждено сервером.');await reload();
    }catch{setTowNotice('Результат сохранения не подтверждён или настройки изменились. Сначала проверьте сервер, не повторяйте запись.');}
    finally{towLock.current=false;setTowChecking(false);}
  }
  const hasChanges=isTow?Object.keys(towChanges().expected).length>0:!sameSettingsDraft(savedSettings,{form:f,extras:x});
  const tabs: [string, string][] = isTow ? [['take', 'Что везу'], ['prices', 'Цены'], ['prep', 'Сборы']]
    : [['services', 'Услуги'], ['brands', `Марки${tuned ? ` · ${tuned}` : ''}`], ['stock', 'С собой'], ['prices', 'Цены']];
  const cur = tab;
  const num = (k: string, ph: string, label: string) => (
    <Field label={label}><input className="field" inputMode="numeric" placeholder={ph} value={x[k] ?? ''} aria-invalid={x[k]!=null&&x[k]!==''&&!validWholeExtra(x[k],0,k==='waitRate'?1_000_000:100)} onChange={(e) => setX({ ...x, [k]: wholeExtraDraft(e.target.value) })} /></Field>
  );
  const STOCK_GROUPS = [
    { title: 'Электрика и диагностика', items: ['Предохранители', 'Лампы 24V', 'Клеммы АКБ', 'Пусковое устройство', 'Сканер под марку'] },
    { title: 'Прицеп и соединения', items: ['Розетка прицепа 15-конт.', 'Перекидка', 'Адаптер 15/7'] },
  ];
  const stockGroups = f.specialties.some(v => ['electric', 'diag'].includes(v))
    ? STOCK_GROUPS : [...STOCK_GROUPS].reverse();
  const TAKES: [string, string][] = [['tractor', 'Тягач'], ['semitrailer', 'Полуприцеп'], ['coupling', 'Сцепка целиком'], ['truck12', 'Грузовик до 12 т'], ['bus', 'Автобус'], ['special', 'Спецтехника']];
  return (
    <main>
      <Back to="work" label="Линия" />
      <div><h1>Настройки заявок</h1><div className="sub">Выберите, какие заявки получать. Специализации, марки и тип груза влияют на подбор; оснащение, отдельные условия и цены сохраняются в профиле, но сами по себе не повышают очередь.</div></div>
      {isTow&&towNotice&&<p role="status">{towNotice}</p>}
      {isTow&&<button type="button" className="btn ghost small" disabled={towChecking||busy} onClick={()=>void checkTow()}>Проверить настройки на сервере</button>}
      <fieldset disabled={busy||(isTow&&(towChecking||towUncertain))} style={{display:'contents'}}>
      <div className="scroll-x">{tabs.map(([id, n]) => <button key={id} className="chip" aria-pressed={cur === id} onClick={() => setTab(id)}>{n}{id===invalidTab?' · исправить':''}</button>)}</div>

      {cur === 'stock' && (
        <div className="card">
          <b>Что всегда есть в машине</b>
          {stockGroups.map(group => <div className="stack" key={group.title} role="group" aria-label={group.title}>
            <b>{group.title}</b>
            <div className="row">{group.items.map((t) => (
              <button key={t} type="button" className="chip" aria-pressed={x.stock.includes(t)} onClick={() => setX({ ...x, stock: x.stock.includes(t) ? x.stock.filter((y: string) => y !== t) : [...x.stock, t] })}>{x.stock.includes(t) ? '✓ ' : ''}{t}</button>
            ))}</div>
          </div>)}
          <span className="note">Это справка об оснащении для клиента. Сейчас наличие инструмента не меняет очередь автоматического подбора.</span>
        </div>
      )}

      {cur === 'take' && (
        <div className="card">
          <b>Что берёте</b>
          <div className="row">{TAKES.map(([k, n]) => (
            <button key={k} type="button" className="chip" aria-pressed={x.takes.includes(k)} onClick={() => setX({ ...x, takes: x.takes.includes(k) ? x.takes.filter((y: string) => y !== k) : [...x.takes, k] })}>{x.takes.includes(k) ? '✓ ' : ''}{n}</button>
          ))}</div>
          <span className="note">Ничего не отмечено — приходят все заказы. Отмечено — только с таким грузом.</span>
          <b>Тип эвакуатора</b>
          <div className="stack" style={{ gap: 6 }}>{([['partial', 'Частичная погрузка'], ['break', 'Ломаная платформа'], ['crane', 'С манипулятором']] as const).map(([k, n]) => (
            <button key={k} type="button" className="seg" aria-pressed={x.towType === k} onClick={() => setX({ ...x, towType: k })}>{n}</button>
          ))}</div>
          <Field label="Максимальная масса, т"><input className="field" inputMode="decimal" placeholder="Например, 7,5"
            value={x.maxMass??''} onChange={e=>setX({...x,maxMass:e.target.value})}/></Field>
          <span className="note">Чтобы удалить ранее указанную максимальную массу, очистите поле и сохраните настройки.</span>
          <span className="note">Тип эвакуатора и ограничение массы пока служат описанием возможностей; автоматический отбор использует отмеченные виды груза, но не проверяет массу.</span>
        </div>
      )}

      {cur === 'prep' && (
        <div className="card">
          <b>Время на сборы</b>
          <div className="grid4" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>{[...new Set([0,15,30,45,60,f.prepMinutes as number])].sort((a,b)=>a-b).map((m) => (
            <button key={m} type="button" className="seg" style={{ fontSize: 13, padding: 0 }} aria-pressed={f.prepMinutes === m} onClick={() => set({ prepMinutes: m })}>{m} мин</button>
          ))}</div>
          <div className="banner warn"><span><b>Клиент увидит: подача = {f.prepMinutes} мин на сборы + дорога.</b> Опоздание больше 40 минут от этого времени снижает рейтинг. Ставьте честно.</span></div>
          <label className="agree"><input type="checkbox" checked={!!x.prepAck} onChange={(e) => setX({ ...x, prepAck: e.target.checked })} /><span>Понимаю: время на сборы ставлю сам и отвечаю за него</span></label>
          <div className="rows">{[['Вовремя или до 40 мин', 'Норма для грузовых, на рейтинг не влияет', 'good'], ['40–90 мин', 'Небольшой минус, если не предупредили', 'warn'], ['Больше 90 мин', 'Заметный минус к рейтингу', 'warn'], ['Не приехал', 'Возврат клиенту, серьёзный минус', 'bad']].map(([a, b, t]) => (
            <div key={a} className="list-item"><span className="stack" style={{ gap: 2 }}><b>{a}</b><span className="note">{b}</span></span><span className={`pill ${t}`}>{t === 'good' ? 'ок' : t === 'bad' ? '−−' : '−'}</span></div>
          ))}</div>
          <span className="note">Опоздание считается по GPS от обещанного времени. Сдвинули время в заказе кнопкой «Опаздываю» — отсчёт идёт от нового.</span>
        </div>
      )}

      {cur === 'services' && (
        <div className="card">
          <details className="profile-accordion">
            <summary>Специализации · выбрано: {f.specialties.length} <span aria-hidden="true">⌄</span></summary>
            <div className="profile-accordion-options">
              {SPECIALTIES.map(item=><label key={item.id} className="profile-brand-check">
                <input type="checkbox" checked={f.specialties.includes(item.id)}
                  onChange={()=>set({specialties:f.specialties.includes(item.id)
                    ? f.specialties.filter(x=>x!==item.id) : [...f.specialties,item.id]})}/>
                <span>{item.name}</span>
              </label>)}
            </div>
          </details>
          <div className="profile-selected-tags">
            {SPECIALTIES.filter(item=>f.specialties.includes(item.id)).map(item=>
              <span className="profile-selected-tag" key={item.id}>{item.name}</span>)}
          </div>
          <b>Уровень</b>
          <div className="grid3">
            {(['eco', 'comfort', 'pro'] as const).map((t) => (
              <button key={t} type="button" className="seg" style={{ fontSize: 13 }} aria-pressed={f.tier === t} onClick={() => set({ tier: t })}>{t === 'eco' ? 'Стандарт' : t === 'comfort' ? 'Комфорт' : 'Диагност'}</button>
            ))}
          </div>
          <button type="button" className="opt" aria-pressed={f.acceptsGroup} onClick={() => set({ acceptsGroup: !f.acceptsGroup })}>
            <b>{f.acceptsGroup ? '✓ ' : ''}Беру совместные выезды</b><small>Клиенты платят по 70%, вы получаете больше с одной поездки.</small>
          </button>
        </div>
      )}

      {cur === 'brands' && (
        <div className="card">
          <b>Знакомые марки грузовиков</b>
          <span className="note">Отметьте марки галочками. Потом раскройте выбранную марку, чтобы указать свой уровень знаний. Сохраняется в существующем профиле исполнителя.</span>
          <details className="profile-accordion" open={brandPickerOpen}>
            <summary ref={brandPickerSummary} onClick={event=>{event.preventDefault();setBrandPickerOpen(v=>!v);}}>
              Выбрать марки · отмечено: {selectedBrands.length} <span aria-hidden="true">⌄</span>
            </summary>
            <div className="profile-accordion-options">
              <Field label="Поиск марки"><input ref={brandSearch} className="field" type="search" value={brandQuery} onChange={e=>setBrandQuery(e.target.value)} placeholder="Название марки"/></Field>
              {!filteredBrands.length&&<p className="note" role="status">Марки не найдены. Выбранные ранее сохранены.</p>}
              {filteredBrands.map(b=><label key={b} className="profile-brand-check">
                <input type="checkbox" checked={selectedBrands.includes(b)}
                  onChange={e=>toggleBrand(b,e.target.checked)}/>
                <span>{b}</span>
              </label>)}
            </div>
          </details>
          <div role="status" aria-atomic="true" className="note" style={brandNotice?undefined:{position:'absolute'}}>{brandNotice}</div>
          <div className="profile-brand-selected">
            {!tuned && <span className="note">Марки пока не выбраны — раскройте список сверху.</span>}
            {legacyBrands.length>0&&<div className="stack">
              <b>Ранее сохранённые марки · {legacyBrands.length}</b>
              <span className="note">Эти названия отсутствуют в текущем списке. Они не удаляются автоматически. Уберите запись явно, если она больше не нужна.</span>
              {legacyBrands.map(b=><div className="stack" key={b}>
                <span style={{overflowWrap:'anywhere'}}>{b} · {BRAND_LEVELS.find(level=>level.id===f.brands[b])?.name??'Уровень не распознан'}</span>
                <button type="button" className="btn ghost small" ref={node=>brandRowRef(b,node)} onClick={e=>removeBrand(b,e.currentTarget)}>Убрать: {b}</button>
              </div>)}
            </div>}
            {selectedBrands.map(b=><details key={b} className="profile-brand-entry">
              <summary ref={node=>brandRowRef(b,node)}><b>{b}</b>
                <span>{BRAND_LEVELS.find(x=>x.id===f.brands[b])?.name ?? 'Хорошо'}</span><span aria-hidden="true">⌄</span>
              </summary>
              <label className="profile-brand-level">Уровень знаний
                <select className="field" aria-label={'Уровень знаний '+b}
                  value={f.brands[b]??'good'} onChange={e=>set({brands:{...f.brands,[b]:e.target.value}})}>
                  {BRAND_LEVELS.map(level=><option key={level.id} value={level.id}>{level.name}</option>)}
                </select>
              </label>
              <button type="button" className="btn ghost small"
                onClick={e=>removeBrand(b,e.currentTarget)}>Убрать марку</button>
            </details>)}
          </div>
          <span className="note">Марки без индивидуальной оценки сохраняют прежние правила подбора. Оценка «Не берусь» исключает такие заявки; «Отлично» повышает приоритет.</span>
        </div>
      )}

      {cur === 'prices' && (
        <div className="card">
          {!isTow && (
            <div className="grid2">
              <Field label="Выезд по городу"><RubInput value={f.callOutPrice} onChange={(v) => set({ callOutPrice: v })} placeholder={corridor ? rub(corridor.callOut) : ''} /></Field>
              <Field label="Час работы"><RubInput value={f.hourPrice} onChange={(v) => set({ hourPrice: v })} placeholder={corridor ? rub(corridor.hour) : ''} /></Field>
            </div>
          )}
          {!isTow && <span className="note">Пусто — тариф выбранного уровня по умолчанию. Актуальные суммы загружаются из настроек площадки.</span>}
          {(pricing.error||(!isTow&&pricing.data!=null&&!corridor)) && <div className="stack"><span className="note" role="status">Тарифные подсказки временно недоступны. Введённые вами суммы можно сохранить после проверки ограничений на сервере.</span>
            <button type="button" className="btn ghost small" onClick={()=>void pricing.reload()}>Повторить загрузку цен</button></div>}
          <Field label="За КАД, ₽ за км" hint="Считается расстояние × 1,5 — дорога туда и половина обратно.">
            <RubInput value={f.kmRate} onChange={(v) => set({ kmRate: v })} placeholder={isTow ? '110 ₽' : '50 ₽'} />
          </Field>
          <b>Дополнительные условия</b>
          <span className="note">Наценки и условия сохраняются в профиле. Они не прибавляются автоматически к цене заявки и не влияют на очередность выбора. Стоимость дополнительных работ согласовывается отдельно.</span>
          <div className="grid2">
            {num('weekendPct', '0', 'Выходные, %')}
            {num('nightPct', '0', 'Ночь 22–7, %')}
            {num('holidayPct', '0', 'Праздники, %')}
            {num('waitRate', 'например 900', 'Ожидание, ₽/ч')}
          </div>
          <span className="note">Время ожидания и возможные надбавки — ориентиры для последующего согласования. Система не списывает их автоматически. Чтобы убрать ранее установленную процентную надбавку, укажите 0. Чтобы удалить стоимость ожидания, очистите поле «Ожидание» и сохраните настройки.</span>
          {!isTow && (
            <>
              <b>Предоплата за работу</b>
              <div className="grid3">{([['never', 'Не беру'], ['low', 'Только ненадёжные'], ['always', 'Всегда']] as const).map(([k, n]) => (
                <button key={k} type="button" className="seg" style={{ fontSize: 12.5 }} aria-pressed={x.prepay === k} onClick={() => setX({ ...x, prepay: k })}>{n}</button>
              ))}</div>
              <span className="note">Пожелание по предоплате сохраняется в профиле. Автоматическое удержание по этому переключателю не выполняется; условия согласовываются в заявке.</span>
            </>
          )}
        </div>
      )}

      {invalidExtra && <div className="stack"><p className="err" role="alert">{invalidExtra[3]}: {invalidExtra[0]==='maxMass'?'число':'целое число без знака и разделителя'} от {invalidExtra[1]} до {invalidExtra[2]}. Исправьте значение перед сохранением.</p>{invalidTab&&cur!==invalidTab&&<button type="button" className="btn ghost small" onClick={()=>setTab(invalidTab)}>{invalidTab==='prices'?'Исправить в ценах':'Исправить массу'}</button>}</div>}
      {isTow&&!x.prepAck&&<div className="card stack"><span className="note">Для сохранения подтвердите время на сборы.</span><button type="button" className="btn ghost small" onClick={()=>setTab('prep')}>Перейти к сборам</button></div>}
      {!isTow&&!f.specialties.length&&<div className="card stack"><span className="note">Выберите хотя бы одну специализацию.</span><button type="button" className="btn ghost small" onClick={()=>setTab('services')}>Перейти к услугам</button></div>}
      {!hasChanges&&<span className="note" role="status">Нет изменённых настроек для сохранения.</span>}
      <button className="btn" disabled={busy || !hasChanges || !!invalidExtra || (!isTow && !f.specialties.length) || (isTow && !x.prepAck)} onClick={async () => {
        if(!hasChanges||invalidExtra)return;
        if(isTow){await saveTow();return;}
        const extras = extrasBody();
        Object.keys(extras).forEach((k) => extras[k] === undefined && delete extras[k]);
        const result = await run(
          () => put('/api/performer/request-settings', { profile: { kind: p.kind, ...body() }, extras }),
          'Настройки заявок сохранены',
        );
        if (result) {setSavedSettings({form:f,extras:x});rememberedLevels.current.clear();await reload();}
      }}>Сохранить всё</button>
      </fieldset>
    </main>
  );
}

const LEVELS: [string, string, string][] = [['newbie', 'Новичок', 'первые заказы'], ['verified', 'Проверенный', 'обычная работа'], ['best', 'Лучший', 'рейтинг выше нормы, без неприездов и проигранных споров']];

type PerformerStandingRead={
  level:'newbie'|'verified'|'best';jobs:number;rating:number|null;drops:number;lostDisputes:number;
  thresholds:{newbieJobs:number;minHintCases:number};
  toBest:null|{jobs:number;rating:number;ratingOk:boolean;clean:boolean};
  accuracy:{counted:boolean;cases:number;value:number|null;norm:number|null;strongIn:string[]};
};
const standingRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const standingCount=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const standingNumber=(value:unknown,max:number)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max;
function readPerformerStanding(value:unknown):PerformerStandingRead{
  if(!standingRecord(value)||typeof value.level!=='string'||!['newbie','verified','best'].includes(value.level)||
    !standingCount(value.jobs)||!standingCount(value.drops)||!standingCount(value.lostDisputes)||
    (value.rating!==null&&!standingNumber(value.rating,5))||
    !standingRecord(value.thresholds)||!standingCount(value.thresholds.newbieJobs)||!standingCount(value.thresholds.minHintCases)||
    !standingRecord(value.accuracy)||typeof value.accuracy.counted!=='boolean'||!standingCount(value.accuracy.cases)||
    ((value.accuracy.counted||value.accuracy.value!==null)&&!standingNumber(value.accuracy.value,1))||
    (value.accuracy.norm!==null&&!standingNumber(value.accuracy.norm,1))||
    !Array.isArray(value.accuracy.strongIn)||!value.accuracy.strongIn.every(x=>typeof x==='string')||
    (value.toBest!==null&&(!standingRecord(value.toBest)||!standingCount(value.toBest.jobs)||
      !standingNumber(value.toBest.rating,5)||typeof value.toBest.ratingOk!=='boolean'||typeof value.toBest.clean!=='boolean')))
    throw new Error('Получена неполная сводка уровня');
  return value as unknown as PerformerStandingRead;
}

/** Мой уровень и точность подсказок — видно только вам */
export function LevelSection() {
  const {me}=useMe();
  const scope=JSON.stringify(['standing',me?.id??'signed-out',getSessionEpoch()]);
  return <LevelSectionForUser key={scope} scope={scope}/>;
}
function LevelSectionForUser({scope}:{scope:string}) {
  const pending=useRef(false);
  const [manual,setManual]=useState<'retry'|'refresh'|null>(null);
  const s=usePrivateRead(
    async()=>readPerformerStanding(await get<unknown>('/api/performer/standing')),scope,
    e=>e.type==='connection_restored'&&e.reconnected===true&&!pending.current,true);
  const d=s.data;
  const busy=s.loading||manual!==null;
  const retry=!!s.error||manual==='retry';
  const refresh=()=>{
    if(s.loading||pending.current)return;
    pending.current=true;
    setManual(s.error?'retry':'refresh');
    void s.reload().finally(()=>{pending.current=false;setManual(null);});
  };
  return (
    <main>
      <Back to="work/me" label="Профиль" />
      <div><h1>Мой уровень</h1><div className="sub">Считается по выполненным заказам за всю историю, текущему рейтингу, неприездам и проигранным спорам за 90 дней. Видно только вам.</div></div>
      <div className="row">
        <button type="button" className="btn ghost small" aria-disabled={busy} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={refresh}>
          {retry?'Повторить загрузку уровня':'Обновить уровень'}
        </button>
      </div>
      {s.error&&<p role="alert" className="note">Не удалось загрузить уровень. Повторите чтение.</p>}
      {busy&&<p role="status" className="note">{d?'Сверяем уровень. Показаны последние полученные данные.':'Загружаем уровень…'}</p>}
      {d&&!busy&&<p className="note" role="status">Уровень обновлён.</p>}
      {d&&<>
        <div className="card">
          {LEVELS.map(([k, n, h]) => (
            <div key={k} className="between">
              <span><b style={{ color: d.level === k ? 'var(--accent)' : undefined }}>{n}</b> <small className="note">{k === 'newbie' ? `первые ${d.thresholds.newbieJobs} заказов` : h}</small></span>
              {d.level === k && <span className="pill accent">вы здесь</span>}
            </div>
          ))}
          <dl className="kv">
            <dt>Выполнено заказов за всю историю</dt><dd>{d.jobs}</dd>
            <dt>Текущий рейтинг</dt><dd>{d.rating ? `★ ${d.rating.toFixed(2)}` : 'пока нет'}</dd>
            <dt>Неприезды за 90 дней</dt><dd>{d.drops}</dd>
            <dt>Проигранные споры за 90 дней</dt><dd>{d.lostDisputes}</dd>
          </dl>
          {d.toBest && <span className="note">До «Лучшего»: {d.toBest.jobs ? `ещё ${d.toBest.jobs} заказов` : 'по заказам — уже'}{!d.toBest.ratingOk ? `, рейтинг от ${d.toBest.rating}` : ''}{!d.toBest.clean ? ', 90 дней без неприездов и проигранных споров' : ''}.</span>}
          <span className="note">Что даёт уровень — заявки раньше, комиссия ниже, выплаты быстрее — включим, когда наберётся статистика; сейчас уровень виден только вам.</span>
        </div>
        <div className="card">
          <b>Точность подсказок по телефону · видна только вам</b>
          {d.accuracy.counted ? (
            <dl className="kv">
              <dt>Ваша точность</dt><dd>{Math.round((d.accuracy.value ?? 0) * 100)}%</dd>
              <dt>Норма по платформе</dt><dd>{d.accuracy.norm != null ? `${Math.round(d.accuracy.norm * 100)}%` : '—'}</dd>
              {d.accuracy.strongIn.length > 0 && <><dt>Значок для клиентов</dt><dd>Сильный в {d.accuracy.strongIn.join(', ')}</dd></>}
            </dl>
          ) : <span className="note">Проверено подсказок: {d.accuracy.cases} из {d.thresholds.minHintCases}. Пока меньше {d.thresholds.minHintCases} случаев, точность не рассчитана.</span>}
          <span className="note">Точность считается сама: мастер на выезде отмечает, подтвердилась ли ваша подсказка. Свою же консультацию подтвердить нельзя. Ошибка по телефону — не нарушение и не снижает рейтинг.</span>
        </div>
      </>}
    </main>
  );
}
