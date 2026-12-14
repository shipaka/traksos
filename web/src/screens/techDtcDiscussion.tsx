import {useEffect,useRef,useState,type FormEvent} from 'react';
import {post,ApiError} from '../api.ts';

type Scope={audience:'driver'|'master';recordId:string;revision:string;code:string;associationId:string;vehicle:{
 kind:'truck'|'trailer'|'component';make:string;model:string;year:number;variant:string;generation?:string;system?:string}};
type Offer={scope:Scope;canSubmit:boolean;canReport:boolean};
type Comment={id:string;body:string};
type Identity=Pick<Scope,'audience'|'recordId'|'revision'|'code'>&{associationIds:readonly string[]};

// No offer means no UI and no request. The server may expose the offer only
// after it resolves an exact, published, permitted model/year/variant scope.
export function discussionForCard(value:unknown,card:Identity):Offer|null{
 if(!value||typeof value!=='object')return null;
 const raw=value as Partial<Offer>,s=raw.scope,v=s?.vehicle;
 if(!s||!v||typeof raw.canSubmit!=='boolean'||s.audience!==card.audience||s.recordId!==card.recordId||
    s.revision!==card.revision||s.code!==card.code||typeof s.associationId!=='string'||!card.associationIds.includes(s.associationId)||
    !['truck','trailer','component'].includes(v.kind)||!Number.isInteger(v.year)||v.year<1900||v.year>2100||
    [v.make,v.model,v.variant].some(t=>typeof t!=='string'||!t.trim()))return null;
 return {canSubmit:raw.canSubmit,canReport:raw.canReport===true,scope:s};
}

const base='/api/techbase/dtc-discussion';
export function Discussion({offer}:{offer:Offer}){
 const [{phase,items},setReading]=useState<{phase:'idle'|'loading'|'ready'|'error';items:Comment[]}>({phase:'idle',items:[]});
 const [message,setMessage]=useState('');
 const [status,setStatus]=useState<'idle'|'sending'|'sent'|'error'>('idle');
 const [error,setError]=useState('');
 const alive=useRef(true),reading=useRef(false),sending=useRef(false);
 const receipt=useRef<{text:string;id:string}|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 async function read(){
  if(reading.current)return;
  reading.current=true;setReading({phase:'loading',items:[]});
  try{
   const data=await post<{items:Comment[]}>(base+'/read',{scope:offer.scope});
   if(!Array.isArray(data?.items)||data.items.some(x=>!x||typeof x.body!=='string'||typeof x.id!=='string'))throw Error('discussion response');
   if(alive.current)setReading({phase:'ready',items:data.items});
  }catch{if(alive.current)setReading({phase:'error',items:[]});}
  finally{reading.current=false;}
 }
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const body=message.trim();
  if(!offer.canSubmit||sending.current||[...body].length<20||[...body].length>800)return;
  const id=receipt.current?.text===body?receipt.current.id:globalThis.crypto?.randomUUID?.();
  if(!id){setError('Не удалось подготовить безопасную отправку. Текст сохранён в поле.');setStatus('error');return;}
  receipt.current={text:body,id};sending.current=true;setStatus('sending');setError('');
  try{
   const r=await post<{receipt:string}>(base+'/submit',{scope:offer.scope,body,requestId:id});
   if(r?.receipt!=='received')throw Error('discussion receipt');
   if(alive.current){receipt.current=null;setMessage('');setStatus('sent');}
  }catch(e){
   if(alive.current){
    setError(e instanceof ApiError&&e.status===429
      ? 'Лимит новых комментариев за час исчерпан. Текст остался в поле.'
      : e instanceof ApiError&&e.status===400
        ? 'Проверьте длину и уберите личные данные и ссылки. Текст остался в поле.'
        : 'Не удалось подтвердить отправку. Можно повторить с тем же текстом без дубля.');
    setStatus('error');
   }
  }finally{sending.current=false;}
 }
 return <details onToggle={e=>{if(e.currentTarget.open&&phase==='idle')void read();}}>
  <summary>Опыт мастеров</summary>
  <div className="stack">
   <p className="note">Комментарии специалистов, не проверенная инструкция по ремонту.</p>
   {phase==='loading'&&<p role="status">Загружаем комментарии…</p>}
   {phase==='error'&&<p role="alert">Не удалось загрузить комментарии. <button className="btn ghost small" onClick={()=>void read()}>Повторить загрузку</button></p>}
   {phase==='ready'&&(items.length?<ul>{items.map(item=><li key={item.id} style={{overflowWrap:'anywhere'}}><span>{item.body}</span>{offer.canReport&&/^[1-9]\d{0,18}$/.test(item.id)&&<ReportComment scope={offer.scope} id={item.id}/>}</li>)}</ul>:<p>Одобренных комментариев пока нет.</p>)}
   {offer.canSubmit&&phase==='ready'&&<form className="stack" onSubmit={send}>
    <label className="stack">Что помогло в этом случае?
     <textarea className="field" rows={3} minLength={20} maxLength={800} required readOnly={status==='sending'} value={message}
      onChange={e=>{setMessage(e.target.value);if(status!=='idle')setStatus('idle');setError('');}}/>
    </label>
    <p className="note">20–800 символов. Без контактов, VIN и номеров машин. Перед публикацией комментарий проверит модератор.</p>
    <button className="btn ghost" type="submit" disabled={status==='sending'||message.trim().length<20}>{status==='sending'?'Отправляем…':'Отправить на проверку'}</button>
    {status==='sent'&&<p role="status">Комментарий принят на проверку. Он ещё не опубликован.</p>}
    {error&&<p role="alert">{error}</p>}
   </form>}
  </div>
 </details>;
}

const reportReasons=[
 ['incorrect','В комментарии ошибка'],['unsafe','Опасный совет'],['spam','Спам или реклама'],['private_data','Личные данные'],
] as const;
type ReportReason=(typeof reportReasons)[number][0];

function ReportComment({scope,id}:{scope:Scope;id:string}){
 const [reason,setReason]=useState<ReportReason|''>('');
 const [status,setStatus]=useState<'idle'|'sending'|'sent'|'error'>('idle');
 const [error,setError]=useState('');
 const pending=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(pending.current||status==='sent'||!reportReasons.some(([value])=>value===reason))return;
  pending.current=true;setStatus('sending');setError('');
  try{
   const r=await post<{receipt:string}>(base+'/'+encodeURIComponent(id)+'/report',{scope,reason});
   if(r?.receipt!=='received')throw Error('report receipt');
   if(alive.current)setStatus('sent');
  }catch(e){
   if(alive.current){
    setError(e instanceof ApiError&&e.status===429?'Лимит жалоб за час исчерпан. Причина сохранена.'
     :e instanceof ApiError&&[401,403,404].includes(e.status)?'Комментарий или доступ изменился. Откройте карточку заново.'
     :'Не удалось подтвердить жалобу. Можно повторить с той же причиной.');
    setStatus('error');
   }
  }finally{pending.current=false;}
 }
 return <details>
  <summary>Пожаловаться</summary>
  {status==='sent'?<p role="status">Жалоба передана модератору.</p>:<form className="stack" onSubmit={submit}>
   <label className="stack">Причина жалобы
    <select className="field" required value={reason} disabled={status==='sending'} onChange={event=>{
     const selected=reportReasons.find(([value])=>value===event.target.value);
     setReason(selected?.[0]??'');setError('');setStatus('idle');
    }}>
     <option value="">Выберите причину</option>
     {reportReasons.map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select>
   </label>
   <button type="submit" className="btn ghost small" disabled={!reason||status==='sending'}>{status==='sending'?'Отправляем жалобу…':'Отправить жалобу'}</button>
   {error&&<p role="alert">{error}</p>}
  </form>}
 </details>;
}
