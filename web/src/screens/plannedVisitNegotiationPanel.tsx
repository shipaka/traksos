import {useEffect,useRef,useState} from 'react';
import {get,post} from '../api.ts';
import {SERVICES} from '../dict.ts';
import {Loading} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {PlannedVisitScopePanel} from './plannedVisitScopePanel.tsx';
import {checkAction,checkCandidates,checkNegotiation,checkNegotiationPage,localMoscow,selectionSpan,type Negotiation,type Side} from './plannedVisitNegotiationValidation.ts';
const root='/api/planned-visits/negotiations';
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const names={proposed:'Ожидает ответа мастера',selected:'Мастер предложил время — не бронь',cancelled:'Переговоры отменены'};
function useOnline(){
  const [online,setOnline]=useState(()=>navigator.onLine);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  return online;
}
export function PlannedCandidatePicker({userId,intentId,onSent}:{userId:string;intentId:string;onSent:()=>void}){
  const [open,setOpen]=useState(false);
  return open?<CandidateForm userId={userId} intentId={intentId} onSent={()=>{setOpen(false);onSent();}}/>:
    <button className="btn ghost small" type="button" onClick={()=>setOpen(true)}>Выбрать знакомого мастера</button>;
}
function CandidateForm({userId,intentId,onSent}:{userId:string;intentId:string;onSent:()=>void}){
  const candidates=usePrivateRead(async()=>checkCandidates(await get(root+'/candidates/'+encodeURIComponent(intentId)),intentId),'planned-candidates:'+userId+':'+intentId);
  const [performer,setPerformer]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const pending=useRef<{intentId:string;performerId:string;requestKey:string}|null>(null),lock=useRef(false),alive=useRef(true);
  const online=useOnline();
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  async function send(){
    if(lock.current||!navigator.onLine)return;
    if(!pending.current){
      if(!candidates.data?.items.some(x=>x.id===performer))return;
      if(typeof globalThis.crypto?.randomUUID!=='function'){setError('Нужно защищённое соединение для безопасного повтора');return;}
      pending.current={intentId,performerId:performer,requestKey:crypto.randomUUID()};
    }
    const exact=pending.current;lock.current=true;setBusy(true);setError('');
    try{
      const receipt=checkNegotiation(await post(root,exact));
      if(receipt.intentId!==intentId||receipt.performerId!==exact.performerId)throw Error('Получен ответ на другое обращение');
      if(alive.current){pending.current=null;onSent();}
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Результат не подтверждён');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  return <div className="stack" aria-label="Выбор знакомого исполнителя">
    <p className="note">Ранее работавшие или избранные исполнители по нужной специализации. Доступность, район и время прибытия не проверены.</p>
    {candidates.loading?<Loading/>:candidates.error?<p role="alert">{candidates.error}</p>:candidates.data&&<>
      {candidates.data.truncated&&<p className="note">Показаны первые 30 подходящих исполнителей.</p>}
      {!candidates.data.items.length?<p className="note">Нет подходящих знакомых исполнителей или предложение уже создано.</p>:<label className="stack">Исполнитель<select className="field" disabled={busy||!!pending.current} value={performer} onChange={e=>setPerformer(e.currentTarget.value)}>
        <option value="">Выберите исполнителя</option>{candidates.data.items.map(x=><option key={x.id} value={x.id}>{x.name||'Исполнитель '+x.id.slice(0,8)}{x.favorite?' · избранный':''}</option>)}
      </select></label>}
    </>}
    {error&&<p role="alert">{error}</p>}
    <button type="button" className="btn" disabled={busy||!online||(!pending.current&&!candidates.data?.items.some(x=>x.id===performer))} onClick={()=>void send()}>{pending.current?'Повторить тот же запрос':'Предложить время мастеру'}</button>
    {!online&&<p role="status">Нет сети</p>}
  </div>;
}
type Action={row:Negotiation;type:'select'|'cancel';body:{version:number;startsAt?:string;endsAt?:string;reason?:string}};
function NegotiationActions({row,busy,onAction}:{row:Negotiation;busy:boolean;onAction:(a:Action)=>void}){
  const [start,setStart]=useState(()=>localMoscow(row.startsAt)),[end,setEnd]=useState(()=>localMoscow(row.endsAt)),[reason,setReason]=useState('');
  const span=selectionSpan(start,end);
  if(row.status==='cancelled')return null;
  return <div className="stack">
    {row.side==='performer'&&<>
      <label className="stack">Начало предложения (МСК)<input type="datetime-local" className="field" disabled={busy} value={start} onChange={e=>setStart(e.currentTarget.value)}/></label>
      <label className="stack">Конец предложения (МСК)<input type="datetime-local" className="field" disabled={busy} value={end} onChange={e=>setEnd(e.currentTarget.value)}/></label>
      <button type="button" className="btn" disabled={busy||!span} onClick={()=>{if(span)onAction({row,type:'select',body:{version:row.version,...span}});}}>Предложить это время</button>
    </>}
    <label className="stack">Причина отмены<input className="field" maxLength={300} disabled={busy} value={reason} onChange={e=>setReason(e.currentTarget.value)}/></label>
    <button type="button" className="btn ghost small" disabled={busy||reason.trim().length<5} onClick={()=>onAction({row,type:'cancel',body:{version:row.version,reason:reason.trim()}})}>Отменить переговоры</button>
  </div>;
}
export function PlannedNegotiationPanel({userId,side,revision=0}:{userId:string;side:Side;revision?:number}){
  const [page,setPage]=useState(1),[busy,setBusy]=useState(false),[pending,setPending]=useState<Action|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const lock=useRef(false),alive=useRef(true),online=useOnline();
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const list=usePrivateRead(async()=>checkNegotiationPage(await get(root+'?page='+page+'&side='+side),page,side),'planned-negotiations:'+userId+':'+side+':'+page+':'+revision,e=>e?.type==='reservation',true);
  async function send(action:Action){
    if(lock.current||!navigator.onLine)return;
    lock.current=true;setBusy(true);setPending(action);setError('');setNotice('');
    try{
      checkAction(await post(root+'/'+encodeURIComponent(action.row.id)+'/'+action.type,action.body),
        {id:action.row.id,intentId:action.row.intentId,performerId:action.row.performerId,version:action.body.version,status:action.type==='select'?'selected':'cancelled',startsAt:action.body.startsAt,endsAt:action.body.endsAt});
      if(alive.current){setPending(null);setNotice(action.type==='select'?'Предложение времени сохранено. Брони нет.':'Отмена подтверждена.');await list.reload();}
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Результат не подтверждён');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  return <section className="card stack" aria-label="Согласование выездов">
    <h2>{side==='owner'?'Согласование времени с мастерами':'Запросы на плановые выезды'}</h2>
    <p className="note">Предварительные переговоры. Не являются заказом, оплатой или занятым слотом календаря.</p>
    {!online&&<p role="status">Нет сети</p>}
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    {pending&&!busy&&<div className="stack"><p className="note">Ответ не подтверждён. Повтор отправит тот же вариант и версию.</p><button className="btn" type="button" disabled={!online} onClick={()=>void send(pending)}>Повторить действие</button><button type="button" className="btn ghost small" onClick={()=>{setPending(null);void list.reload();}}>Проверить список без повтора</button></div>}
    <button className="btn ghost small" type="button" disabled={busy||!!pending} onClick={()=>void list.reload()}>Обновить переговоры</button>
    {list.loading&&<Loading/>}{list.error&&<p role="alert">{list.error}</p>}{list.data&&<div hidden={list.loading}>
      {!list.data.items.length&&<p className="empty">Нет переговоров на этой странице</p>}
      {list.data.items.map(row=><article key={userId+':'+side+':'+row.id+':'+row.version} className="card stack" style={{minWidth:0,overflowWrap:'anywhere'}}>
        <b>{SERVICES[row.service]?.name??row.service}</b><span>{names[row.status]}</span>
        <span>Желаемое: {fmt.format(new Date(row.requestedStartsAt))} — {fmt.format(new Date(row.requestedEndsAt))} МСК</span>
        <span>Предложение: {fmt.format(new Date(row.startsAt))} — {fmt.format(new Date(row.endsAt))} МСК</span>
        {row.status==='selected'&&<PlannedVisitScopePanel row={row} userId={userId} disabled={busy||!!pending||!online||list.loading}/>}
        <NegotiationActions row={row} busy={busy||!!pending||!online} onAction={a=>void send(a)}/>
      </article>)}
      <div className="row" style={{flexWrap:'wrap'}}><button className="btn ghost small" type="button" disabled={busy||!!pending||page===1} onClick={()=>setPage(x=>x-1)}>Назад</button><span>Страница {page}</span><button className="btn ghost small" type="button" disabled={busy||!!pending||page>=10000||!list.data.hasMore} onClick={()=>setPage(x=>x+1)}>Далее</button></div>
    </div>}
  </section>;
}
