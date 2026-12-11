import {useEffect,useRef,useState} from 'react';
import {api,ApiError} from '../api.ts';
import {TrailerTimeline} from './miniTimeline.tsx';
type Trailer={id:string,brand:string,model:string,year:number|null,plate:string,archived_at:string|null,revision:number,truck_id:string|null,truck_label:string|null};
type Truck={id:string,brand:string,model?:string|null,plate?:string|null};
type Coupling={id:string,truck_id:string,truck_label:string|null,started_at:string,ended_at:string|null};
const blank={brand:'',model:'',year:'',plate:''};
export function GarageTrailers({trucks=[],readOnly=false,focusTrailerId}:{trucks?:Truck[],readOnly?:boolean,focusTrailerId?:string}){
 const [rows,setRows]=useState<Trailer[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const [form,setForm]=useState(blank),[editing,setEditing]=useState<Trailer|null>(null),[archived,setArchived]=useState(false);
 const [coupling,setCoupling]=useState<Trailer|null>(null),[truckId,setTruckId]=useState(''),[history,setHistory]=useState<Coupling[]>([]),[historyId,setHistoryId]=useState(''),[historyStale,setHistoryStale]=useState(false);
 const [historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState(''),[historyNext,setHistoryNext]=useState<string|null>(null);
 const [historyLoaded,setHistoryLoaded]=useState(false),[retryAfter,setRetryAfter]=useState<string|null>(null);
 const [archiveNotice,setArchiveNotice]=useState('');
 const archiveStatus=useRef<HTMLParagraphElement|null>(null);
 const historyFocus=useRef<HTMLElement|null>(null);
 useEffect(()=>{if(archiveNotice)archiveStatus.current?.focus();},[archiveNotice]);
 useEffect(()=>{if(!historyLoading&&historyFocus.current&&!historyFocus.current.isConnected)document.getElementById('trailer-couplings-'+historyId)?.focus();},[historyLoading,historyId]);
 const endpoint='/api/me/mini-trailers';
 const inFlight=useRef<AbortController|null>(null),active=useRef(false),[fresh,setFresh]=useState(false),[sessionEnded,setSessionEnded]=useState(false);
 const visibleRows=rows.filter(t=>archived||!t.archived_at||(!readOnly&&t.id===focusTrailerId));
 const linkedTrailer=focusTrailerId?visibleRows.find(t=>t.id===focusTrailerId):null;
 const missingLinkedTrailer=!!focusTrailerId&&loaded&&fresh&&!linkedTrailer;
 const missingLinkStatus=useRef<HTMLElement|null>(null);
 const focusedTrailer=useRef<string|null>(null);
 useEffect(()=>{focusedTrailer.current=null;},[focusTrailerId]);
 useEffect(()=>{
  if(!focusTrailerId||!fresh||focusedTrailer.current===focusTrailerId)return;
  const frame=requestAnimationFrame(()=>{
   if(missingLinkedTrailer&&document.activeElement===document.body){
    const status=missingLinkStatus.current;
    if(status){focusedTrailer.current=focusTrailerId;status.focus({preventScroll:true});status.scrollIntoView({block:'center',behavior:'instant'});}
   }
   if(linkedTrailer){
    const card=document.getElementById('garage-trailer-'+focusTrailerId);
    if(card){focusedTrailer.current=focusTrailerId;card.scrollIntoView({block:'start',behavior:'auto'});}
   }
  });
  return()=>cancelAnimationFrame(frame);
 },[focusTrailerId,fresh,linkedTrailer,missingLinkedTrailer]);
 // A failed refresh must not be mistaken for an empty garage or invite a
 // second write against a snapshot whose revision is no longer confirmed.
 async function load(signal:AbortSignal,afterWrite=false){
  try{
   const r=await api<{items:Trailer[]}>('GET',endpoint,undefined,{signal});
   if(signal.aborted)return;
   setRows(r.items);setLoaded(true);setFresh(true);
   if(historyId){if(!r.items.some(t=>t.id===historyId)){setHistoryId('');setHistory([]);}else{setHistoryStale(true);setHistoryNext(null);setRetryAfter(null);}}
   // Never silently submit a draft with an obsolete revision, or rebase
   // user-entered values over a change made elsewhere.
   const outdated=(t:Trailer)=>!r.items.some(next=>next.id===t.id&&next.revision===t.revision&&!next.archived_at);
   if(editing&&outdated(editing)){setEditing(null);setForm(blank);}
   if(coupling&&outdated(coupling)){setCoupling(null);setTruckId('');}
   if(!afterWrite&&((editing&&outdated(editing))||(coupling&&outdated(coupling))))
    setMsg('Карточка изменилась. Откройте редактирование заново.');
   return r.items;
  }
  catch{if(!signal.aborted){setFresh(false);setHistoryStale(true);setMsg(afterWrite?'Изменение принято, но список не удалось обновить. Нажмите «Обновить».':'Не удалось загрузить список прицепов. Нажмите «Обновить».');}}
 }
 async function run(fn:(signal:AbortSignal)=>Promise<void>,write=false){
  if(!active.current||inFlight.current)return;
  const controller=new AbortController();
  inFlight.current=controller;setBusy(true);setMsg('');
  try{await fn(controller.signal);}catch{if(!controller.signal.aborted){if(write)setFresh(false);setMsg(write?'Не удалось подтвердить операцию. Обновите список перед повтором.':'Не удалось загрузить историю сцепок. Повторите попытку.');}}
  finally{if(inFlight.current===controller){inFlight.current=null;setBusy(false);}}
 }
 function openHistory(titleId:string,after:string|null,trigger:HTMLElement){
   if(!active.current||inFlight.current)return;
   historyFocus.current=trigger;
   if(!after&&historyId!==titleId){setHistory([]);setHistoryLoaded(false);setHistoryNext(null);}
   setHistoryId(titleId);setHistoryError('');setHistoryLoading(true);setRetryAfter(after);
   void run(async signal=>{
    try{
     const target=endpoint+'/'+titleId+'/couplings'+(after?'?after='+encodeURIComponent(after):'');
     const r=await api<{items:Coupling[],next?:string|null}>('GET',target,undefined,{signal});
     if(signal.aborted)return;
     if(!Array.isArray(r?.items))throw Error('Invalid coupling history');
     setHistory(old=>after?[...old,...r.items.filter(row=>!old.some(x=>x.id===row.id))]:r.items);
     setHistoryNext(typeof r.next==='string'?r.next:null);setHistoryStale(false);setHistoryLoaded(true);
    }catch(error){
     if(!signal.aborted){setHistoryError(error instanceof ApiError&&error.status===409?'История изменилась. Перечитайте с начала.':'Не удалось загрузить историю сцепок.');if(error instanceof ApiError&&error.status===409){setRetryAfter(null);setHistoryStale(true);setHistoryNext(null);}}
    }finally{if(!signal.aborted)setHistoryLoading(false);}
   });
 }
 const writeDisabled=busy||!fresh;
 useEffect(()=>{
  active.current=true;
  const onSession=()=>{
   active.current=false;inFlight.current?.abort();inFlight.current=null;
   setRows([]);setLoaded(false);setFresh(false);setBusy(false);setMsg('');
   setEditing(null);setForm(blank);setArchived(false);setCoupling(null);setTruckId('');setHistory([]);setHistoryId('');setHistoryLoading(false);setHistoryError('');setHistoryNext(null);setArchiveNotice('');
   setSessionEnded(true);
  };
  window.addEventListener('traksos-auth-session-change',onSession);
  void run(load);
  return ()=>{active.current=false;inFlight.current?.abort();inFlight.current=null;window.removeEventListener('traksos-auth-session-change',onSession);};
 },[]);
 const invalidYear=!!form.year&&(!/^\d{4}$/.test(form.year)||Number(form.year)<1960||Number(form.year)>2100);
 const valid=form.brand.trim().length>0&&!invalidYear;
 function edit(t:Trailer){setEditing(t);setForm({brand:t.brand,model:t.model,year:t.year?.toString()??'',plate:t.plate});}
 if(sessionEnded)return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p role="status">Сессия изменилась. Откройте раздел снова.</p></section>;
 return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p className="note">Отдельные карточки, независимо от тягача и смены госномера.</p>
  <div className="row"><button type="button" className="btn ghost small" disabled={busy} onClick={()=>void run(async signal=>{if(!fresh){setEditing(null);if(editing)setForm(blank);setCoupling(null);}await load(signal);})}>Обновить</button>{!readOnly&&<label><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/> Показать архив</label>}</div>
  {archiveNotice&&<p ref={archiveStatus} tabIndex={-1} role="status">{archiveNotice}</p>}
  {missingLinkedTrailer&&<div className="card stack"><p ref={missingLinkStatus} tabIndex={-1} role="status">Прицеп по ссылке не найден в доступном списке.</p>
    <a className="btn ghost small" href="#/garage">К списку в гараже</a></div>}
  {!loaded&&busy&&<p role="status">Загрузка прицепов…</p>}
  {loaded&&fresh&&!visibleRows.length&&<p>{rows.length?'Активных прицепов нет.': 'Прицепы ещё не добавлены.'}</p>}
  {visibleRows.map(t=><div key={t.id} id={'garage-trailer-'+t.id} className="card stack"><b>{t.brand} {t.model} {t.year??''}</b><span>{t.plate||'Без номера'} {t.archived_at?' · В архиве':''}</span>
    {t.archived_at&&t.id===focusTrailerId&&!archived&&<p className="note">Архивная карточка открыта по прямой ссылке. Остальные архивные прицепы скрыты.</p>}
    <a className="btn ghost small" href={'#/mini-diagnostic/trailer-'+encodeURIComponent(t.id)}>История диагностик прицепа</a>
    {!readOnly&&<div className="row">{!t.archived_at&&<a className="btn ghost small" href={'#/shop?trailerId='+encodeURIComponent(t.id)}>Запчасти для прицепа</a>}<a className="btn ghost small" href={'#/shop/history/trailer-'+encodeURIComponent(t.id)}>История покупок</a></div>}
    {!t.archived_at&&<a className="btn ghost small" href={'#/services?trailerId='+encodeURIComponent(t.id)}>Записать прицеп на СТО</a>}
    <TrailerTimeline id={t.id}/>
    <p>{t.truck_label?'Сцепка: '+t.truck_label:'Без сцепки'}</p>
    {!readOnly&&<><div className="row">
      {!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} onClick={()=>{setCoupling(t);setTruckId(t.truck_id??'');}}>Изменить сцепку</button>}
      <button type="button" className="btn ghost small" aria-disabled={busy||undefined} aria-expanded={historyId===t.id} aria-controls={historyId===t.id?'trailer-couplings-'+t.id:undefined} onClick={e=>{
        if(busy)return;
        if(historyId===t.id&&historyStale){openHistory(t.id,null,e.currentTarget);return;}
        if(historyId===t.id){setHistoryId('');setHistory([]);setHistoryLoaded(false);setHistoryError('');setHistoryNext(null);return;}
        openHistory(t.id,null,e.currentTarget);
      }}>{historyId===t.id?(historyStale?'Перечитать историю сцепок':'Свернуть историю сцепок'):'История сцепок'}</button></div>
      {coupling?.id===t.id&&<div className="stack"><label>Тягач<select className="field" value={truckId} disabled={writeDisabled} onChange={e=>setTruckId(e.target.value)}>
       <option value="">Без сцепки</option>{trucks.map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}</select></label>
       <button type="button" className="btn" disabled={writeDisabled} onClick={()=>void run(async signal=>{await api('POST',endpoint+'/'+t.id+'/coupling',{truckId:truckId||null,revision:t.revision},{signal});if(signal.aborted)return;setCoupling(null);setHistoryId('');setHistory([]);await load(signal,true);},true)}>Сохранить сцепку</button>
       <button type="button" className="btn ghost" disabled={busy} onClick={()=>setCoupling(null)}>Отмена</button></div>}
      {historyId===t.id&&<section id={'trailer-couplings-'+t.id} className="stack" tabIndex={-1} aria-label="История сцепок">
       {historyLoading&&<p role="status">Загружаем историю сцепок…</p>}
       {historyStale&&<p role="status">История не сверена после обновления карточки.</p>}
       {historyError&&<p role="alert">{historyError}</p>}
       {(historyError||historyStale)&&<button type="button" className="btn ghost small" aria-disabled={busy||undefined} onClick={e=>{if(!busy)openHistory(t.id,historyError?retryAfter:null,e.currentTarget);}}>Повторить загрузку истории</button>}
       {historyLoaded&&!historyLoading&&!historyError&&!historyStale&&history.length===0&&<p>Истории пока нет.</p>}
       {history.map(h=><p key={h.id}>{h.truck_label||'Тягач недоступен'} · {new Date(h.started_at).toLocaleString('ru-RU')} — {h.ended_at?new Date(h.ended_at).toLocaleString('ru-RU'):historyStale?'на момент предыдущего чтения':'сейчас'}</p>)}
       {historyNext&&!historyStale&&!historyError&&<button type="button" className="btn ghost small" aria-disabled={busy||undefined} onClick={e=>{if(!busy)openHistory(t.id,historyNext,e.currentTarget);}}>Показать более ранние сцепки</button>}
      </section>}

    <div className="row">{!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} onClick={()=>edit(t)}>Изменить</button>}
    <button type="button" className="btn ghost small" disabled={writeDisabled} onClick={()=>{
      const activeCoupling=t.truck_id||t.truck_label;
      const archiveQuestion='Перенести прицеп в архив? '+(activeCoupling
        ?(t.truck_label?'Сцепка с тягачом «'+t.truck_label+'» будет завершена. ':'Текущая сцепка с тягачом будет завершена. ')
        :'')+'История сохранится.';
      if(confirm(t.archived_at?'Восстановить карточку?':archiveQuestion)){
      setArchiveNotice('');
      void run(async signal=>{
        await api('POST',endpoint+'/'+t.id+'/archive',{revision:t.revision,archived:!t.archived_at},{signal});
        if(signal.aborted)return;
        if(editing?.id===t.id){setEditing(null);setForm(blank);}
        if(coupling?.id===t.id)setCoupling(null);
        const items=await load(signal,true);
        if(signal.aborted||!items)return;
        const confirmed=items.some(row=>row.id===t.id&&!!row.archived_at===!t.archived_at);
        if(confirmed)setArchiveNotice(t.archived_at?'Прицеп восстановлен.':'Прицеп перенесён в архив.');
        else setMsg('Сервер принял изменение, но состояние карточки не подтверждено. Обновите список.');
      },true);
    }}}>{t.archived_at?'Восстановить':'В архив'}</button></div></>}
  </div>)}
  {!readOnly&&<form className="stack" onSubmit={e=>{e.preventDefault();if(!valid||writeDisabled)return;void run(async signal=>{
    const body={brand:form.brand.trim(),model:form.model.trim(),year:form.year?Number(form.year):null,plate:form.plate.trim()};
    if(editing)await api('PATCH',endpoint+'/'+editing.id,{...body,revision:editing.revision},{signal});else await api('POST',endpoint,body,{signal});
    if(signal.aborted)return;setForm(blank);setEditing(null);await load(signal,true);
  },true);}}>
   <b>{editing?'Редактировать прицеп':'Добавить прицеп'}</b>
   <label>Марка<input className="field" maxLength={80} value={form.brand} onChange={e=>setForm({...form,brand:e.target.value})} required disabled={busy}/></label>
   <label>Модель<input className="field" maxLength={80} value={form.model} onChange={e=>setForm({...form,model:e.target.value})} disabled={busy}/></label>
   <label>Год<input className="field" inputMode="numeric" maxLength={4} value={form.year} onChange={e=>setForm({...form,year:e.target.value})}
     aria-invalid={invalidYear||undefined} aria-describedby="garage-trailer-year-help" disabled={busy}/></label>
   <p className="note" id="garage-trailer-year-help">Год: от 1960 до 2100. Если неизвестен, оставьте поле пустым.</p>
   <label>Госномер<input className="field" maxLength={15} value={form.plate} onChange={e=>setForm({...form,plate:e.target.value})} disabled={busy}/></label>
   <button className="btn" disabled={!valid||writeDisabled}>Сохранить</button>{editing&&<button type="button" className="btn ghost" onClick={()=>{setEditing(null);setForm(blank);}} disabled={busy}>Отмена</button>}
  </form>}{msg&&<p role="alert">{msg}</p>}
 </section>;
}
