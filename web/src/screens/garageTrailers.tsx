import {useEffect,useRef,useState} from 'react';
import {api} from '../api.ts';
import {TrailerTimeline} from './miniTimeline.tsx';
type Trailer={id:string,brand:string,model:string,year:number|null,plate:string,archived_at:string|null,revision:number,truck_id:string|null,truck_label:string|null};
type Truck={id:string,brand:string,model?:string|null,plate?:string|null};
type Coupling={id:string,truck_id:string,truck_label:string|null,started_at:string,ended_at:string|null};
const blank={brand:'',model:'',year:'',plate:''};
export function GarageTrailers({trucks=[],readOnly=false,focusTrailerId}:{trucks?:Truck[],readOnly?:boolean,focusTrailerId?:string}){
 const [rows,setRows]=useState<Trailer[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const [form,setForm]=useState(blank),[editing,setEditing]=useState<Trailer|null>(null),[archived,setArchived]=useState(false);
 const [coupling,setCoupling]=useState<Trailer|null>(null),[truckId,setTruckId]=useState(''),[history,setHistory]=useState<Coupling[]>([]),[historyId,setHistoryId]=useState(''),[historyStale,setHistoryStale]=useState(false);
 const endpoint='/api/me/mini-trailers';
 const inFlight=useRef<AbortController|null>(null),active=useRef(false),[fresh,setFresh]=useState(false),[sessionEnded,setSessionEnded]=useState(false);
 const visibleRows=rows.filter(t=>archived||!t.archived_at||(!readOnly&&t.id===focusTrailerId));
 const focusedTrailer=useRef<string|null>(null);
 useEffect(()=>{focusedTrailer.current=null;},[focusTrailerId]);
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
   if(historyId){if(!r.items.some(t=>t.id===historyId)){setHistoryId('');setHistory([]);}else setHistoryStale(true);}
   // Never silently submit a draft with an obsolete revision, or rebase
   // user-entered values over a change made elsewhere.
   const outdated=(t:Trailer)=>!r.items.some(next=>next.id===t.id&&next.revision===t.revision&&!next.archived_at);
   if(editing&&outdated(editing)){setEditing(null);setForm(blank);}
   if(coupling&&outdated(coupling)){setCoupling(null);setTruckId('');}
   if(!afterWrite&&((editing&&outdated(editing))||(coupling&&outdated(coupling))))
    setMsg('Карточка изменилась. Откройте редактирование заново.');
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
 const writeDisabled=busy||!fresh;
 useEffect(()=>{
  active.current=true;
  const onSession=()=>{
   active.current=false;inFlight.current?.abort();inFlight.current=null;
   setRows([]);setLoaded(false);setFresh(false);setBusy(false);setMsg('');
   setEditing(null);setForm(blank);setArchived(false);setCoupling(null);setTruckId('');setHistory([]);setHistoryId('');
   setSessionEnded(true);
  };
  window.addEventListener('traksos-auth-session-change',onSession);
  void run(load);
  return ()=>{active.current=false;inFlight.current?.abort();inFlight.current=null;window.removeEventListener('traksos-auth-session-change',onSession);};
 },[]);
 const valid=form.brand.trim().length>0&&(!form.year||(/^\d{4}$/.test(form.year)&&Number(form.year)>=1960&&Number(form.year)<=2100));
 function edit(t:Trailer){setEditing(t);setForm({brand:t.brand,model:t.model,year:t.year?.toString()??'',plate:t.plate});}
 if(sessionEnded)return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p role="status">Сессия изменилась. Откройте раздел снова.</p></section>;
 return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p className="note">Отдельные карточки, независимо от тягача и смены госномера.</p>
  <div className="row"><button type="button" className="btn ghost small" disabled={busy} onClick={()=>void run(async signal=>{if(!fresh){setEditing(null);if(editing)setForm(blank);setCoupling(null);}await load(signal);})}>Обновить</button>{!readOnly&&<label><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/> Показать архив</label>}</div>
  {!loaded&&busy&&<p role="status">Загрузка прицепов…</p>}
  {loaded&&fresh&&!visibleRows.length&&<p>{rows.length?'Активных прицепов нет.': 'Прицепы ещё не добавлены.'}</p>}
  {visibleRows.map(t=><div key={t.id} id={'garage-trailer-'+t.id} className="card stack"><b>{t.brand} {t.model} {t.year??''}</b><span>{t.plate||'Без номера'} {t.archived_at?' · В архиве':''}</span>
    <a className="btn ghost small" href={'#/mini-diagnostic/trailer-'+encodeURIComponent(t.id)}>История диагностик прицепа</a>
    {!readOnly&&<div className="row">{!t.archived_at&&<a className="btn ghost small" href={'#/shop?trailerId='+encodeURIComponent(t.id)}>Запчасти для прицепа</a>}<a className="btn ghost small" href={'#/shop/history/trailer-'+encodeURIComponent(t.id)}>История покупок</a></div>}
    {!t.archived_at&&<a className="btn ghost small" href={'#/services?trailerId='+encodeURIComponent(t.id)}>Записать прицеп на СТО</a>}
    <TrailerTimeline id={t.id}/>
    <p>{t.truck_label?'Сцепка: '+t.truck_label:'Без сцепки'}</p>
    {!readOnly&&<><div className="row">
      {!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} onClick={()=>{setCoupling(t);setTruckId(t.truck_id??'');}}>Изменить сцепку</button>}
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void run(async signal=>{
        if(historyId===t.id&&!historyStale){setHistoryId('');setHistory([]);return;}
        const r=await api<{items:Coupling[]}>('GET',endpoint+'/'+t.id+'/couplings',undefined,{signal});if(signal.aborted)return;setHistory(r.items);setHistoryId(t.id);setHistoryStale(false);
      })}>{historyId===t.id?(historyStale?'Перечитать историю сцепок':'Свернуть историю сцепок'):'История сцепок'}</button></div>
      {coupling?.id===t.id&&<div className="stack"><label>Тягач<select className="field" value={truckId} disabled={writeDisabled} onChange={e=>setTruckId(e.target.value)}>
       <option value="">Без сцепки</option>{trucks.map(v=><option key={v.id} value={v.id}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}</option>)}</select></label>
       <button type="button" className="btn" disabled={writeDisabled} onClick={()=>void run(async signal=>{await api('POST',endpoint+'/'+t.id+'/coupling',{truckId:truckId||null,revision:t.revision},{signal});if(signal.aborted)return;setCoupling(null);setHistoryId('');setHistory([]);await load(signal,true);},true)}>Сохранить сцепку</button>
       <button type="button" className="btn ghost" disabled={busy} onClick={()=>setCoupling(null)}>Отмена</button></div>}
      {historyId===t.id&&<div>{historyStale&&<p role="status">История не сверена после обновления карточки. Перечитайте историю.</p>}{history.length===0&&<p>Истории пока нет.</p>}{history.map(h=><p key={h.id}>{h.truck_label||'Тягач недоступен'} · {new Date(h.started_at).toLocaleString('ru-RU')} — {h.ended_at?new Date(h.ended_at).toLocaleString('ru-RU'):historyStale?'на момент предыдущего чтения':'сейчас'}</p>)}</div>}
    <div className="row">{!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} onClick={()=>edit(t)}>Изменить</button>}
    <button type="button" className="btn ghost small" disabled={writeDisabled} onClick={()=>{if(confirm(t.archived_at?'Восстановить карточку?':'Перенести прицеп в архив? История сохранится.'))void run(async signal=>{await api('POST',endpoint+'/'+t.id+'/archive',{revision:t.revision,archived:!t.archived_at},{signal});if(signal.aborted)return;if(editing?.id===t.id){setEditing(null);setForm(blank);}if(coupling?.id===t.id)setCoupling(null);await load(signal,true);},true);}}>{t.archived_at?'Восстановить':'В архив'}</button></div></>}
  </div>)}
  {!readOnly&&<form className="stack" onSubmit={e=>{e.preventDefault();if(!valid||writeDisabled)return;void run(async signal=>{
    const body={brand:form.brand.trim(),model:form.model.trim(),year:form.year?Number(form.year):null,plate:form.plate.trim()};
    if(editing)await api('PATCH',endpoint+'/'+editing.id,{...body,revision:editing.revision},{signal});else await api('POST',endpoint,body,{signal});
    if(signal.aborted)return;setForm(blank);setEditing(null);await load(signal,true);
  },true);}}>
   <b>{editing?'Редактировать прицеп':'Добавить прицеп'}</b>
   <label>Марка<input className="field" maxLength={80} value={form.brand} onChange={e=>setForm({...form,brand:e.target.value})} required disabled={busy}/></label>
   <label>Модель<input className="field" maxLength={80} value={form.model} onChange={e=>setForm({...form,model:e.target.value})} disabled={busy}/></label>
   <label>Год<input className="field" inputMode="numeric" maxLength={4} value={form.year} onChange={e=>setForm({...form,year:e.target.value})} disabled={busy}/></label>
   <label>Госномер<input className="field" maxLength={15} value={form.plate} onChange={e=>setForm({...form,plate:e.target.value})} disabled={busy}/></label>
   <button className="btn" disabled={!valid||writeDisabled}>Сохранить</button>{editing&&<button type="button" className="btn ghost" onClick={()=>{setEditing(null);setForm(blank);}} disabled={busy}>Отмена</button>}
  </form>}{msg&&<p role="alert">{msg}</p>}
 </section>;
}
