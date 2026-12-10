import { useCallback, useEffect, useRef, useState } from 'react';
import {decodePeriodResult,decodeOrderPage,periodLabel,referenceQuery,type Movements,type Report,type Comparison,type OrderPage} from './performerPeriodPresentation20261209.ts';
import {readReturn,writeReturn,restoredObject,restoredCursors,focusReturnedLink} from './historyQa20261210.ts';
import { get, getToken, getSessionEpoch } from '../api.ts';
import { Field, Loading, useMe } from '../ui.tsx';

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
function usePrivateRead<T>(path:string,query:string,decode:(raw:unknown,query:string)=>T) {
  const [state,setState]=useState<{data:T|null;error:string|null;readAt:number|null}>({data:null,error:null,readAt:null});
  const [token]=useState(getToken);
  useEffect(()=>{
    let active=true;
    if(!token) {setState({data:null,error:'Войдите в кабинет',readAt:null});return;}
    get<unknown>(path).then(raw=>{
      if(!active||getToken()!==token)return;
      try{setState({data:decode(raw,query),error:null,readAt:Date.now()});}
      catch{setState({data:null,error:'Ответ не соответствует запрошенному периоду или содержит некорректные данные. Повторите чтение.',readAt:null});}
    }).catch(()=>{
      if(active && getToken()===token) setState({data:null,error:'Не удалось загрузить статистику. Повторите запрос.',readAt:null});
    });
    return ()=>{active=false;};
  },[path,query,decode,token]);
  return getToken()===token?state:{data:null,error:'Сессия изменилась. Откройте раздел заново.',readAt:null};
}
function MovementRows({value}:{value:Movements}) {
  if(value.entries==='0')return <p className="note" role="status">За этот период проводок нет.</p>;
  return <>{fields.map(([key,label])=><div className="sum" key={key}><span>{label}</span><b>{exactRub(value[key])}</b></div>)}
    <span className="note">Проводок: {value.entries}. Прочих: {value.otherEntries}.</span></>;
}
function usePeriodScope(){const {me}=useMe();return (me?.id??'guest')+':'+getSessionEpoch();}
const periodRoute='#/work/me/money';
function OrderGroups({query,label}:{query:string;label:string}) {
  const scope=usePeriodScope(),key='period-groups:'+label+':'+query;
  const [saved]=useState(()=>restoredObject(readReturn(scope,periodRoute,key)));
  const [cursors,setCursors]=useState<(string|null)[]>(()=>restoredCursors(saved.cursors));
  const restore=useRef<string|null>(typeof saved.orderId==='string'?'qa16-period-'+label+'-'+saved.orderId:null);
  const pageFocus=useRef(false);
  const [revision,setRevision]=useState(0);
  const p=new URLSearchParams(query);
  p.delete('referenceFromDate');p.delete('referenceUntilDate');p.set('limit','20');
  const after=cursors[cursors.length-1];
  if(after)p.set('afterOrderId',after);
  return <OrderGroupPage key={p.toString()+':'+revision} query={p.toString()} page={cursors.length} label={label}
    first={()=>{pageFocus.current=true;setCursors([null]);}} previous={()=>{pageFocus.current=true;setCursors(xs=>xs.length>1?xs.slice(0,-1):xs);}}
    next={id=>{pageFocus.current=true;setCursors(xs=>xs.includes(id)?xs:[...xs,id]);}} retry={()=>setRevision(v=>v+1)}
    onReturn={id=>writeReturn(scope,periodRoute,key,{cursors,orderId:id})}
    onRead={heading=>{if(restore.current||pageFocus.current){focusReturnedLink(restore.current,heading);restore.current=null;pageFocus.current=false;writeReturn(scope,periodRoute,key,{cursors});}}}/>;
}
function ReadStatus({error,retry}:{error:string|null;retry:()=>void}) {
  return error?<div className="stack"><p role="alert">{error}</p><button className="btn ghost small" onClick={retry}>Повторить</button></div>:<div role="status"><Loading error={null}/></div>;
}
function OrderGroupPage({query,first,previous,next,page,label,retry,onReturn,onRead}:{query:string;first:()=>void;previous:()=>void;next:(id:string)=>void;page:number;label:string;retry:()=>void;onReturn:(id:string|null)=>void;onRead:(heading:HTMLElement|null)=>void}) {
  const {data,error}=usePrivateRead<OrderPage>('/api/performer/ledger/period/orders?'+query,query,decodeOrderPage);
  const heading=useRef<HTMLSpanElement>(null);
  useEffect(()=>{if(data||error)onRead(heading.current);},[data,error]);
  if(!data)return <><span ref={heading} tabIndex={-1} className="note">Страница {page}</span><ReadStatus error={error} retry={retry}/>{page>1&&<button className="btn ghost small" onClick={previous}>Предыдущая страница</button>}</>;
  return <div className="stack">
    <span className="note" ref={heading} tabIndex={-1}>Заявок с проводками: {data.totalOrderGroups}. Страница {page}, групп на странице: {data.groups.length}. Страницы отражают данные на момент запроса, а не замороженную выгрузку.</span>
    {page===1&&data.unallocated&&<div className="card"><b>Операции без привязки к заявке</b><MovementRows value={data.unallocated}/></div>}
    {!data.groups.length&&<span className="note">На этой странице нет проводок по заявкам.</span>}
    {data.groups.map(g=><div className="card" key={g.orderId}><a id={'qa16-period-'+label+'-'+g.orderId} href={'#/order/'+g.orderId} onClick={()=>onReturn(g.orderId)} aria-label={'Открыть заявку '+g.orderId}>Открыть заявку · {g.orderId?.slice(0,8)} →</a><MovementRows value={g}/></div>)}
    {page>1&&<><button className="btn ghost small" onClick={previous}>Предыдущая страница</button><button className="btn ghost small" onClick={first}>Первая страница</button></>}
    {data.nextAfterOrderId&&<button className="btn ghost small" onClick={()=>next(data.nextAfterOrderId!)}>Следующая страница</button>}
  </div>;
}
function PeriodDetails({query,label}:{query:string;label:string}) {
  const scope=usePeriodScope(),key='period-detail:'+label+':'+query;
  const [open,setOpen]=useState(()=>readReturn(scope,periodRoute,key)===true),[visited,setVisited]=useState(open);
  useEffect(()=>{writeReturn(scope,periodRoute,key,open);},[open,scope,key]);
  return <><button className="btn ghost small" aria-expanded={open} onClick={()=>{setVisited(true);setOpen(v=>!v);}}>{open?'Скрыть детализацию — '+label:'Проводки по заявкам — '+label}</button>
    {visited&&<div hidden={!open} style={!open?{display:'none'}:undefined}><OrderGroups query={query} label={label}/></div>}</>;
}
function PeriodResult({query,retry,settled,revision}:{query:string;retry:()=>void;settled:(revision:number)=>void;revision:number}) {
  const {data,error,readAt}=usePrivateRead<Report|Comparison>('/api/performer/ledger/period?'+query,query,decodePeriodResult);
  useEffect(()=>{if(data||error)settled(revision);},[data,error,revision,settled]);
  if(!data)return <ReadStatus error={error} retry={retry}/>;
  const comparison='current' in data;
  const main=comparison?data.current:data;
  return <div className="stack">
    {readAt!==null&&<span className="note">Последнее успешное чтение: {new Date(readAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК. Не дата банковской сверки.</span>}
    <b>Выбранный период</b><span className="note">{periodLabel(main)}</span><MovementRows value={main.movements}/>
    {comparison&&<><b>Период сравнения</b><span className="note">{periodLabel(data.reference)}</span><MovementRows value={data.reference.movements}/>
      {data.periodsOverlap&&<span className="note">Периоды пересекаются: не складывайте их итоги.</span>}</>}
    <span className="note">Это движения внутреннего реестра, не подтверждение поступления в банк, не баланс и не прибыль. Расходы не подтверждены.</span>
    <PeriodDetails query={query} label="выбранный период"/>
    {comparison&&<PeriodDetails query={referenceQuery(query)} label="период сравнения"/>}
  </div>;
}

export function PerformerPeriodFinance() {
  const scope=usePeriodScope();
  const [open,setOpen]=useState(()=>readReturn(scope,periodRoute,'period-open')===true);
  const [visited,setVisited]=useState(open);
  useEffect(()=>{writeReturn(scope,periodRoute,'period-open',open);},[open,scope]);
  return <div className="card">
    <button type="button" className="btn ghost" aria-expanded={open} onClick={()=>{setVisited(true);setOpen(v=>!v);}}>{open?'Скрыть статистику':'Статистика за период'}</button>
    {visited&&<div hidden={!open} style={!open?{display:'none'}:undefined}><PeriodForm/></div>}
  </div>;
}
function PeriodForm() {
  const scope=usePeriodScope();
  const [today]=useState(moscowToday);
  const [saved]=useState(()=>restoredObject(readReturn(scope,periodRoute,'period-form')));
  const [from,setFrom]=useState(typeof saved.from==='string'?saved.from:today.slice(0,8)+'01'),[to,setTo]=useState(typeof saved.to==='string'?saved.to:today);
  const [refFrom,setRefFrom]=useState(typeof saved.refFrom==='string'?saved.refFrom:''),[refTo,setRefTo]=useState(typeof saved.refTo==='string'?saved.refTo:'');
  const [submitted,setSubmitted]=useState<{query:string;revision:number}|null>(()=>{
    if(typeof saved.query!=='string')return null;
    const q=new URLSearchParams(saved.query),end=(v:string|null)=>v&&followingDay(v)?new Date(Date.parse(v+'T00:00:00Z')-86400000).toISOString().slice(0,10):'';
    const value=readQuery(q.get('fromDate')??'',end(q.get('untilDate')),q.get('referenceFromDate')??'',end(q.get('referenceUntilDate')));
    return value===saved.query?{query:value,revision:0}:null;
  });
  useEffect(()=>{writeReturn(scope,periodRoute,'period-form',{from,to,refFrom,refTo,query:submitted?.query??null});},[scope,from,to,refFrom,refTo,submitted]);
  const [pending,setPending]=useState(false);
  const request=useRef<{query:string;revision:number;pending:boolean}|null>(null);
  const query=readQuery(from,to,refFrom,refTo);
  const invalidMain=!readQuery(from,to,'','');
  const invalidRef=!!refFrom&&!!refTo&&!readQuery(refFrom,refTo,'','');
  const settled=useCallback((revision:number)=>{if(request.current?.revision===revision){request.current.pending=false;setPending(false);}},[]);
  function submit(value:string){
    if(request.current?.pending&&request.current.query===value)return;
    const revision=(request.current?.revision??0)+1;
    request.current={query:value,revision,pending:true};setPending(true);setSubmitted({query:value,revision});
  }
  return <div className="stack">
    <span className="note">Даты по Москве, обе даты включительно. Сравнение — по желанию.</span>
    <Field label="С"><input className="field" type="date" aria-invalid={invalidMain} aria-describedby={invalidMain?"period-main-error":undefined} value={from} onChange={e=>setFrom(e.target.value)}/></Field>
    <Field label="По"><input className="field" type="date" aria-invalid={invalidMain} aria-describedby={invalidMain?"period-main-error":undefined} value={to} onChange={e=>setTo(e.target.value)}/></Field>
    <Field label="Сравнение: с"><input className="field" type="date" aria-invalid={invalidRef} value={refFrom} onChange={e=>setRefFrom(e.target.value)}/></Field>
    <Field label="Сравнение: по"><input className="field" type="date" aria-invalid={invalidRef} value={refTo} onChange={e=>setRefTo(e.target.value)}/></Field>
    {!!refFrom!==!!refTo&&<p role="status" className="note">Укажите {refFrom?'конечную':'начальную'} дату сравнения или уберите сравнение.</p>}
    {invalidMain&&<p id="period-main-error" role="status" className="note">Основной период: начальная дата не позже конечной, от 1 до 366 дней.</p>}
    {invalidRef&&<p role="status" className="note">Период сравнения: начальная дата не позже конечной, от 1 до 366 дней.</p>}
    {(refFrom||refTo)&&<button type="button" className="btn ghost small" onClick={()=>{setRefFrom('');setRefTo('');}}>Убрать сравнение</button>}
    <button className="btn small" disabled={!query||(pending&&submitted?.query===query)} onClick={()=>query&&submit(query)}>{pending&&submitted?.query===query?'Загрузка статистики…':'Показать статистику'}</button>
    {submitted&&submitted.query!==query&&<p role="status" className="note">Даты фильтра изменены. Ниже показан результат предыдущего запроса; для новых дат нажмите «Показать статистику».</p>}
    {submitted&&<PeriodResult key={submitted.query+':'+submitted.revision} query={submitted.query} revision={submitted.revision} settled={settled} retry={()=>submit(submitted.query)}/>}
  </div>;
}
