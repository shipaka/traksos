import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, getToken } from '../api.ts';
import { Field } from '../ui.tsx';
import { usePrivateRead } from './privateRead20261124.ts';
import { defectTransport as transport, prepareDefectPhoto } from './fleetDefectSheetTransport.ts';
import { formFrom, observationFrom, makeWrite, sheetRoot, localDateTime, outcomeLabels, statusLabels,
  uncertainWrite, type FormObservation, type Outcome, type Revision, type WriteRequest,
  type MutationResult, type PhotoMeta } from './fleetDefectSheetModel.ts';

const message=(e:unknown)=>e instanceof Error?e.message:'Не удалось выполнить операцию';
import { defectSheetDate as date, defectMileageError, defectDraftChanged, defectReceiptMatches } from './fleetDefectSheetPresentation20261209.ts';
const authEvents=['traksos-auth-external-change','traksos-auth-expired'];
const newId=()=>globalThis.crypto.randomUUID();

// Do not mount this entry in an existing cabinet until the backend advertises
// a verified capability from live ACL #345 and privacy acceptance is complete.
export function FleetDefectSheetPanel({vehicleId,accountId,enabled=false}:{
  vehicleId:string;accountId:string;enabled?:boolean;
}){
  if(!enabled)return null;
  return <ScopedPanel key={accountId+':'+vehicleId} vehicleId={vehicleId}/>;
}
function ScopedPanel({vehicleId}:{vehicleId:string}){
  const [token]=useState(getToken);
  const [revoked,setRevoked]=useState(false);
  useLayoutEffect(()=>{
    const invalidate=()=>setRevoked(true);
    for(const event of authEvents)window.addEventListener(event,invalidate);
    return()=>{for(const event of authEvents)window.removeEventListener(event,invalidate)};
  },[]);
  if(revoked||!token||token!==getToken())return null;
  return <Workspace vehicleId={vehicleId} token={token}/>;
}
function Workspace({vehicleId,token}:{vehicleId:string;token:string}){
  const [after,setAfter]=useState<string|null>(null);
  const [previousPages,setPreviousPages]=useState<(string|null)[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [creating,setCreating]=useState(false);
  const sheets=usePrivateRead(()=>transport.list(vehicleId,after),vehicleId+':'+(after??'first'));
  return <section className="card stack" aria-label="Дефектные ведомости">
    <h2>Дефектные ведомости</h2>
    <p className="note">Результаты осмотра и рекомендации. Не заменяет обязательный контроль пригодности ТС и не создаёт платную заявку.</p>
    {sheets.loading?<p role="status">Загружаем ведомости…</p>:sheets.error?
      <div role="alert" className="stack"><p>{sheets.error}</p>
        <button type="button" className="btn ghost" onClick={()=>void sheets.reload()}>Повторить загрузку</button></div>:
      sheets.data&&<>
        {sheets.data.items.length===0&&<p>На этой странице нет ведомостей.</p>}
        {sheets.data.items.map(s=><button type="button" className="btn ghost" key={s.id}
          aria-pressed={selected===s.id} disabled={creating||!!selected} onClick={()=>setSelected(s.id)}>
          {date(s.observed_at)} · {statusLabels[s.status]} · редакция {s.revision}
        </button>)}
        {!selected&&!creating&&<div className="row">
          {after&&<button type="button" className="btn ghost" onClick={()=>{setAfter(null);setPreviousPages([])}}>К первой странице</button>}
          {previousPages.length>0&&<button type="button" className="btn ghost" onClick={()=>{setAfter(previousPages[previousPages.length-1]);setPreviousPages(p=>p.slice(0,-1))}}>Предыдущая страница</button>}
          {sheets.data.nextAfter&&<button type="button" className="btn ghost"
            onClick={()=>{setPreviousPages(p=>[...p,after]);setAfter(sheets.data!.nextAfter)}}>Следующая страница</button>}
          <button type="button" className="btn" onClick={()=>setCreating(true)}>Новый осмотр</button>
        </div>}
      </>}
    {creating&&<Editor key="new" vehicleId={vehicleId} token={token} close={()=>setCreating(false)}
      saved={r=>{setCreating(false);setSelected(r.sheetId);setAfter(null);setPreviousPages([]);void sheets.reload()}}/>}
    {selected&&<Sheet key={selected} vehicleId={vehicleId} sheetId={selected} token={token}
      close={()=>setSelected(null)} changed={()=>void sheets.reload()}/>}
  </section>;
}
function Sheet({vehicleId,sheetId,token,close,changed}:{
  vehicleId:string;sheetId:string;token:string;close:()=>void;changed:()=>void;
}){
  const [before,setBefore]=useState<number|null>(null);
  const [edit,setEdit]=useState<'revise'|'confirm'|null>(null);
  const history=usePrivateRead(()=>transport.history(vehicleId,sheetId,before),
    sheetId+':'+(before??'latest'));
  const current=before===null&&history.data?.items[0]?.revision===history.data?.latestRevision?
    history.data?.items[0]:undefined;
  const onSaved=()=>{setEdit(null);setBefore(null);void history.reload();changed()};
  return <div className="card stack">
    <h3>История осмотра</h3>
    {!edit&&<button type="button" className="btn ghost" onClick={close}>К списку ведомостей</button>}
    {history.loading?<p role="status">Загружаем историю…</p>:history.error?
      <div role="alert"><p>{history.error}</p><button className="btn ghost" type="button"
        onClick={()=>void history.reload()}>Повторить</button></div>:
      history.data&&<>
        {history.data.items.length===0&&<p>{before===null?'История осмотра не получена.':'Более ранних редакций нет на этой странице.'}</p>}
        {before===null&&!current&&<div role="alert" className="stack"><p>Последняя редакция не получена. Изменения и подтверждение недоступны до сверки.</p><button type="button" className="btn ghost" onClick={()=>void history.reload()}>Перечитать актуальную редакцию</button></div>}
        {history.data.items.map(item=><details key={item.revision} className="card stack" open={item===current}>
          <summary>Редакция {item.revision} · {statusLabels[item.status]} · {date(item.changedAt)}</summary>
          <RevisionView vehicleId={vehicleId} item={item} token={token}/>
        </details>)}
        {!edit&&<div className="row">
          {before!==null&&<button type="button" className="btn ghost" onClick={()=>setBefore(null)}>К актуальной редакции</button>}
          {history.data.nextBefore!==null&&<button type="button" className="btn ghost"
            onClick={()=>setBefore(history.data!.nextBefore)}>Ранние редакции</button>}
          {current&&<button type="button" className="btn" onClick={()=>setEdit('revise')}>Создать редакцию</button>}
          {current?.status==='draft'&&current.observation.outcome!=='incomplete'&&
            <button type="button" className="btn ghost" onClick={()=>setEdit('confirm')}>Подтвердить осмотр</button>}
        </div>}
      </>}
    {edit&&current&&<Editor key={current.revision+':'+edit} vehicleId={vehicleId} token={token}
      previous={current} confirmationOnly={edit==='confirm'} close={()=>setEdit(null)} saved={onSaved}/>}
  </div>;
}
function RevisionView({vehicleId,item,token}:{vehicleId:string;item:Revision;token:string}){
  const o=item.observation;
  return <div className="stack">
    <p>{outcomeLabels[o.outcome]} · {date(o.observedAt)}</p>
    <p>Пробег: {o.odometerKm===undefined?'Не указан':o.odometerKm.toLocaleString('ru-RU')+' км'}</p>
    <p className="note">Автор осмотра: имя недоступно · Автор редакции: имя недоступно</p>
    {o.note&&<p>{o.note}</p>}
    {o.defects.map(d=><article key={d.id} className="card stack">
      <b>{d.component}</b><p>{d.description}</p>
      {d.recommendedWork&&<p>Рекомендации: {d.recommendedWork}</p>}
      {d.photoIds.map(id=><PrivatePhoto key={id} vehicleId={vehicleId} sheetId={item.sheetId} photoId={id} token={token}/>)}
    </article>)}
    {item.confirmation&&<p>Подтверждение: имя автора недоступно · {date(item.confirmation.at)} · {item.confirmation.note}</p>}
  </div>;
}
function PrivatePhoto({vehicleId,sheetId,photoId,token}:{
  vehicleId:string;sheetId:string;photoId:string;token:string;
}){
  const [show,setShow]=useState(false),[src,setSrc]=useState(''),[error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    setSrc('');setError('');
    if(!show||getToken()!==token)return;
    const abort=new AbortController();let url='';
    transport.image(vehicleId,sheetId,photoId,abort.signal).then(result=>{
      if(abort.signal.aborted||getToken()!==token){URL.revokeObjectURL(result);return}
      url=result;setSrc(result);
    }).catch(e=>{if(!abort.signal.aborted&&getToken()===token)setError(message(e))});
    return()=>{abort.abort();if(url)URL.revokeObjectURL(url)};
  },[show,vehicleId,sheetId,photoId,token,attempt]);
  return <div className="stack">
    <button className="btn ghost small" type="button" onClick={()=>setShow(!show)}>{show?'Скрыть фото':'Открыть фото'}</button>
    {show&&(error?<div className="stack"><p role="alert">{error}</p><button type="button" className="btn ghost small" onClick={()=>{setError('');setSrc('');setAttempt(v=>v+1)}}>Повторить загрузку фото</button></div>:
      src?<img src={src} alt="Фото дефекта" onError={()=>setError('Фото не удалось открыть.')} style={{width:'100%',maxWidth:420,height:'auto'}}/>:
      <p role="status">Загружаем фото…</p>)}
  </div>;
}
function Editor({vehicleId,token,previous,confirmationOnly=false,close,saved}:{
  vehicleId:string;token:string;previous?:Revision;confirmationOnly?:boolean;close:()=>void;saved:(r:Revision)=>void;
}){
  const [form,setForm]=useState<FormObservation>(()=>previous?formFrom(previous.observation):
    {observedLocal:localDateTime(new Date().toISOString()),odometer:'',outcome:'incomplete',defects:[],note:''});
  const initialForm=useRef(form);
  const [note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const mileageError=defectMileageError(form.odometer);
  const [pending,setPending]=useState<WriteRequest|null>(null);
  const [photos,setPhotos]=useState<PhotoMeta[]>([]);
  const [photoError,setPhotoError]=useState('');
  const photoReadSequence=useRef(0);
  const [photoReading,setPhotoReading]=useState(false);
  const [conflicted,setConflicted]=useState(false);
  const active=useRef(true),lock=useRef(false);
  useLayoutEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
  const live=()=>active.current&&getToken()===token;
  const canUpload=!!previous&&previous.status==='draft'&&!confirmationOnly;
  const root=sheetRoot(vehicleId)+(previous?'/'+encodeURIComponent(previous.sheetId):'');
  async function loadPhotos(){
    if(!canUpload||!previous||!live())return;
    const sequence=++photoReadSequence.current;
    setPhotoReading(true);
    try{
      const data=await transport.photos(vehicleId,previous.sheetId);
      if(!live()||sequence!==photoReadSequence.current)return;
      if(data.latestRevision!==previous.revision){setPhotos([]);setConflicted(true);setError('Редакция изменилась. Закройте форму и обновите историю.');return}
      setPhotos(data.items);setPhotoError('');
    }catch(e){if(live()&&sequence===photoReadSequence.current){setPhotos([]);setPhotoError(message(e))}}
    finally{if(live()&&sequence===photoReadSequence.current)setPhotoReading(false)}
  }
  useEffect(()=>{void loadPhotos()},[]);
  async function send(request:WriteRequest){
    if(lock.current||!live())return;
    lock.current=true;setBusy(true);setPending(request);setError('');
    try{
      const result:MutationResult=await transport.write(request);
      if(!live())return;
      if(!defectReceiptMatches(result,vehicleId,previous,confirmationOnly,request)){
        setError('Сервер не подтвердил ожидаемую редакцию ведомости. Повторите только тот же запрос для безопасной сверки.');
        return;
      }
      setPending(null);saved(result.item);
    }catch(e){
      if(!live())return;
      setError(message(e));
      const status=e instanceof ApiError?e.status:undefined;
      if(!uncertainWrite(status)){
        setPending(null);
        if(status===409||status===403||status===404)setConflicted(true);
      }
    }finally{lock.current=false;if(live())setBusy(false)}
  }
  function submit(){
    if(lock.current||pending||conflicted||!live()||(!confirmationOnly&&mileageError))return;
    try{
      const fields=confirmationOnly?{expectedRevision:previous!.revision,note:note.trim()}:
        {observation:observationFrom(form),...(previous?{expectedRevision:previous.revision}:{})};
      if(confirmationOnly&&!note.trim())throw new Error('Укажите основание подтверждения');
      void send(makeWrite(confirmationOnly||!previous?'POST':'PUT',
        confirmationOnly?root+'/confirm':root,newId(),fields));
    }catch(e){setError(message(e))}
  }
  async function upload(file:File|undefined,defectId:string){
    if(!file||!previous||!canUpload||lock.current||pending||conflicted||!live())return;
    lock.current=true;setBusy(true);setPhotoError('');
    try{
      const dataUrl=await prepareDefectPhoto(file);
      if(!live())return;
      const result=await transport.upload(vehicleId,previous.sheetId,previous.revision,dataUrl);
      if(!live())return;
      setForm(f=>({...f,defects:f.defects.map(d=>d.id===defectId?
        {...d,photoIds:[...new Set([...d.photoIds,result.id])]}:d)}));
      await loadPhotos();
    }catch(e){if(live()){setPhotoError(message(e));if(e instanceof ApiError&&[403,404,409].includes(e.status))setConflicted(true)}}
    finally{lock.current=false;if(live())setBusy(false)}
  }
  const disabled=busy||!!pending||conflicted;
  const patch=(id:string,fields:Partial<FormObservation['defects'][number]>)=>setForm(f=>({...f,
    defects:f.defects.map(d=>d.id===id?{...d,...fields}:d)}));
  return <form className="card stack" onSubmit={e=>{e.preventDefault();submit()}}>
    <h3>{confirmationOnly?'Подтверждение осмотра':previous?'Новая редакция':'Новый осмотр'}</h3>
    <fieldset disabled={disabled} className="stack" style={{border:0,padding:0,minWidth:0}}>
      {confirmationOnly&&previous?<><div className="card stack">
        <b>Подтверждаемая редакция {previous.revision}</b>
        <span>{outcomeLabels[previous.observation.outcome]} · {date(previous.observation.observedAt)}</span>
        <span>Пробег: {previous.observation.odometerKm===undefined?'Не указан':previous.observation.odometerKm.toLocaleString('ru-RU')+' км'} · Дефектов: {previous.observation.defects.length}</span>
        {previous.observation.defects.map(d=><span key={d.id}>{d.component}: {d.description}</span>)}
        <span className="note">Подтверждение фиксирует результаты осмотра, а не пригодность транспорта к эксплуатации.</span>
      </div><Field label="Основание подтверждения">
        <textarea className="field" maxLength={2000} required value={note} onChange={e=>setNote(e.target.value)}/>
      </Field></>:<>
        <Field label="Дата и время (местное время)"><input className="field" type="datetime-local" required
          value={form.observedLocal} onChange={e=>setForm({...form,observedLocal:e.target.value})}/></Field>
        <Field label="Пробег, км (если известен)"><input className="field" inputMode="numeric" value={form.odometer}
          aria-invalid={!!mileageError} aria-describedby={mileageError?'defect-mileage-error':undefined}
          onChange={e=>setForm({...form,odometer:e.target.value})}/>{mileageError&&<span id="defect-mileage-error" role="alert" className="note">{mileageError}</span>}</Field>
        <Field label="Результат осмотра"><select className="field" value={form.outcome}
          onChange={e=>{const outcome=e.target.value as Outcome;
            if(outcome==='no_defects_observed'&&form.defects.length){
              if(!window.confirm('Убрать все перечисленные дефекты из новой редакции? Предыдущие сохранённые редакции останутся без изменений.'))return;
              setForm({...form,outcome,defects:[]});return;
            }
            setForm({...form,outcome});
          }}>
          {Object.entries(outcomeLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
        </select></Field>
        {form.defects.map(d=><article className="card stack" key={d.id}>
          <Field label="Компонент"><input className="field" required maxLength={160} value={d.component}
            onChange={e=>patch(d.id,{component:e.target.value})}/></Field>
          <Field label="Обнаруженная неисправность"><textarea className="field" required maxLength={2000}
            value={d.description} onChange={e=>patch(d.id,{description:e.target.value})}/></Field>
          <Field label="Рекомендованные работы"><textarea className="field" maxLength={2000}
            value={d.recommendedWork??''} onChange={e=>patch(d.id,{recommendedWork:e.target.value})}/></Field>
          <p>Прикреплено фото: {d.photoIds.length}</p>
          {d.photoIds.map(id=><div key={id} className="stack">
            {previous&&<PrivatePhoto vehicleId={vehicleId} sheetId={previous.sheetId} photoId={id} token={token}/>}
            <button type="button" className="btn ghost small"
              onClick={()=>patch(d.id,{photoIds:d.photoIds.filter(p=>p!==id)})}>Убрать из новой редакции</button>
          </div>)}
          {canUpload&&d.photoIds.length<10&&<>
            <Field label="Добавить фото"><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
              onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';void upload(file,d.id)}}/></Field>
            {photos.filter(p=>!d.photoIds.includes(p.id)).length>0&&<Field label="Выбрать ранее загруженное фото">
              <select className="field" value="" onChange={e=>{if(e.target.value)patch(d.id,{photoIds:[...d.photoIds,e.target.value]})}}>
                <option value="">Выберите фото</option>
                {photos.filter(p=>!d.photoIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>
                  {date(p.created_at)} · {p.id.slice(0,8)}</option>)}
              </select></Field>}
          </>}
          <button type="button" className="btn ghost small"
            onClick={()=>setForm(f=>({...f,defects:f.defects.filter(x=>x.id!==d.id)}))}>Убрать дефект из новой редакции</button>
        </article>)}
        {form.outcome!=='no_defects_observed'&&form.defects.length<100&&
          <button type="button" className="btn ghost" onClick={()=>setForm(f=>({...f,defects:[...f.defects,
            {id:newId(),component:'',description:'',photoIds:[]}]}))}>Добавить дефект</button>}
        <Field label="Примечание"><textarea className="field" maxLength={2000} value={form.note}
          onChange={e=>setForm({...form,note:e.target.value})}/></Field>
        {!canUpload&&<p className="note">{previous?.status==='confirmed'?'Сначала сохраните следующую черновую редакцию, затем откройте её для добавления фото. Подтверждённая редакция не изменится.':'Новые фото можно загрузить после сохранения черновика.'}</p>}
      </>}
    </fieldset>
    {photoError&&<div className="stack"><p role="alert">{photoError}</p>{canUpload&&!conflicted&&<button type="button" className="btn ghost" disabled={busy||photoReading||!!pending} onClick={()=>void loadPhotos()}>Повторить загрузку списка фото</button>}</div>}
    {error&&<p role="alert">{error}</p>}
    {pending&&<p role="status">Результат отправки не подтверждён. Повтор использует тот же запрос.</p>}
    {pending&&!busy&&<button type="button" className="btn" onClick={()=>void send(pending)}>Повторить тот же запрос</button>}
    {!pending&&<button type="submit" className="btn" disabled={disabled||(!confirmationOnly&&!!mileageError)}>{busy?'Сохраняем…':confirmationOnly?'Подтвердить':'Сохранить черновик'}</button>}
    <button type="button" className="btn ghost" disabled={busy||!!pending} onClick={()=>{if(!defectDraftChanged(initialForm.current,form,note,confirmationOnly)||window.confirm('Отбросить несохранённые изменения?'))close()}}>Закрыть без сохранения</button>
    {pending&&!busy&&<p className="note">Не создавайте новый осмотр, пока результат прежнего запроса не выяснен.</p>}
  </form>;
}
