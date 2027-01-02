import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {garageTrailerMatches} from "./garageTrailerLookup20261217.ts";
import {api,ApiError,onEvent} from '../api.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {TrailerTimeline} from './miniTimeline.tsx';
type Trailer={id:string,brand:string,model:string,year:number|null,plate:string,archived_at:string|null,revision:number,truck_id:string|null,truck_label:string|null};
type Truck={id:string,brand:string,model?:string|null,plate?:string|null};
type Coupling={id:string,truck_id:string,truck_label:string|null,started_at:string,ended_at:string|null};
type CouplingHistory={items:Coupling[];loading:boolean;loaded:boolean;stale:boolean;error:string;next:string|null;retryAfter:string|null;retrying:boolean};
const emptyHistory:CouplingHistory={items:[],loading:false,loaded:false,stale:false,error:'',next:null,retryAfter:null,retrying:false};
const blank={brand:'',model:'',year:'',plate:''};
function keepTrailerControlVisible(target:HTMLElement){
 let frame=0,timer=0,stopped=false,observer:ResizeObserver|null=null;
 const manual=['wheel','touchstart','pointerdown'] as const;
 const stop=()=>{
  if(stopped)return;
  stopped=true;cancelAnimationFrame(frame);clearTimeout(timer);observer?.disconnect();
  target.removeEventListener('blur',stop);
  for(const name of manual)window.removeEventListener(name,stop,true);
 };
 const check=()=>{
  if(stopped)return;
  frame=0;
  if(!target.isConnected||document.activeElement!==target||target.getAttribute('aria-disabled')!=='true'){stop();return;}
  const r=target.getBoundingClientRect();
  if(!target.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))){
   target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
   keepQueueControlVisible(target);
  }
 };
 const schedule=()=>{if(!stopped&&!frame)frame=requestAnimationFrame(check);};
 target.addEventListener('blur',stop,{once:true});
 for(const name of manual)window.addEventListener(name,stop,{capture:true,passive:true});
 // Late assets in the rest of the garage can move this lower card after
 // the first frame; observe that short reflow without locking user scroll.
 if(typeof ResizeObserver!=='undefined'){
  observer=new ResizeObserver(schedule);
  const surface=target.closest('main');if(surface)observer.observe(surface);
  for(const chrome of document.querySelectorAll('header.top, nav.tabbar'))observer.observe(chrome);
 }
 schedule();timer=window.setTimeout(()=>{if(!stopped)check();stop();},1200);
}

export function GarageTrailers({trucks=[],readOnly=false,focusTrailerId}:{trucks?:Truck[],readOnly?:boolean,focusTrailerId?:string}){
 const [rows,setRows]=useState<Trailer[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const [form,setForm]=useState(blank),[editing,setEditing]=useState<Trailer|null>(null),[archived,setArchived]=useState(false);
 const [coupling,setCoupling]=useState<Trailer|null>(null),[truckId,setTruckId]=useState('');
 const [histories,setHistories]=useState<Record<string,CouplingHistory>>({});
 const couplingOrigin=useRef<HTMLButtonElement|null>(null);
 const couplingSelect=useRef<HTMLSelectElement|null>(null);
 const focusCoupling=useRef<'editor'|'return'|null>(null);
 const [archiveNotice,setArchiveNotice]=useState(''),[query,setQuery]=useState('');
 const search=useRef<HTMLInputElement|null>(null);
 const editor=useRef<HTMLElement|null>(null);
 const editOrigin=useRef<HTMLButtonElement|null>(null);
 const editFocus=useRef<'editor'|'return'|null>(null);
 function focusVisible(target:HTMLElement|null){
   if(!target)return;
   target.focus({preventScroll:true});
   target.scrollIntoView({block:'center',behavior:'instant'});
 }
 useLayoutEffect(()=>{
   const destination=editFocus.current;
   if(destination==='editor'&&editing){editFocus.current=null;focusVisible(editor.current);}
   if(destination==='return'&&!editing){
     editFocus.current=null;
     const origin=editOrigin.current;
     const focusOwner=document.activeElement;
     if(!focusOwner||focusOwner===document.body||!focusOwner.isConnected)
       focusVisible(origin?.isConnected&&!origin.disabled?origin:search.current);
     editOrigin.current=null;
   }
 },[editing]);
 const archiveStatus=useRef<HTMLParagraphElement|null>(null);
 const historyFocus=useRef<{id:string;origin:HTMLElement}|null>(null);
 useEffect(()=>{if(archiveNotice)archiveStatus.current?.focus();},[archiveNotice]);
 useLayoutEffect(()=>{
   const pending=historyFocus.current;
   if(!pending)return;
   if(histories[pending.id]?.loading){
     if(document.activeElement===pending.origin)keepTrailerControlVisible(pending.origin);
     return;
   }
   historyFocus.current=null;
   if(!pending.origin.isConnected&&document.activeElement===document.body)
     focusVisible(document.getElementById('trailer-couplings-'+pending.id));
 },[histories]);
 useLayoutEffect(()=>{
   const target=focusCoupling.current;
   if(target==='editor'&&coupling)focusVisible(couplingSelect.current);
   if(target==='return'&&!coupling&&document.activeElement===document.body)focusVisible(couplingOrigin.current);
   focusCoupling.current=null;
 },[coupling]);
 const endpoint='/api/me/mini-trailers';
 const refreshButton=useRef<HTMLButtonElement>(null);
 const [listReading,setListReading]=useState(false),[listNotice,setListNotice]=useState('');
 const pendingReconnect=useRef(false);
 const refreshOnReconnect=useRef<()=>void>(()=>{});
 useLayoutEffect(()=>{
   if(listReading&&refreshButton.current&&document.activeElement===refreshButton.current)
    keepTrailerControlVisible(refreshButton.current);
 },[listReading]);

 const inFlight=useRef<AbortController|null>(null),active=useRef(false),[fresh,setFresh]=useState(false),[sessionEnded,setSessionEnded]=useState(false);
 const eligibleRows=rows.filter(t=>archived||!t.archived_at||(!readOnly&&t.id===focusTrailerId));
 const visibleRows=eligibleRows.filter(t=>garageTrailerMatches(t,query));
 const linkedTrailer=focusTrailerId?eligibleRows.find(t=>t.id===focusTrailerId):null;
 const missingLinkedTrailer=!!focusTrailerId&&loaded&&fresh&&!linkedTrailer;
 const missingLinkStatus=useRef<HTMLElement|null>(null);
 const focusedTrailer=useRef<string|null>(null);
 const editorNavigation=useRef(0);
 useEffect(()=>{focusedTrailer.current=null;setQuery('');},[focusTrailerId]);
 useEffect(()=>{
  if(!focusTrailerId||!fresh||focusedTrailer.current===focusTrailerId)return;
  const navigation=editorNavigation.current;
  const frame=requestAnimationFrame(()=>{
   // An editor activated after this frame was queued has priority over the
   // old deep-link scroll, which can otherwise leave its focused heading offscreen.
   if(navigation!==editorNavigation.current){focusedTrailer.current=focusTrailerId;return;}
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
 },[focusTrailerId,fresh,linkedTrailer,missingLinkedTrailer,query.trim()]);
 // A failed refresh must not be mistaken for an empty garage or invite a
 // second write against a snapshot whose revision is no longer confirmed.
 async function load(signal:AbortSignal,afterWrite=false){
  setListReading(true);setListNotice('');
  try{
   const r=await api<{items:Trailer[]}>('GET',endpoint,undefined,{signal});
   if(signal.aborted)return;
   if(!Array.isArray(r?.items)||r.items.some(t=>!t||typeof t.id!=='string'))throw Error('Invalid trailer list');
   setRows(r.items);setLoaded(true);setFresh(true);
   const available=new Set(r.items.map(t=>t.id));
   setHistories(old=>Object.fromEntries(Object.entries(old).filter(([id])=>available.has(id))
     .map(([id,h])=>[id,{...h,stale:true,next:null,retryAfter:null}])));
   return r.items;
  }
  catch{if(!signal.aborted){setFresh(false);setHistories(old=>Object.fromEntries(Object.entries(old).map(([id,h])=>[id,{...h,stale:true,next:null,retryAfter:null}])));setListNotice(afterWrite?'Изменение принято, но список не удалось обновить. Нажмите «Обновить».':'Не удалось загрузить список прицепов. Нажмите «Обновить».');}}
  finally{if(!signal.aborted)setListReading(false);}
 }
 async function run(fn:(signal:AbortSignal)=>Promise<unknown>,write=false){
  if(!active.current||inFlight.current)return;
  const controller=new AbortController();
  inFlight.current=controller;setBusy(true);setMsg('');
  try{await fn(controller.signal);}catch(error){if(!controller.signal.aborted){
   if(write)setFresh(false);
   setMsg(write&&error instanceof ApiError&&error.status===409&&error.code==='truck_already_coupled'
     ?'Тягач уже сцеплен с другим прицепом. Обновите список и сначала расцепите другой прицеп.'
     :write?'Не удалось подтвердить операцию. Обновите список перед повтором.':'Не удалось загрузить историю сцепок. Повторите попытку.');
  }}
  finally{if(inFlight.current===controller){
    inFlight.current=null;setBusy(false);
    if(pendingReconnect.current){pendingReconnect.current=false;refreshOnReconnect.current();}
  }}
 }
 refreshOnReconnect.current=()=>{void run(load);};
 function patchHistory(id:string,patch:(previous:CouplingHistory)=>CouplingHistory){
   setHistories(old=>({...old,[id]:patch(old[id]??emptyHistory)}));
 }
 function closeHistory(id:string){
   setHistories(old=>{const next={...old};delete next[id];return next;});
 }
 function openHistory(id:string,after:string|null,trigger:HTMLElement,retrying=false){
   if(!active.current||inFlight.current)return;
   historyFocus.current={id,origin:trigger};
   patchHistory(id,old=>({...old,error:'',loading:true,retryAfter:after,retrying}));
   void run(async signal=>{
    try{
     const target=endpoint+'/'+id+'/couplings'+(after?'?after='+encodeURIComponent(after):'');
     const r=await api<{items:Coupling[],next?:string|null}>('GET',target,undefined,{signal});
     if(signal.aborted)return;
     if(!Array.isArray(r?.items))throw Error('Invalid coupling history');
     patchHistory(id,old=>({...old,
       items:after?[...old.items,...r.items.filter(row=>!old.items.some(x=>x.id===row.id))]:r.items,
       next:typeof r.next==='string'?r.next:null,stale:false,loaded:true,loading:false,retrying:false}));
    }catch(error){
     if(signal.aborted)return;
     const moved=error instanceof ApiError&&error.status===409;
     patchHistory(id,old=>({...old,loading:false,retrying:false,
       error:moved?'История изменилась. Перечитайте с начала.':'Не удалось загрузить историю сцепок.',
       ...(moved?{retryAfter:null,stale:true,next:null}:{})}));
    }
   });
 }
 const writeDisabled=busy||!fresh;
 useEffect(()=>{
  active.current=true;
  const onSession=()=>{
   active.current=false;inFlight.current?.abort();inFlight.current=null;
   pendingReconnect.current=false;setListReading(false);setListNotice('');
   setRows([]);setLoaded(false);setFresh(false);setBusy(false);setMsg('');
   editFocus.current=null;editOrigin.current=null;setQuery('');setEditing(null);setForm(blank);setArchived(false);setCoupling(null);setTruckId('');setHistories({});historyFocus.current=null;focusCoupling.current=null;couplingOrigin.current=null;setArchiveNotice('');
   setSessionEnded(true);
  };
  window.addEventListener('traksos-auth-session-change',onSession);
  const stop=onEvent(event=>{
   if(event.type!=='connection_restored'||event.reconnected!==true||!active.current)return;
   setFresh(false);
   if(inFlight.current){pendingReconnect.current=true;return;}
   refreshOnReconnect.current();
  });
  void run(load);
  return ()=>{active.current=false;pendingReconnect.current=false;inFlight.current?.abort();inFlight.current=null;stop?.();window.removeEventListener('traksos-auth-session-change',onSession);};
 },[]);
 const invalidYear=!!form.year&&(!/^\d{4}$/.test(form.year)||Number(form.year)<1960||Number(form.year)>2100);
 // A fresh snapshot can invalidate a revision, not delete the person's inputs.
 const outdated=(t:Trailer)=>fresh&&!rows.some(next=>next.id===t.id&&next.revision===t.revision&&!next.archived_at);
 const editConflict=!!editing&&outdated(editing),couplingConflict=!!coupling&&outdated(coupling);
 const valid=form.brand.trim().length>0&&!invalidYear&&!editConflict;
 const trailerDraft=(t:Trailer)=>({brand:t.brand,model:t.model,year:t.year?.toString()??'',plate:t.plate});
 const edited=!!editing&&(Object.keys(form) as Array<keyof typeof form>).some(key=>form[key]!==trailerDraft(editing)[key]);
 function edit(t:Trailer,origin:HTMLButtonElement){
   if(editing?.id===t.id&&!editConflict){editorNavigation.current++;focusVisible(editor.current);return;}
   const addingDraft=!editing&&Object.values(form).some(v=>v.trim());
   if((edited||addingDraft)&&!window.confirm('Отбросить несохранённые изменения прицепа?'))return;
   editorNavigation.current++;editOrigin.current=origin;editFocus.current='editor';setEditing(t);setForm(trailerDraft(t));
 }
 function cancelEdit(){
   if(edited&&!window.confirm('Отбросить несохранённые изменения прицепа?'))return;
   editFocus.current='return';setEditing(null);setForm(blank);
 }
 const occupiedBy=(id:string)=>rows.find(t=>!t.archived_at&&t.id!==coupling?.id&&t.truck_id===id);
 const couplingChanged=!!coupling&&truckId!==(coupling.truck_id??'');
 const missingTruckChoice=!!truckId&&!trucks.some(v=>v.id===truckId);
 function editCoupling(t:Trailer,origin:HTMLButtonElement){
   if(coupling?.id===t.id&&!couplingConflict){editorNavigation.current++;focusVisible(couplingSelect.current);return;}
   if(couplingChanged&&!window.confirm('Отбросить несохранённый выбор тягача?'))return;
   editorNavigation.current++;couplingOrigin.current=origin;focusCoupling.current='editor';setCoupling(t);setTruckId(t.truck_id??'');
 }
 function cancelCoupling(){
   if(couplingChanged&&!window.confirm('Отбросить несохранённый выбор тягача?'))return;
   focusCoupling.current='return';setCoupling(null);setTruckId('');
 }
 if(sessionEnded)return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p role="status">Сессия изменилась. Откройте раздел снова.</p></section>;
 return <section className="card stack"><h2>Прицепы и полуприцепы</h2><p className="note">Отдельные карточки, независимо от тягача и смены госномера.</p>
  <div className="row"><button type="button" className="btn ghost small" ref={refreshButton} aria-disabled={busy} onClick={()=>void run(load)}>Обновить</button>{!readOnly&&<label><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/> Показать архив</label>}</div>
  {listReading&&loaded&&<p role="status">Сверяем список прицепов…</p>}
  {listNotice&&<p role="alert">{listNotice}</p>}
  {loaded&&!fresh&&!listReading&&!listNotice&&<p role="status">Состояние прицепов не подтверждено. Обновите список.</p>}
  {couplingConflict&&<p role="alert">Сцепка изменилась. Прежний выбор не отправлен; откройте карточку заново после отмены.</p>}
  {couplingConflict&&!visibleRows.some(t=>t.id===coupling?.id)&&<button type="button" className="btn ghost small" onClick={cancelCoupling}>Отменить прежний выбор сцепки</button>}
  <label>Поиск прицепов<input ref={search} type="search" className="field" placeholder="Марка, модель, госномер или год"
    value={query} onChange={e=>setQuery(e.target.value)}/></label>
  {archiveNotice&&<p ref={archiveStatus} tabIndex={-1} role="status">{archiveNotice}</p>}
  {missingLinkedTrailer&&<div className="card stack"><p ref={missingLinkStatus} tabIndex={-1} role="status">Прицеп по ссылке не найден в доступном списке.</p>
    <a className="btn ghost small" href="#/garage">К списку в гараже</a></div>}
  {!loaded&&busy&&<p role="status">Загрузка прицепов…</p>}
  {loaded&&fresh&&!visibleRows.length&&<p role="status">{query.trim()&&eligibleRows.length?'Прицепы по этому запросу не найдены.':rows.length?'Активных прицепов нет.':'Прицепы ещё не добавлены.'}</p>}
  {visibleRows.map(t=>{const history=histories[t.id];return <div key={t.id} id={'garage-trailer-'+t.id} className="card stack"><b>{t.brand} {t.model} {t.year??''}</b><span>{t.plate||'Без номера'} {t.archived_at?' · В архиве':''}</span>
    {t.archived_at&&t.id===focusTrailerId&&!archived&&<p className="note">Архивная карточка открыта по прямой ссылке. Остальные архивные прицепы скрыты.</p>}
    <a className="btn ghost small" href={'#/mini-diagnostic/trailer-'+encodeURIComponent(t.id)} aria-label={'История диагностик прицепа '+[t.brand,t.model,t.plate].filter(Boolean).join(' ')}>История диагностик прицепа</a>
    {!readOnly&&<div className="row">{!t.archived_at&&<a className="btn ghost small" href={'#/shop?trailerId='+encodeURIComponent(t.id)}>Запчасти для прицепа</a>}<a className="btn ghost small" href={'#/shop/history/trailer-'+encodeURIComponent(t.id)}>История покупок</a></div>}
    {!t.archived_at&&<a className="btn ghost small" href={'#/services?trailerId='+encodeURIComponent(t.id)}>Записать прицеп на СТО</a>}
    <TrailerTimeline id={t.id}/>
    <p>{t.truck_label?'Сцепка: '+t.truck_label:'Без сцепки'}{!fresh&&' · по последнему чтению'}</p>
    {!readOnly&&<><div className="row">
      {!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} onClick={e=>editCoupling(t,e.currentTarget)}>Изменить сцепку</button>}
      <button type="button" className="btn ghost small" aria-disabled={busy||undefined} aria-expanded={!!history} aria-controls={history?'trailer-couplings-'+t.id:undefined} onClick={e=>{
        if(busy)return;
        if(history){closeHistory(t.id);return;}
        openHistory(t.id,null,e.currentTarget);
      }}>{history?'Свернуть историю сцепок':'История сцепок'}</button></div>
      {coupling?.id===t.id&&<div className="stack"><label>Тягач<select ref={couplingSelect} className="field" value={truckId} disabled={writeDisabled||couplingConflict} onChange={e=>setTruckId(e.target.value)}>
       <option value="">Без сцепки</option>
       {missingTruckChoice&&<option value={truckId} disabled>{truckId===t.truck_id
         ?(t.truck_label?'Текущая сцепка: '+t.truck_label:'Текущий тягач')+' · нет в текущем списке'
         :'Ранее выбранный тягач — нет в текущем списке'}</option>}
       {trucks.map(v=>{
        const occupied=!!occupiedBy(v.id)&&v.id!==t.truck_id;
        return <option key={v.id} value={v.id} disabled={occupied}>{[v.brand,v.model,v.plate].filter(Boolean).join(' · ')}{occupied?' · в другой сцепке':''}</option>;
       })}</select></label>
       <button type="button" className="btn" disabled={writeDisabled||couplingConflict||!couplingChanged||missingTruckChoice||!!occupiedBy(truckId)} onClick={()=>{if(writeDisabled||couplingConflict||!couplingChanged||missingTruckChoice||occupiedBy(truckId))return;void run(async signal=>{await api('POST',endpoint+'/'+t.id+'/coupling',{truckId:truckId||null,revision:t.revision},{signal});if(signal.aborted)return;setCoupling(null);await load(signal,true);},true);}}>Сохранить сцепку</button>
       <button type="button" className="btn ghost" disabled={busy} onClick={cancelCoupling}>Отмена</button></div>}
      {history&&<section id={'trailer-couplings-'+t.id} className="stack" tabIndex={-1} aria-label="История сцепок">
       {history.loading&&<p role="status">Загружаем историю сцепок…</p>}
       {history.stale&&<p role="status">История не сверена после обновления карточки.</p>}
       {history.error&&<p role="alert">{history.error}</p>}
       {(history.error||history.stale||history.retrying)&&<button type="button" className="btn ghost small" aria-disabled={busy||undefined} onClick={e=>{if(!busy)openHistory(t.id,history.error?history.retryAfter:null,e.currentTarget,true);}}>Повторить загрузку истории</button>}
       {history.loaded&&!history.loading&&!history.error&&!history.stale&&history.items.length===0&&<p>Истории пока нет.</p>}
       {history.items.map(h=><p key={h.id}>{h.truck_label||'Тягач недоступен'} · {new Date(h.started_at).toLocaleString('ru-RU')} — {h.ended_at?new Date(h.ended_at).toLocaleString('ru-RU'):history.stale?'на момент предыдущего чтения':'сейчас'}</p>)}
       {history.next&&!history.stale&&!history.error&&<button type="button" className="btn ghost small" aria-disabled={busy||undefined} onClick={e=>{if(!busy)openHistory(t.id,history.next,e.currentTarget);}}>Показать более ранние сцепки</button>}
      </section>}

    <div className="row">{!t.archived_at&&<button type="button" className="btn ghost small" disabled={writeDisabled} onClick={e=>edit(t,e.currentTarget)}>Изменить</button>}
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
  </div>;})}
  {!readOnly&&<form className="stack" onSubmit={e=>{e.preventDefault();if(!valid||writeDisabled)return;void run(async signal=>{
    const body={brand:form.brand.trim(),model:form.model.trim(),year:form.year?Number(form.year):null,plate:form.plate.trim()};
    if(editing)await api('PATCH',endpoint+'/'+editing.id,{...body,revision:editing.revision},{signal});else await api('POST',endpoint,body,{signal});
    if(signal.aborted)return;setForm(blank);setEditing(null);await load(signal,true);
  },true);}}>
   <h3 ref={editor} tabIndex={-1}>{editing?'Редактировать прицеп':'Добавить прицеп'}</h3>
   {editConflict&&<p role="alert">Карточка изменилась. Черновик сохранён в форме, но не отправлен. Скопируйте нужные поля и откройте актуальную карточку заново.</p>}
   <label>Марка<input className="field" maxLength={80} value={form.brand} onChange={e=>setForm({...form,brand:e.target.value})} required disabled={busy}/></label>
   <label>Модель<input className="field" maxLength={80} value={form.model} onChange={e=>setForm({...form,model:e.target.value})} disabled={busy}/></label>
   <label>Год<input className="field" inputMode="numeric" maxLength={5} value={form.year} onChange={e=>setForm({...form,year:e.target.value})}
     aria-invalid={invalidYear||undefined} aria-describedby="garage-trailer-year-help" disabled={busy}/></label>
   <p className="note" id="garage-trailer-year-help">Год: от 1960 до 2100. Если неизвестен, оставьте поле пустым.</p>
   <label>Госномер<input className="field" maxLength={15} value={form.plate} onChange={e=>setForm({...form,plate:e.target.value})} disabled={busy}/></label>
   <button className="btn" disabled={!valid||writeDisabled}>Сохранить</button>{editing&&<button type="button" className="btn ghost" onClick={cancelEdit} disabled={busy}>Отмена</button>}
  </form>}{msg&&<p role="alert">{msg}</p>}
 </section>;
}
