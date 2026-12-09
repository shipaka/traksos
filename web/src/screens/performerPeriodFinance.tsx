import { useEffect, useState } from 'react';
import { get, getToken } from '../api.ts';
import { Field, Loading } from '../ui.tsx';

type Movements = {
  earnings:string; payouts:string; adjustments:string; refundCharges:string; points:string;
  legacyCashCommission:string; legacyCashCommissionPaid:string; other:string; net:string;
  entries:string; otherEntries:string;
};
type Report = { fromDate:string; untilDate:string; movements:Movements };
type Comparison = { current:Report; reference:Report; periodsOverlap:boolean };
type Group = Movements & {orderId:string|null};
type OrderPage = {totalOrderGroups:string; unallocated:Group|null; groups:Group[]; nextAfterOrderId:string|null};

const fields: [keyof Movements,string][] = [
  ['earnings','Начисления'], ['payouts','Проводки выплат'], ['refundCharges','Возвраты и удержания'],
  ['adjustments','Корректировки'], ['points','Баллы'], ['legacyCashCommission','Прежние обязательства по наличным'],
  ['legacyCashCommissionPaid','Погашение прежних обязательств'], ['other','Прочие операции'], ['net','Итог проводок'],
];

// Never round or coerce exact decimal minor-unit strings to JS Number.
function exactRub(value:string) {
  if (!/^-?[0-9]+$/.test(value)) return 'Неизвестно';
  const negative=value.startsWith('-');
  const digits=(negative?value.slice(1):value).padStart(3,'0');
  return (negative?'−':'')+digits.slice(0,-2).replace(/\B(?=(?:[0-9]{3})+(?![0-9]))/g,' ')+','+digits.slice(-2)+' ₽';
}
function moscowToday() {
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const part=(name:string)=>parts.find(p=>p.type===name)?.value;
  return part('year')+'-'+part('month')+'-'+part('day');
}
function followingDay(date:string) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)) return '';
  const at=new Date(date+'T00:00:00Z');
  if (!Number.isFinite(at.getTime()) || at.toISOString().slice(0,10)!==date) return '';
  at.setUTCDate(at.getUTCDate()+1);
  const next=at.toISOString().slice(0,10);
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(next)?next:'';
}
function readQuery(from:string,to:string,refFrom:string,refTo:string) {
  const until=followingDay(to), refUntil=followingDay(refTo);
  const withinLimit=(start:string,end:string)=>Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z')<=366*86400000;
  if (!followingDay(from)||!until||from>=until||!withinLimit(from,until)||(!!refFrom!==!!refTo)) return null;
  const p=new URLSearchParams({fromDate:from,untilDate:until});
  if(refFrom && refTo) {
    if (!followingDay(refFrom)||!refUntil||refFrom>=refUntil||!withinLimit(refFrom,refUntil)) return null;
    p.set('referenceFromDate',refFrom);p.set('referenceUntilDate',refUntil);
  }
  return p.toString();
}

// Each report/page is keyed by its request and unmounted on account switches.
// Ignore late responses, including responses started under a different token.
function usePrivateRead<T>(path:string) {
  const [state,setState]=useState<{data:T|null;error:string|null}>({data:null,error:null});
  const [token]=useState(getToken);
  useEffect(()=>{
    let active=true;
    if(!token) {setState({data:null,error:'Войдите в кабинет'});return;}
    get<T>(path).then(data=>{
      if(active && getToken()===token) setState({data,error:null});
    }).catch(()=>{
      if(active && getToken()===token) setState({data:null,error:'Не удалось загрузить статистику. Повторите запрос.'});
    });
    return ()=>{active=false;};
  },[path,token]);
  return getToken()===token?state:{data:null,error:'Сессия изменилась. Откройте раздел заново.'};
}
function MovementRows({value}:{value:Movements}) {
  if(value.entries==='0')return <p className="note" role="status">За этот период проводок нет.</p>;
  return <>{fields.map(([key,label])=><div className="sum" key={key}><span>{label}</span><b>{exactRub(value[key])}</b></div>)}
    <span className="note">Проводок: {value.entries}. Прочих: {value.otherEntries}.</span></>;
}
function OrderGroups({query}:{query:string}) {
  const [after,setAfter]=useState<string|null>(null);
  const [revision,setRevision]=useState(0);
  const p=new URLSearchParams(query);
  p.delete('referenceFromDate');p.delete('referenceUntilDate');p.set('limit','20');
  if(after)p.set('afterOrderId',after);
  return <OrderGroupPage key={p.toString()+':'+revision} query={p.toString()} first={()=>setAfter(null)}
    next={setAfter} isFirst={!after} retry={()=>setRevision(v=>v+1)}/>;
}
function OrderGroupPage({query,first,next,isFirst,retry}:{query:string;first:()=>void;next:(id:string)=>void;isFirst:boolean;retry:()=>void}) {
  const {data,error}=usePrivateRead<OrderPage>('/api/performer/ledger/period/orders?'+query);
  if(!data)return <><Loading error={error}/>{error&&<button className="btn ghost small" onClick={retry}>Повторить</button>}</>;
  return <div className="stack">
    <span className="note">Заявок с проводками: {data.totalOrderGroups}. Страницы отражают данные на момент запроса.</span>
    {isFirst&&data.unallocated&&<div className="card"><b>Операции без привязки к заявке</b><MovementRows value={data.unallocated}/></div>}
    {!data.groups.length&&<span className="note">На этой странице нет проводок по заявкам.</span>}
    {data.groups.map(g=><div className="card" key={g.orderId}><a href={'#/order/'+g.orderId}>Открыть заявку →</a><MovementRows value={g}/></div>)}
    {!isFirst&&<button className="btn ghost small" onClick={first}>Первая страница</button>}
    {data.nextAfterOrderId&&<button className="btn ghost small" onClick={()=>next(data.nextAfterOrderId!)}>Следующая страница</button>}
  </div>;
}
function PeriodResult({query,retry}:{query:string;retry:()=>void}) {
  const {data,error}=usePrivateRead<Report|Comparison>('/api/performer/ledger/period?'+query);
  const [details,setDetails]=useState(false);
  if(!data)return <><Loading error={error}/>{error&&<button className="btn ghost small" onClick={retry}>Повторить</button>}</>;
  const comparison='current' in data;
  const main=comparison?data.current:data;
  return <div className="stack">
    <b>Выбранный период</b><MovementRows value={main.movements}/>
    {comparison&&<><b>Период сравнения</b><MovementRows value={data.reference.movements}/>
      {data.periodsOverlap&&<span className="note">Периоды пересекаются: не складывайте их итоги.</span>}</>}
    <span className="note">Это движения внутреннего реестра, не подтверждение поступления в банк, не баланс и не прибыль. Расходы не подтверждены.</span>
    <button className="btn ghost small" onClick={()=>setDetails(v=>!v)}>{details?'Скрыть детализацию':'Проводки по заявкам выбранного периода'}</button>
    {details&&<OrderGroups query={query}/>}
  </div>;
}

export function PerformerPeriodFinance() {
  const [open,setOpen]=useState(false);
  const [visited,setVisited]=useState(false);
  return <div className="card">
    <button type="button" className="btn ghost" aria-expanded={open} onClick={()=>{setVisited(true);setOpen(v=>!v);}}>{open?'Скрыть статистику':'Статистика за период'}</button>
    {visited&&<div hidden={!open} style={!open?{display:'none'}:undefined}><PeriodForm/></div>}
  </div>;
}
function PeriodForm() {
  const [today]=useState(moscowToday);
  const [from,setFrom]=useState(today.slice(0,8)+'01'),[to,setTo]=useState(today);
  const [refFrom,setRefFrom]=useState(''),[refTo,setRefTo]=useState('');
  const [submitted,setSubmitted]=useState<{query:string;revision:number}|null>(null);
  const query=readQuery(from,to,refFrom,refTo);
  return <div className="stack">
    <span className="note">Даты по Москве, обе даты включительно. Сравнение — по желанию.</span>
    <Field label="С"><input className="field" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></Field>
    <Field label="По"><input className="field" type="date" value={to} onChange={e=>setTo(e.target.value)}/></Field>
    <Field label="Сравнение: с"><input className="field" type="date" value={refFrom} onChange={e=>setRefFrom(e.target.value)}/></Field>
    <Field label="Сравнение: по"><input className="field" type="date" value={refTo} onChange={e=>setRefTo(e.target.value)}/></Field>
    {!!refFrom!==!!refTo&&<p role="status" className="note">Укажите {refFrom?'конечную':'начальную'} дату сравнения или уберите сравнение.</p>}
    {!!refFrom&&!!refTo&&!readQuery(from,to,'','')&&<p className="note">Проверьте даты основного периода.</p>}
    {!query&&!!refFrom===!!refTo&&<p className="note">Проверьте порядок дат: каждый период не длиннее 366 дней.</p>}
    {(refFrom||refTo)&&<button type="button" className="btn ghost small" onClick={()=>{setRefFrom('');setRefTo('');}}>Убрать сравнение</button>}
    <button className="btn small" disabled={!query} onClick={()=>query&&setSubmitted(s=>({query,revision:(s?.revision??0)+1}))}>Показать статистику</button>
    {submitted&&submitted.query===query&&<PeriodResult key={submitted.query+':'+submitted.revision}
      query={submitted.query} retry={()=>setSubmitted(s=>s&&({...s,revision:s.revision+1}))}/>}
  </div>;
}
