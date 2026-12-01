import { useRef, useState } from 'react';
import { get, post, fmtTime } from '../api.ts';
import { usePrivateRead } from './privateRead20261124.ts';
import { decodeEntranceAck, decodeEntranceMine, decodeEntranceQueue, entranceStatusLabel,
  entranceStatuses, parseEntranceFields, directoryEntranceId, type EntranceStatus, type EntranceCursor, type EntranceReview } from '../stoEntranceCorrectionView.ts';

const sourceLabels:Record<string,string>={site_visit:'Личный осмотр',public_map:'Публичная карта',
  center_information:'Информация от СТО',other:'Другой источник',official_registry:'Официальный реестр',
  verified_document:'Проверенный документ'};
const msg=(e:unknown)=>e instanceof Error?e.message:'Не удалось выполнить действие';
const coord=(lat:number|null,lng:number|null)=>lat===null||lng===null?'Не указаны':lat+', '+lng;

function CoordinateFields({lat,lng,setLat,setLng,disabled}:{
  lat:string;lng:string;setLat:(s:string)=>void;setLng:(s:string)=>void;disabled:boolean;
}){
  return <div className="grid2">
    <label className="stack">Широта<input className="field" inputMode="decimal" maxLength={24} value={lat} disabled={disabled} onChange={e=>setLat(e.target.value)}/></label>
    <label className="stack">Долгота<input className="field" inputMode="decimal" maxLength={24} value={lng} disabled={disabled} onChange={e=>setLng(e.target.value)}/></label>
  </div>;
}
// Intended for the existing independent map's selected site card, never guests.
export function DirectoryEntranceReportPanel({siteId,userId}:{siteId:string;userId:string}){
  if(!directoryEntranceId(siteId)||!userId)return null;
  return <DirectoryEntranceCapability key={userId+':'+siteId} siteId={siteId} userId={userId}/>;
}
function DirectoryEntranceCapability({siteId,userId}:{siteId:string;userId:string}){
  const capability=usePrivateRead(async()=>{
    const result=await get<unknown>('/api/sto-directory/'+encodeURIComponent(siteId)+'/entrance-correction-capability');
    return !!result&&typeof result==='object'&&'id' in result&&result.id===siteId&&'enabled' in result&&result.enabled===true;
  },'directory-entrance-capability:'+userId+':'+siteId);
  return capability.data===true?<EntranceReportPanel centerId={siteId} userId={userId}/>:null;
}
export function EntranceReportPanel({centerId,userId}:{centerId:string;userId:string}){
  const [open,setOpen]=useState(false);
  return <section className="card stack">
    <button className="btn ghost" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'Скрыть форму':'Сообщить о неверном въезде'}
    </button>
    {open&&<ReportForm key={userId+':'+centerId} centerId={centerId} userId={userId}/>}
  </section>;
}
type Submission={requestId:string;proposal:{point:{lat:number;lng:number}|null;landmark:string|null;source:string;reference:string}};
function ReportForm({centerId,userId}:{centerId:string;userId:string}){
  const path=(directoryEntranceId(centerId)?'/api/sto-directory/':'/api/services/')+encodeURIComponent(centerId)+'/entrance-corrections';
  const history=usePrivateRead(async()=>decodeEntranceMine(await get<unknown>(path),centerId),
    'entrance:'+userId+':'+centerId);
  const [lat,setLat]=useState(''),[lng,setLng]=useState(''),[landmark,setLandmark]=useState('');
  const [source,setSource]=useState('site_visit'),[reference,setReference]=useState('');
  const [retry,setRetry]=useState<Submission|null>(null),[busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState(''),[error,setError]=useState('');
  const lock=useRef(false);
  const point=parseEntranceFields(lat,lng);
  const pending=history.data?.some(row=>row.status==='pending')===true;
  const valid=point!==undefined&&(!directoryEntranceId(centerId)||point===null||Math.abs(point.lat)<=85)&&(point!==null||landmark.trim().length>=3)&&
    (!landmark.trim()||landmark.trim().length>=3)&&reference.trim().length>=5;
  async function send(){
    if(lock.current||!history.data||(!retry&&(!valid||pending)))return;
    lock.current=true;setBusy(true);setError('');setFeedback('');
    try{
      const payload=retry??{requestId:crypto.randomUUID(),proposal:{point:point??null,
        landmark:landmark.trim()||null,source,reference:reference.trim()}};
      setRetry(payload);
      const ack=decodeEntranceAck(await post<unknown>(path,payload),centerId);
      if(!ack)throw Error('Ответ не подтверждён. Повторите ту же отправку.');
      setRetry(null);setLat('');setLng('');setLandmark('');setReference('');
      setFeedback('Предложение: '+entranceStatusLabel[ack.status]);await history.reload();
    }catch(e){setError(msg(e));}
    finally{lock.current=false;setBusy(false);}
  }
  const disabled=busy||!!retry||pending;
  return <div className="stack">
    <span className="note">Укажите координаты въезда либо ориентир и источник. Точка не изменится до проверки модератором. Не указывайте личные данные и маршрут машины.</span>
    <CoordinateFields {...{lat,lng,setLat,setLng,disabled}}/>
    <label className="stack">Ориентир<textarea className="field" maxLength={300} value={landmark} disabled={disabled} onChange={e=>setLandmark(e.target.value)}/></label>
    <label className="stack">Источник<select className="field" value={source} disabled={disabled} onChange={e=>setSource(e.target.value)}>
      {['site_visit','public_map','center_information','other'].map(s=><option key={s} value={s}>{sourceLabels[s]}</option>)}
    </select></label>
    <label className="stack">Пояснение или ссылка на источник<input className="field" maxLength={500} value={reference} disabled={disabled} onChange={e=>setReference(e.target.value)}/></label>
    {point===undefined&&<span className="note">Укажите обе корректные координаты или оставьте оба поля пустыми.</span>}
    {pending&&<span className="note">Предыдущее предложение ещё проверяется.</span>}
    {retry&&<span className="note">Повтор отправит тот же запрос без создания дубля. Чтобы изменить данные, сначала обновите историю.</span>}
    <button type="button" className="btn" disabled={busy||!history.data||(!retry&&(!valid||pending))} onClick={()=>void send()}>
      {busy?'Отправляем…':retry?'Повторить отправку':'Отправить на проверку'}
    </button>
    {error&&<div role="alert" className="note">{error}</div>}
    {feedback&&<div role="status" className="note">{feedback}</div>}
    <div className="between"><b>Мои предложения</b><button type="button" className="btn ghost small" disabled={busy||history.loading} onClick={()=>void history.reload()}>Обновить</button></div>
    {history.error?<div role="alert" className="note">{history.error}</div>:history.loading?<span className="note">Загрузка истории…</span>:
      history.data?.length?history.data.map(a=><div key={a.id} className="note">{fmtTime(a.createdAt)} · {entranceStatusLabel[a.status]}</div>):<span className="note">Предложений пока нет.</span>}
  </div>;
}

export function EntranceModerationCapabilityPanel({userId,onChanged}:{userId:string;onChanged:()=>void}){
  const capability=usePrivateRead(async()=>{
    const result=await get<unknown>('/api/admin/service-entrance-correction-capability');
    return !!result&&typeof result==='object'&&'enabled' in result&&result.enabled===true;
  },'entrance-staff-capability:'+userId);
  return capability.data===true?<EntranceModerationPanel key={userId} userId={userId} onChanged={onChanged}/>:null;
}
export function EntranceModerationPanel({userId,onChanged}:{userId:string;onChanged:()=>void}){
  const [open,setOpen]=useState(false);
  return <details className="card" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary><b>Исправления точек въезда</b></summary>
    {open&&<ModerationQueue key={userId} userId={userId} onChanged={onChanged}/>}
  </details>;
}
function ModerationQueue({userId,onChanged}:{userId:string;onChanged:()=>void}){
  const [status,setStatus]=useState<EntranceStatus>('pending');
  const [cursor,setCursor]=useState<EntranceCursor|null>(null);
  const q=new URLSearchParams({status});
  if(cursor){q.set('afterAt',cursor.createdAt);q.set('afterId',cursor.id);}
  const queue=usePrivateRead(async()=>decodeEntranceQueue(await get<unknown>('/api/admin/service-entrance-corrections?'+q),status),
    'entrance-queue:'+userId+':'+q);
  function filter(s:EntranceStatus){setCursor(null);setStatus(s);}
  return <div className="stack">
    <label className="stack">Состояние<select className="field" value={status} onChange={e=>filter(e.target.value as EntranceStatus)}>
      {entranceStatuses.map(s=><option key={s} value={s}>{entranceStatusLabel[s]}</option>)}</select></label>
    <button className="btn ghost small" type="button" disabled={queue.loading} onClick={()=>void queue.reload()}>Обновить очередь</button>
    {queue.error?<div role="alert" className="note">{queue.error}</div>:queue.loading?<div className="note">Загрузка…</div>:null}
    {queue.data?.items.length===0&&<div className="empty">В этой категории нет предложений.</div>}
    {queue.data?.items.map(row=><ReviewCard key={row.id} row={row} onChanged={()=>{void queue.reload();onChanged();}}/>)}
    {cursor&&<button className="btn ghost small" type="button" onClick={()=>setCursor(null)}>Первая страница</button>}
    {queue.data?.next&&<button className="btn ghost small" type="button" onClick={()=>setCursor(queue.data!.next)}>Следующая страница</button>}
  </div>;
}
function ReviewCard({row,onChanged}:{row:EntranceReview;onChanged:()=>void}){
  const [action,setAction]=useState<'approve'|'reject'>('reject');
  const [lat,setLat]=useState(row.proposal.point?String(row.proposal.point.lat):'');
  const [lng,setLng]=useState(row.proposal.point?String(row.proposal.point.lng):'');
  const [source,setSource]=useState('site_visit'),[reference,setReference]=useState(''),[note,setNote]=useState('');
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  const point=parseEntranceFields(lat,lng);
  const valid=note.trim().length>=10&&(action==='reject'||(!!point&&(!directoryEntranceId(row.centerId)||Math.abs(point.lat)<=85)&&reference.trim().length>=8&&
    reference.trim()!==row.proposal.reference&&confirmed));
  async function decide(){
    if(lock.current||!valid||row.status!=='pending')return;
    lock.current=true;setBusy(true);setError('');
    try{
      const body=action==='reject'?{decision:action,note:note.trim()}:
        {decision:action,point,source,reference:reference.trim(),note:note.trim(),confirmed:true};
      const ack=decodeEntranceAck(await post<unknown>('/api/admin/service-entrance-corrections/'+row.id+'/decision',body),row.centerId);
      if(!ack||ack.id!==row.id||!(action==='approve'?['approved','stale'].includes(ack.status):ack.status==='rejected'))
        throw Error('Решение не подтверждено. Обновите очередь перед повтором.');
      onChanged();
    }catch(e){setError(msg(e));}
    finally{lock.current=false;setBusy(false);}
  }
  return <div className="card stack">
    <b>{row.centerName}</b>
    <span className="note">{directoryEntranceId(row.centerId)?'Сторонняя организация':'Партнёрская СТО'}</span>
    <span className="note">{fmtTime(row.createdAt)} · {entranceStatusLabel[row.status]}</span>
    <div>Исходный адрес: {row.base.address}</div>
    <div>Исходная точка: {coord(row.base.lat,row.base.lng)}</div>
    <div>Предложение: {row.proposal.point?coord(row.proposal.point.lat,row.proposal.point.lng):'Только ориентир'}</div>
    {row.proposal.landmark&&<div>Ориентир: {row.proposal.landmark}</div>}
    <span className="note">Источник: {sourceLabels[row.proposal.source]} · {row.proposal.reference}</span>
    {row.decision?<div className="stack"><b>Решение: {entranceStatusLabel[row.status]}</b>
      {row.decision.point&&<span>Проверенная точка: {coord(row.decision.point.lat,row.decision.point.lng)}</span>}
      <span>{row.decision.note}</span>{row.decision.reference&&<span className="note">{sourceLabels[row.decision.source??'']} · {row.decision.reference}</span>}
    </div>:<>
      <label className="stack">Решение<select className="field" disabled={busy} value={action} onChange={e=>{setAction(e.target.value as typeof action);setConfirmed(false);}}>
        <option value="reject">Отклонить</option><option value="approve">Подтвердить исправление</option></select></label>
      {action==='approve'&&<>
        <CoordinateFields {...{lat,lng,setLat:s=>{setLat(s);setConfirmed(false);},setLng:s=>{setLng(s);setConfirmed(false);},disabled:busy}}/>
        <label className="stack">Независимый источник<select className="field" value={source} disabled={busy} onChange={e=>{setSource(e.target.value);setConfirmed(false);}}>
          {['site_visit','official_registry','verified_document'].map(s=><option key={s} value={s}>{sourceLabels[s]}</option>)}</select></label>
        <label className="stack">Документ / основание проверки<input className="field" maxLength={500} value={reference} disabled={busy} onChange={e=>{setReference(e.target.value);setConfirmed(false);}}/></label>
        <label className="row"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Я независимо проверил фактический въезд и координаты.</label>
        <span className="note">{directoryEntranceId(row.centerId)?'Исправляется только ранее опубликованная серая точка; статус партнёра не меняется.':'Согласие на публикацию публичной точки потребуется заново.'}</span>
      </>}
      <label className="stack">Причина решения<textarea className="field" maxLength={500} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
      <button className="btn" type="button" disabled={busy||!valid} onClick={()=>void decide()}>{busy?'Сохраняем…':'Записать решение'}</button>
      {error&&<div className="note" role="alert">{error}</div>}
    </>}
  </div>;
}
