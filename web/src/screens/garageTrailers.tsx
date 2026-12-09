import {useEffect,useRef,useState} from 'react';
import {api,ApiError} from '../api.ts';
import {trailerMatches,trailerLabel,trailerDraft,trailerDraftChanged,validTrailerYear,occupiedByOther,archiveTrailerPrompt} from './garageTrailerPresentation20261209.ts';
import {TrailerTimeline} from './miniTimeline.tsx';
type Trailer={id:string,brand:string,model:string,year:number|null,plate:string,archived_at:string|null,revision:number,truck_id:string|null,truck_label:string|null};
type Truck={id:string,brand:string,model?:string|null,plate?:string|null};
type Coupling={id:string,truck_id:string,truck_label:string|null,started_at:string,ended_at:string|null};
const blank={brand:'',model:'',year:'',plate:''};
export function GarageTrailers({trucks=[],readOnly=false,focusTrailerId}:{trucks?:Truck[],readOnly?:boolean,focusTrailerId?:string}){
 const [rows,setRows]=useState<Trailer[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const [query,setQuery]=useState('');
 const editorRef=useRef<HTMLHeadingElement|null>(null),editOrigin=useRef<string|null>(null);
 const [form,setForm]=useState(blank),[editing,setEditing]=useState<Trailer|null>(null),[archived,setArchived]=useState(false);
 const [coupling,setCoupling]=useState<Trailer|null>(null),[truckId,setTruckId]=useState(''),[histories,setHistories]=useState<Record<string,Coupling[]>>({});
 const endpoint='/api/me/mini-trailers';
 const inFlight=useRef<AbortController|null>(null),active=useRef(false),[fresh,setFresh]=useState(false),[sessionEnded,setSessionEnded]=useState(false);
 const eligibleRows=rows.filter(t=>archived||!t.archived_at||(!readOnly&&t.id===focusTrailerId));
 const visibleRows=eligibleRows.filter(t=>trailerMatches(t,query));
 const missingFocus=!!focusTrailerId&&loaded&&fresh&&!eligibleRows.some(t=>t.id===focusTrailerId);
 const focusedTrailer=useRef<string|null>(null);
 useEffect(()=>{focusedTrailer.current=null;setQuery('');},[focusTrailerId]);
 useEffect(()=>{
  if(!focusTrailerId||!fresh||focusedTrailer.current===focusTrailerId||
     !rows.some(t=>t.id===focusTrailerId&&(!t.archived_at||!readOnly)))return;
  const frame=requestAnimationFrame(()=>{
   const card=document.getElementById('garage-trailer-'+focusTrailerId);
   if(card){focusedTrailer.current=focusTrailerId;card.scrollIntoView({block:'start',behavior:'auto'});}
  });
  return()=>cancelAnimationFrame(frame);
 },[focusTrailerId,fresh,rows,readOnly]);
 // A failed refresh must not be mistaken for an empty garage or invite a
 // second write against a snapshot whose revision is no longer confirmed.
 async function load(signal:AbortSignal,afterWrite=false){
  try{
   const r=await api<{items:Trailer[]}>('GET',endpoint,undefined,{signal});
   if(signal.aborted)return;
   setRows(r.items);setLoaded(true);setFresh(true);
   // Never silently submit a draft with an obsolete revision, or rebase
   // user-entered values over a change made elsewhere.
   const outdated=(t:Trailer)=>!r.items.some(next=>next.id===t.id&&next.revision===t.revision&&!next.archived_at);
   if(editing&&outdated(editing)){setEditing(null);setForm(blank);}
   if(coupling&&outdated(coupling)){setCoupling(null);setTruckId('');}
   if(!afterWrite&&((editing&&outdated(editing))||(coupling&&outdated(coupling))))
    setMsg('Карточка изменилась. Откройте редактирование заново.');
  }
  catch{if(!signal.aborted){setFresh(false);setMsg(afterWrite?'Изменение принято, но список не удалось обновить. Нажмите «Обновить».':'Не удалось загрузить список прицепов. Нажмите «Обновить».');}}
 }
 async function run(fn:(signal:AbortSignal)=>Promise<void>,write=false){
  if(!active.current||inFlight.current)return;
  const controller=new AbortController();
  inFlight.current=controller;setBusy(true);setMsg('');
  try{await fn(controller.signal);}catch(error){if(!controller.signal.aborted){if(write)setFresh(false);setMsg(write&&error instanceof ApiError&&error.status===409&&error.code==='truck_already_coupled'?'Тягач уже сцеплен. Сначала расцепите другой прицеп, затем обновите список.':write?'Не удалось подтвердить операцию. Обновите список перед повтором.':'Не удалось загрузить историю сцепок. Повторите попытку.');}}
  finally{if(inFlight.current===controller){inFlight.current=null;setBusy(false);}}
 }
 const writeDisabled=busy||!fresh;
 useEffect(()=>{
  active.current=true;
  const onSession=()=>{
   active.current=false;inFlight.current?.abort();inFlight.current=null;
   setRows([]);setLoaded(false);setFresh(false);setBusy(false);setMsg('');
   setEditing(null);setForm(blank);setArchived(false);setCoupling(null);setTruckId('');setHistories({});setQuery('');editOrigin.current=null;
   setSessionEnded(true);
  };
  window.addEventListener('traksos-auth-session-change',onSession);
  void run(load);
  return ()=>{active.current=false;inFlight.current?.abort();inFlight.current=null;window.removeEventListener('traksos-auth-session-change',onSession);};
 },[]);
 const valid=form.brand.trim().length>0&&validTrailerYear(form.year);
 const dirty=trailerDraftChanged(form,editing?trailerDraft(editing):blank);
 function edit(t:Trailer){
  if(editing?.id===t.id){editorRef.current?.focus();return;}
  if(dirty&&!window.confirm('Сбросить несохранённые изменения карточки прицепа?'))return;
  editOrigin.current=t.id;setEditing(t);setForm(trailerDraft(t));requestAnimationFrame(()=>editorRef.current?.focus());
 }
 function cancelEdit(){
  if(dirty&&!window.confirm('Отменить несохранённые изменения?'))return;
  const id=editOrigin.current;setEditing(null);setForm(blank);editOrigin.current=null;
  if(id)requestAnimationFrame(()=>document.getElementById('garage-trailer-edit-'+id)?.focus());
 }
 function editCoupling(t:Trailer){
  if(coupling?.id===t.id)return;
  if(coupling&&truckId!==(coupling.truck_id??'')&&!window.confirm('Сбросить несохранённый выбор тягача?'))return;
  setCoupling(t);setTruckId(t.truck_id??'');
 }
 if(sessionEnded)return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p role="status">Сессия изменилась. Откройте раздел снова.</p></section>;
 return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p className="note">Отдельные карточки, независимо от тягача и смены госномера.</p>
  <div className="row"><button type="button" className="btn ghost small" disabled={busy} onClick={()=>void run(async signal=>{if(!fresh){setEditing(null);if(editing)setForm(blank);setCoupling(null);}await load(signal);})}>Обновить</button>{!readOnly&&<label><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/> Показать архив</label>}</div>
  {!loaded&&busy&&<p role="status">Загрузка прицепов…</p>}
  {missingFocus&&<p role="status">Прицеп по ссылке недоступен. Выберите карточку из списка ниже.</p>}
  <label>Поиск прицепов<input className="field" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Марка, модель или госномер"/></label>
  {loaded&&fresh&&!visibleRows.length&&<p>{query.trim()?'Прицепы по этому запросу не найдены.':rows.length?'Активных прицепов нет.': 'Прицепы ещё не добавлены.'}</p>}
  {visibleRows.map(t=><div key={t.id} id={'garage-trailer-'+t.id} className="card stack"><h3>{t.brand} {t.model} {t.year??''}</h3><span>{t.plate||'Без номера'} {t.archived_at?' · В архиве':''}</span>
    {!archived&&t.archived_at&&t.id===focusTrailerId&&<span className="note">Архивная карточка открыта по ссылке.</span>}
    <a className="btn ghost small" href={'#/mini-diagnostic/trailer-'+encodeURIComponent(t.id)} aria-label={'История диагностик прицепа '+trailerLabel(t)}>История диагностик прицепа</a>
    {!readOnly&&<div className="row">{!t.archived_at&&<a className="btn ghost small" href={'#/shop?trailerId='+encodeURIComponent(t.id)}>Запчасти для прицепа</a>}<a className="btn ghost small" href={'#/shop/history/trailer-'+encodeURIComponent(t.id)}>История покупок</a></div>}
    {!t.archived_at&&<a className="btn ghost small" href={'#/services?trailerId='+encodeURIComponent(t.id)}>Записать прицеп на СТО</a>}
    <TrailerTimeline id={t.id}/>
    <p>{t.truck_label?'Сцепка: '+t.truck_label:'Без сцепки'}</p>
    {!readOnly&&<><div className="row">
      {!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} aria-label={'Изменить сцепку '+trailerLabel(t)} onClick={()=>editCoupling(t)}>Изменить сцепку</button>}
      <button type="button" className="btn ghost small" disabled={busy} aria-expanded={Object.prototype.hasOwnProperty.call(histories,t.id)} aria-controls={'garage-coupling-history-'+t.id} aria-label={(Object.prototype.hasOwnProperty.call(histories,t.id)?'Свернуть историю сцепок ':'История сцепок ')+trailerLabel(t)} onClick={()=>{
        if(Object.prototype.hasOwnProperty.call(histories,t.id)){setHistories(prev=>{const next={...prev};delete next[t.id];return next;});return;}
        void run(async signal=>{const r=await api<{items:Coupling[]}>('GET',endpoint+'/'+t.id+'/couplings',undefined,{signal});if(signal.aborted)return;setHistories(prev=>({...prev,[t.id]:r.items}));});
      }}>{Object.prototype.hasOwnProperty.call(histories,t.id)?'Свернуть историю сцепок':'История сцепок'}</button></div>
      {coupling?.id===t.id&&<div className="stack"><label>Тягач<select className="field" value={truckId} disabled={writeDisabled} onChange={e=>setTruckId(e.target.value)}>
       <option value="">Без сцепки</option>{trucks.map(v=>{const other=occupiedByOther(rows,t.id,v.id);return <option key={v.id} value={v.id} disabled={!!other}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}{other?' — сцеплен с '+trailerLabel(other):''}</option>;})}</select></label>
       {trucks.some(v=>occupiedByOther(rows,t.id,v.id))&&<p className="note">Занятые тягачи недоступны. Текущую сцепку можно посмотреть на карточке указанного прицепа.</p>}
       <button type="button" className="btn" disabled={writeDisabled||truckId===(t.truck_id??'')||!!occupiedByOther(rows,t.id,truckId)} onClick={()=>{if(truckId===(t.truck_id??'')||occupiedByOther(rows,t.id,truckId))return;void run(async signal=>{await api('POST',endpoint+'/'+t.id+'/coupling',{truckId:truckId||null,revision:t.revision},{signal});if(signal.aborted)return;setCoupling(null);setHistories(prev=>{const next={...prev};delete next[t.id];return next;});await load(signal,true);},true);}}>Сохранить сцепку</button>
       <button type="button" className="btn ghost" disabled={busy} onClick={()=>setCoupling(null)}>Отмена</button></div>}
      <div id={'garage-coupling-history-'+t.id} hidden={!Object.prototype.hasOwnProperty.call(histories,t.id)}>{histories[t.id]?.length===0&&<p>Истории пока нет.</p>}{histories[t.id]?.map(h=><p key={h.id}>{h.truck_label||'Тягач недоступен'} · {new Date(h.started_at).toLocaleString('ru-RU')} — {h.ended_at?new Date(h.ended_at).toLocaleString('ru-RU'):'сейчас'}</p>)}</div>
    <div className="row">{!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} id={'garage-trailer-edit-'+t.id} aria-label={'Изменить прицеп '+trailerLabel(t)} onClick={()=>edit(t)}>Изменить</button>}
    <button type="button" className="btn ghost small" disabled={writeDisabled} onClick={()=>{if(confirm(archiveTrailerPrompt(t)))void run(async signal=>{await api('POST',endpoint+'/'+t.id+'/archive',{revision:t.revision,archived:!t.archived_at},{signal});if(signal.aborted)return;if(editing?.id===t.id){setEditing(null);setForm(blank);}if(coupling?.id===t.id)setCoupling(null);setHistories(prev=>{const next={...prev};delete next[t.id];return next;});await load(signal,true);},true);}}>{t.archived_at?'Восстановить':'В архив'}</button></div></>}
  </div>)}
  {!readOnly&&<form className="stack" onSubmit={e=>{e.preventDefault();if(!valid||writeDisabled)return;void run(async signal=>{
    const body={brand:form.brand.trim(),model:form.model.trim(),year:form.year?Number(form.year):null,plate:form.plate.trim()};
    if(editing)await api('PATCH',endpoint+'/'+editing.id,{...body,revision:editing.revision},{signal});else await api('POST',endpoint,body,{signal});
    if(signal.aborted)return;setForm(blank);setEditing(null);await load(signal,true);
  },true);}}>
   <h3 ref={editorRef} tabIndex={-1}>{editing?'Редактировать прицеп '+trailerLabel(editing):'Добавить прицеп'}</h3>
   <label>Марка<input className="field" maxLength={80} value={form.brand} onChange={e=>setForm({...form,brand:e.target.value})} required disabled={busy}/></label>
   <label>Модель<input className="field" maxLength={80} value={form.model} onChange={e=>setForm({...form,model:e.target.value})} disabled={busy}/></label>
   <label>Год<input className="field" inputMode="numeric" maxLength={4} value={form.year} onChange={e=>setForm({...form,year:e.target.value})} disabled={busy} aria-invalid={!validTrailerYear(form.year)} aria-describedby="garage-trailer-year-help"/><span id="garage-trailer-year-help" className="note">1960–2100, можно оставить пустым.</span></label>
   <label>Госномер<input className="field" maxLength={15} value={form.plate} onChange={e=>setForm({...form,plate:e.target.value})} disabled={busy}/></label>
   <button className="btn" disabled={!valid||writeDisabled}>Сохранить</button>{editing&&<button type="button" className="btn ghost" onClick={cancelEdit} disabled={busy}>Отмена</button>}
  </form>}{msg&&<p role="alert">{msg}</p>}
 </section>;
}
