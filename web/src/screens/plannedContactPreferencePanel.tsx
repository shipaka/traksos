import { useEffect, useRef, useState } from 'react';
import { api, ApiError, getToken } from '../api.ts';
import { Field } from '../ui.tsx';

type WindowValue = {startUtc:string;endUtc:string;timeZone:string};
type Advice = {kind:'urgent'|'none'|'expired';advisoryOnly:true}
  | {kind:'upcoming'|'within';advisoryOnly:true;window:WindowValue};
type Snapshot = {revision:number;editable:boolean;advice:Advice};
type Change = {expectedRevision:number;requestId:string;window:null|{start:string;end:string;timeZone:string}};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const blank=()=>({start:'',end:'',startOffset:'+03:00',endOffset:'+03:00',zone:'Europe/Moscow'});
const minute=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const offset=/^[+-]\d{2}:\d{2}$/;
function validSnapshot(v:unknown): v is Snapshot {
  if(!v||typeof v!=='object')return false;
  const x=v as Snapshot, a=x.advice;
  if(!Number.isSafeInteger(x.revision)||x.revision<0||typeof x.editable!=='boolean'||!a||a.advisoryOnly!==true)return false;
  if(a.kind==='urgent'||a.kind==='none'||a.kind==='expired')return true;
  if(a.kind!=='upcoming'&&a.kind!=='within')return false;
  const w=a.window;
  if(!w||typeof w.timeZone!=='string'||typeof w.startUtc!=='string'||typeof w.endUtc!=='string')return false;
  const start=Date.parse(w.startUtc),end=Date.parse(w.endUtc);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)return false;
  try {new Intl.DateTimeFormat('ru-RU',{timeZone:w.timeZone});return true;}catch{return false;}
}
function requestId(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}
function display(w:WindowValue){
  const fmt=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:w.timeZone});
  return fmt.format(new Date(w.startUtc))+' — '+fmt.format(new Date(w.endUtc))+' ('+w.timeZone+')';
}

/** Mount only in the real nonurgent intent card after a server-side rollout.
 * No emergency order or global navigation integration. */
export function PlannedContactPreferencePanel(props:{enabled:boolean;intentId:string;accountId:string}){
  if(props.enabled!==true||!uuid.test(props.intentId)||!uuid.test(props.accountId)||!getToken())return null;
  return <ContactPanel key={props.accountId+':'+props.intentId} intentId={props.intentId}/>;
}
function ContactPanel({intentId}:{intentId:string}){
  const token=useRef(getToken());
  const generation=useRef(0);
  const busyRef=useRef(false);
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [draft,setDraft]=useState(blank);
  const [pending,setPending]=useState<Change|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [open,setOpen]=useState(false);
  const path='/api/planned-intents/'+intentId+'/contact-preference';
  const current=(g:number)=>generation.current===g&&token.current!==null&&getToken()===token.current&&!document.hidden;
  function invalidate(){
    generation.current++;busyRef.current=false;setBusy(false);setSnapshot(null);setDraft(blank());setPending(null);setMessage('');
  }
  async function load(){
    if(busyRef.current||!token.current||getToken()!==token.current||document.hidden)return;
    const g=++generation.current;busyRef.current=true;setBusy(true);setSnapshot(null);
    try{
      const data=await api<unknown>('GET',path);
      if(!validSnapshot(data))throw new Error('invalid response');
      if(current(g))setSnapshot(data);
    }catch{if(current(g))setMessage('Не удалось получить подтверждённое время связи. Обновите данные.');}
    finally{if(current(g)){busyRef.current=false;setBusy(false);}}
  }
  useEffect(()=>{
    function visibility(){invalidate();if(!document.hidden&&open)void load();}
    function auth(){invalidate();}
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    if(open)void load();
    return ()=>{
      generation.current++;busyRef.current=false;
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('traksos-auth-external-change',auth);
      window.removeEventListener('traksos-auth-expired',auth);
    };
  },[open,intentId]);
  async function send(change:Change){
    if(busyRef.current||!token.current||getToken()!==token.current||document.hidden)return;
    const g=++generation.current;busyRef.current=true;setBusy(true);setPending(change);setMessage('');
    try{
      const ack=await api<{appliedRevision?:number;revision?:number;replay?:boolean}>('PUT',path,change);
      if(!ack||ack.appliedRevision!==change.expectedRevision+1||!Number.isSafeInteger(ack.revision)||ack.revision!<ack.appliedRevision||typeof ack.replay!=='boolean')throw new Error('invalid acknowledgement');
      if(!current(g))return;
      setPending(null);setDraft(blank());setSnapshot(null);
      setMessage('Изменение подтверждено сервером.');
      const data=await api<unknown>('GET',path);
      if(!validSnapshot(data)||data.revision<ack.appliedRevision)throw new Error('invalid current state');
      if(current(g))setSnapshot(data);
    }catch(e){
      if(!current(g))return;
      // A transport failure may hide a successful write. Retain the exact
      // request while mounted, never silently send a new one.
      setSnapshot(null);
      if(e instanceof ApiError&&[400,403,404,409].includes(e.status)){
        setPending(null);setMessage('Изменение не подтверждено. Обновите данные перед повтором.');
      }else setMessage('Не удалось подтвердить актуальное состояние. Повторите проверку или тот же запрос.');
    }finally{if(current(g)){busyRef.current=false;setBusy(false);}}
  }
  function save(clear:boolean){
    if(!snapshot?.editable||pending||busyRef.current)return;
    if(!clear&&(!minute.test(draft.start)||!minute.test(draft.end)||!offset.test(draft.startOffset)||!offset.test(draft.endOffset)||!draft.zone.trim())){
      setMessage('Укажите начало, конец, часовой пояс и смещения UTC.');return;
    }
    try{void send({expectedRevision:snapshot.revision,requestId:requestId(),window:clear?null:{
      start:draft.start+draft.startOffset,end:draft.end+draft.endOffset,timeZone:draft.zone.trim(),
    }});}catch{setMessage('Не удалось создать безопасный ключ запроса. Обновите приложение.');}
  }
  if(getToken()!==token.current)return null;
  return <section>
    <button className="btn ghost" aria-expanded={open} onClick={()=>{invalidate();setOpen(!open);}}>Удобное время связи</button>
    {open&&<>
      <p>Пожелание по связи, не запись на выезд. При необходимости связаться можно в любое время.</p>
      {snapshot&&<p>{snapshot.advice.kind==='upcoming'||snapshot.advice.kind==='within'?display(snapshot.advice.window):snapshot.advice.kind==='expired'?'Интервал истёк':'Предпочтение не задано'}</p>}
      {snapshot?.editable&&snapshot.advice.kind!=='urgent'&&!pending&&<>
        <Field label="Начало"><input type="datetime-local" step="60" value={draft.start} disabled={busy} onChange={e=>setDraft({...draft,start:e.target.value})}/></Field>
        <Field label="Конец"><input type="datetime-local" step="60" value={draft.end} disabled={busy} onChange={e=>setDraft({...draft,end:e.target.value})}/></Field>
        <Field label="Часовой пояс" hint="Например, Europe/Moscow"><input value={draft.zone} maxLength={100} disabled={busy} onChange={e=>setDraft({...draft,zone:e.target.value})}/></Field>
        <Field label="Смещение UTC в начале"><input value={draft.startOffset} maxLength={6} disabled={busy} onChange={e=>setDraft({...draft,startOffset:e.target.value})}/></Field>
        <Field label="Смещение UTC в конце" hint="Для Москвы +03:00; при смене сезонного времени смещения могут различаться"><input value={draft.endOffset} maxLength={6} disabled={busy} onChange={e=>setDraft({...draft,endOffset:e.target.value})}/></Field>
        <button className="btn" disabled={busy} onClick={()=>save(false)}>Сохранить</button>
        {snapshot.advice.kind!=='none'&&<button className="btn ghost" disabled={busy} onClick={()=>save(true)}>Убрать предпочтение</button>}
      </>}
      {snapshot&&!snapshot.editable&&<p>Изменение пока недоступно.</p>}
      {pending&&<button className="btn ghost" disabled={busy} onClick={()=>void send(pending)}>Повторить тот же запрос</button>}
      <button className="btn ghost" disabled={busy} onClick={()=>{setPending(null);setDraft(blank());setMessage('');void load();}}>Обновить данные</button>
      {busy&&<p role="status">Связь с сервером…</p>}
      {message&&<p role="status">{message}</p>}
    </>}
  </section>;
}
