// Настройки площадки по разделам: открыта только выбранная группа.
import { useEffect, useRef, useState } from 'react';
import { get, put, rub, ApiError } from '../api.ts';
import { useAction, useMe, RubInput } from '../ui.tsx';
import {useAdminScopedResource} from '../adminScopedResource20261124.ts';
import {parseAdminSetting} from '../adminSettingsValidation20261124.ts';

type Kind = 'rub' | 'pct' | 'num' | 'text' | 'bool' | 'share';
type Row = [section: string, key: string, label: string, kind: Kind, hint?: string];

const GROUPS: [string, Row[]][] = [
  ['Деньги', [
    ['fees', 'clientFeePct', 'Сервисный сбор с клиента', 'pct'],
    ['fees', 'performerCommissionPct', 'Комиссия с исполнителей', 'pct'],
    ['fees', 'serviceCommissionPct', 'Комиссия с рембаз', 'pct'],
    ['fees', 'serviceCommissionMax', 'Комиссия с рембазы — не больше за счёт', 'rub'],
    ['fees', 'serviceReferralDiscountPct', 'Скидка в сервисе по совету мастера', 'pct', 'из комиссии TrakSOS'],
    ['fees', 'cashDebtLimit', 'Лимит долга по наличным', 'rub', 'выше — заявки не приходят'],
    ['pricing', 'billingStepMinutes', 'Шаг оплаты работы, минут', 'num', '60 — начатый час целиком, 30 — по получасам'],
    ['pricing.consult', 'price', 'Консультация по телефону', 'rub'],
    ['pricing.consult', 'backDiscount', 'Скидка на выезд после консультации', 'rub'],
    ['pricing.consult', 'backHours', 'Скидка действует, часов', 'num'],
    ['payments', 'cash', 'Наличные мастеру', 'bool'],
    ['payments', 'online', 'Онлайн-оплата', 'bool', 'нужна ЮKassa'],
    ['payments', 'invoice', 'По счёту для компаний', 'bool'],
  ]],
  ['Баллы за приглашения', [
    ['referral', 'clientSharePct', 'Пригласил клиента: доля с его заявок', 'pct', 'баллами'],
    ['referral', 'days', 'Сколько дней идёт доля', 'num'],
    ['referral', 'welcome', 'Подарок приглашённому клиенту', 'rub', 'баллами'],
    ['referral', 'performerReward', 'Пригласил исполнителя', 'rub', 'баллами'],
    ['referral', 'performerJobs', '…после скольких его заявок', 'num'],
    ['referral', 'serviceReward', 'Пригласил рембазу', 'rub', 'баллами, после первого счёта'],
    ['referral', 'spendCapPct', 'Баллами — не больше от сбора/комиссии', 'pct', 'с одной заявки'],
    ['referral', 'ttlDays', 'Баллы живут, дней', 'num', 'начисленные в бесплатный месяц — от его конца'],
  ]],
  ['Правила', [
    ['cancel.scale', 'accepted', 'Отмена: исполнитель принял', 'share', 'доля выезда исполнителю'],
    ['cancel.scale', 'en_route_first_half', 'Отмена: в пути, первая половина', 'share'],
    ['cancel.scale', 'en_route_second_half', 'Отмена: почти на месте', 'share'],
    ['cancel.scale', 'arrived', 'Отмена: на месте', 'share'],
    ['dispatch', 'priorityFirst', 'Сначала звонить приоритетным', 'bool'],
    ['dispatch', 'ringSeconds', 'Сколько секунд звонит заявка', 'num', 'Целое число секунд, не менее 1'],
    ['dispatch', 'auctionMinutes', 'Торги, минут', 'num'],
    ['dispatch', 'missedToOffline', 'Пропущенных вызовов до «не на линии»', 'num'],
  ]],
  ['Реквизиты — в подвале каждой страницы', [
    ['legal', 'entity', 'Юрлицо или ИП', 'text', 'например, ИП Иванов Иван Иванович'],
    ['legal', 'inn', 'ИНН', 'text'],
    ['legal', 'ogrn', 'ОГРН / ОГРНИП', 'text'],
    ['legal', 'address', 'Адрес', 'text'],
    ['legal', 'phone', 'Телефон поддержки', 'text'],
    ['legal', 'email', 'E-mail поддержки', 'text'],
    ['legal', 'tagline', 'Строка о площадке', 'text'],
  ]],
];

const path = (all: any, section: string) => section.split('.').reduce((o, k) => o?.[k], all);
function show(v: any, kind: Kind) {
  if (v == null || v === '') return '—';
  if (kind === 'rub') return rub(v);
  if (kind === 'pct') return `${v}%`;
  if (kind === 'share') return `${Math.round(v * 100)}%`;
  if (kind === 'bool') return v ? 'Да' : 'Нет';
  const t = String(v);
  return t.length > 22 ? t.slice(0, 21) + '…' : t;
}

export function AdminSettings() {
  const {me}=useMe();
  const admin=!!me?.roles.includes('admin');
  const scope=(me?.id??'signed-out')+':platform-settings';
  const scopeRef=useRef(scope);
  scopeRef.current=scope;
  const s=useAdminScopedResource<any>('/api/admin/settings',scope,admin);
  const {busy,run}=useAction();
  const [edit,setEdit]=useState<string|null>(null);
  const [activeGroup,setActiveGroup]=useState<string|null>(null);
  const [val,setVal]=useState<any>(null);
  const [auctionSnapshot,setAuctionSnapshot]=useState<{scope:string;value:number}|null>(null);
  const [auctionExpected,setAuctionExpected]=useState<number|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    setEdit(null);setActiveGroup(null);setVal(null);setError('');setAuctionSnapshot(null);setAuctionExpected(null);
  },[scope]);
  async function save(section:string,key:string,kind:Kind,input:any=val) {
    if(!admin||busy||!s.data)return;
    const startedAs=scope;
    const result=parseAdminSetting(kind,input,section,key);
    if(!result.ok){setError(result.error);return;}
    const [top,sub]=section.split('.');
    const compare=section==='dispatch'&&key==='auctionMinutes';
    if(compare&&auctionExpected===null){setError('Перечитайте актуальное время торгов перед сохранением.');return;}
    if(sub&&(!s.data[top]||!s.data[top][sub]||
      typeof s.data[top][sub]!=='object')){
      setError('Нет подтверждённого вложенного раздела настройки. Обновите параметры и попробуйте снова.');
      return;
    }
    // Send only the changed nested member. The server merges under its lock.
    const body=sub ? {[sub]:{[key]:result.value}} : {[key]:result.value};
    const row=GROUPS.flatMap(([,rows])=>rows).find(r=>r[0]===section&&r[1]===key);
    const label=row?.[2]??key;
    const consequence=key==='priorityFirst'?' Это изменит порядок поиска исполнителя для новых заявок.':' Изменение влияет на будущие действия.';
    if(['fees','payments','referral','cancel','dispatch','pricing'].includes(top)&&
      !window.confirm('«'+label+'»: '+show(compare?auctionExpected:path(s.data,section)?.[key],kind)+' → '+show(result.value,kind)+'.'+consequence))
      return;
    setError('');
    let conflict=false;
    const updated=await run(async()=>{
      if(!compare)return put(`/api/admin/settings/${top}`,body);
      try{return await put('/api/admin/settings/dispatch/compare',{patch:body,expected:{auctionMinutes:auctionExpected}});}
      catch(e){conflict=e instanceof ApiError&&e.code==='settings_changed';throw e;}
    },'Сохранено — действует для новых заявок');
    if(scopeRef.current!==startedAs)return;
    if(updated){
      if(compare)setAuctionSnapshot({scope:startedAs,value:Number(result.value)});
      setEdit(null);setVal(null);s.reload();
    }else if(compare){
      setAuctionExpected(null);
      setError(conflict?'Другой администратор изменил время торгов. Ваша правка не применена; перечитайте значение.':'Настройка не подтверждена сервером. Не повторяйте правку без сверки.');
    }else setError('Настройка не подтверждена сервером. Обновите параметры и проверьте значение перед повтором.');
  }
  if(!admin)return <div className="card stack">
    <h3>Настройки площадки</h3><p role="alert">Изменять параметры может только администратор.</p>
  </div>;
  if(!s.data)return <div className="card stack" role={s.error?'alert':'status'}>
    <h3>Настройки площадки</h3>
    <p>{s.error?'Не удалось загрузить параметры: '+s.error:'Загружаем актуальные настройки…'}</p>
    <button type="button" className="btn ghost small" onClick={s.reload}>Повторить загрузку настроек</button>
  </div>;
  return (
    <div className="stack">
      <span className="note">Выберите раздел. Остальные настройки останутся скрытыми. Новые условия применяются к новым заявкам.</span>
      {error&&<div className="banner warn" role="alert">{error}</div>}
      <button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>{if(edit&&!window.confirm('Сбросить несохранённое значение и перечитать настройки?'))return;
          setEdit(null);setVal(null);setError('');setAuctionExpected(null);setAuctionSnapshot(null);s.reload();}}>Сверить параметры с сервером</button>
      {GROUPS.map(([g, rows]) => (
        <div key={g} className="stack">
          <button type="button" className="linkrow" aria-expanded={activeGroup === g} onClick={() => { if(busy)return;if(edit&&!window.confirm('Закрыть раздел и сбросить несохранённое значение?'))return;setActiveGroup(activeGroup === g ? null : g); setEdit(null);setError(''); }}>
            <span><b>{g}</b><small>{rows.length} параметров</small></span><span aria-hidden="true">{activeGroup === g ? '−' : '›'}</span>
          </button>
          {activeGroup === g &&           <div className="rows">
            {rows.map(([section, key, label, kind, hint]) => {
              const id = section + '.' + key;
              const compare=section==='dispatch'&&key==='auctionMinutes';
              const cur = compare&&auctionSnapshot?.scope===scope?auctionSnapshot.value:path(s.data, section)?.[key];
              return (
                <div key={id} className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <button className="between" style={{ background: 'none', border: 0, color: 'inherit', padding: 0, font: 'inherit', textAlign: 'left' }}
                    onClick={() => {
                       if(busy)return;
                       if(edit&&edit!==id&&!window.confirm('Сбросить несохранённое значение другого поля?'))return;
                       setError('');
                       if(kind==='bool'){
                         if(typeof cur!=='boolean'){setError('Переключатель недоступен: нет подтверждённого значения от сервера.');return;}
                         void save(section,key,kind,!cur);
                         return;
                       }
                       if(edit===id){if(window.confirm('Закрыть редактор без сохранения?'))setEdit(null);return;}
                       if(compare){
                         const startedAs=scope;
                         void run(async()=>{
                           const current=await get('/api/admin/settings/dispatch/compare');
                           const value=current?.dispatch?.auctionMinutes;
                           if(!Number.isSafeInteger(value)||value<1)throw Error('Не удалось подтвердить время торгов');
                           return Number(value);
                         },null).then(value=>{
                           if(scopeRef.current!==startedAs)return;
                           if(value===undefined){setError('Не удалось перечитать время торгов. Попробуйте открыть поле ещё раз.');return;}
                           setAuctionSnapshot({scope:startedAs,value});setAuctionExpected(value);setVal(value);setEdit(id);
                         });
                         return;
                       }
                       setEdit(id);
                       setVal(kind==='share'?(typeof cur==='number'?String(Number((cur*100).toFixed(2))): ''):cur??'');
                     }}>
                    <span className="stack" style={{ gap: 0 }}><span>{label}</span>{hint && <small className="note">{hint}</small>}</span>
                    <b style={{ whiteSpace: 'nowrap' }}>{show(cur, kind)}</b>
                  </button>
                  {edit === id && (
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      {kind === 'rub' ? <RubInput value={val} onChange={setVal} /> : <input className="field" aria-label={label} type={section==='legal'&&key==='email'?'email':'text'} value={val ?? ''} inputMode={kind === 'text' ? 'text' : 'decimal'} onChange={(e) => setVal(e.target.value)} placeholder={kind === 'share' || kind === 'pct' ? '%' : ''} />}
                      <button className="btn small" disabled={busy||(compare&&auctionExpected===null)} onClick={() => void save(section,key,kind)}>Сохранить</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>}
        </div>
      ))}
    </div>
  );
}
