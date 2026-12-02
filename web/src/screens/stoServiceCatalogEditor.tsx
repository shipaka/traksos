import React,{useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {get,getToken,post} from '../api.ts';
import {formatStoQuoteMoney,isStoQuoteFresh,STO_QUOTE_MAX_AGE_MS} from './stoCatalogQuoteView.ts';
import {archiveCatalogDraft,catalogDraft,decodeCatalogView,filterCatalogDraft,makeCatalogReplace,
  parseCatalogRubles,sameCatalogOwner,upsertCatalogDraft,type CatalogDraftItem,type CatalogOwnerScope,type CatalogView} from './stoServiceCatalogEditorModel.ts';
import {StoServiceCatalogSave,catalogSaveMatches} from './stoServiceCatalogSave.ts';
import {catalogDraftChanged,canRefreshCatalogDraft} from './stoServiceCatalogDraftFence.ts';

export type StoCatalogEditorCapability=Readonly<{
  coordinator:StoServiceCatalogSave;
  canRead:(scope:CatalogOwnerScope)=>boolean;
  canWrite:(scope:CatalogOwnerScope)=>boolean;
  onInvalidate:()=>void;
}>;
type Props={scope:CatalogOwnerScope;capability:StoCatalogEditorCapability};
type Form={id:string;name:string;unit:string;category:'work'|'parts';price:string;taxKind:'included'|'unknown'|'not_applicable';taxPrice:string};
const emptyForm=():Form=>({id:'',name:'',unit:'',category:'work',price:'',taxKind:'unknown',taxPrice:''});
const rawMoney=(n:number)=>String(BigInt(n)/100n)+','+String(BigInt(n)%100n).padStart(2,'0');
function fromItem(i:CatalogDraftItem):Form{
  return {id:i.id,name:i.name,unit:i.unit,category:i.category,price:rawMoney(i.grossUnitKopecks),
    taxKind:i.tax.kind,taxPrice:i.tax.kind==='included'?rawMoney(i.tax.unitTaxKopecks):''};
}
function allowed(p:Props,write=false){
  try{return sameCatalogOwner(p.scope,p.scope)&&!!getToken()&&navigator.onLine&&
    document.visibilityState==='visible'&&p.capability.canRead(p.scope)===true&&
    (!write||p.capability.canWrite(p.scope)===true);}catch{return false;}
}
const base=(s:CatalogOwnerScope)=>'/api/sto-service-catalog/'+encodeURIComponent(s.centerId);
export function StoServiceCatalogEditor(p:Props){
  const coordinator=p.capability.coordinator;
  const pending=useSyncExternalStore(coordinator.subscribe,coordinator.snapshot,()=>null);
  const [view,setView]=useState<CatalogView|null>(null),[draft,setDraft]=useState<CatalogDraftItem[]>([]);
  const [form,setForm]=useState<Form|null>(null),[archiveId,setArchiveId]=useState<string|null>(null);
  const [search,setSearch]=useState(''),[category,setCategory]=useState<'all'|'work'|'parts'>('all');
  const [archived,setArchived]=useState(false),[confirmed,setConfirmed]=useState(false);
  const [stale,setStale]=useState(false),[conflict,setConflict]=useState(false);
  const [phase,setPhase]=useState<'idle'|'loading'|'unavailable'>('idle'),[error,setError]=useState(false);
  const latest=useRef(p),generation=useRef(0),mounted=useRef(false),busy=useRef(false),bearerRef=useRef<string|null>(null);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  function clearDraft(){
    if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}
    bearerRef.current=null;
    if(mounted.current){setView(null);setDraft([]);setForm(null);setArchiveId(null);setConfirmed(false);setError(false);
      setSearch('');setCategory('all');setArchived(false);setStale(false);setConflict(false);}
  }
  function invalidate(){
    generation.current++;busy.current=false;clearDraft();
    if(mounted.current)setPhase('idle');
  }
  useLayoutEffect(()=>{
    const old=latest.current;latest.current=p;
    if(!sameCatalogOwner(old.scope,p.scope)||old.capability.coordinator!==coordinator||!allowed(p)||!allowed(p,true))invalidate();
  },[p]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const events=['blur','pagehide','offline','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(e=>window.addEventListener(e,invalidate));document.addEventListener('visibilitychange',invalidate);
    return ()=>{mounted.current=false;invalidate();events.forEach(e=>window.removeEventListener(e,invalidate));
      document.removeEventListener('visibilitychange',invalidate);};
  },[]);
  const current=(scope:CatalogOwnerScope,bearer:string,write=false)=>mounted.current&&getToken()===bearer&&
    sameCatalogOwner(scope,latest.current.scope)&&coordinator===latest.current.capability.coordinator&&allowed(latest.current,write);
  const dirty=!!view&&(!!form||!!archiveId||catalogDraftChanged(view,draft));
  const dirtyRef=useRef(false);dirtyRef.current=dirty;
  useLayoutEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(dirtyRef.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn);
  },[]);
  function expire(){setStale(true);setConfirmed(false);}
  async function load(){
    const live=latest.current,bearer=getToken();
    if(!bearer||!allowed(live)||busy.current||coordinator.snapshot()?.phase==='sending')return;
    const scope={...live.scope};
    const previous=dirty&&!coordinator.snapshot()&&view&&bearerRef.current===bearer&&sameCatalogOwner(view.scope,scope)?view:null;
    if(previous&&!allowed(live,true)){invalidate();return;}
    if(!previous)invalidate();else{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}expire();}
    busy.current=true;const g=++generation.current;setPhase('loading');
    try{
      const data=await get<unknown>(base(scope)+'/current');
      if(g!==generation.current||!current(scope,bearer,!!previous))return;
      const decoded=decodeCatalogView(data,scope,performance.now());
      if(previous&&!canRefreshCatalogDraft(scope,previous,decoded,performance.now())){
        setConflict(true);setStale(true);setPhase('idle');return;
      }
      bearerRef.current=bearer;setView(decoded);if(!previous)setDraft(catalogDraft(decoded));
      setStale(false);setConflict(false);setConfirmed(false);setPhase('idle');
      timer.current=setTimeout(expire,STO_QUOTE_MAX_AGE_MS);
    }catch{if(g===generation.current&&current(scope,bearer))setPhase('unavailable');}
    finally{if(g===generation.current){busy.current=false;if(!current(scope,bearer,!!previous))invalidate();}}
  }
  function usable(){
    return !stale&&!conflict&&!busy.current&&phase==='idle'&&view!==null&&bearerRef.current===getToken()&&sameCatalogOwner(view.scope,latest.current.scope)&&
      isStoQuoteFresh(view.receivedAt,performance.now())&&allowed(latest.current,true);
  }
  function applyForm(){
    if(!form||!usable()||coordinator.snapshot())return;
    try{
      const id=form.id||crypto.randomUUID();
      const tax=form.taxKind==='included'?{kind:'included',unitTaxKopecks:parseCatalogRubles(form.taxPrice)}:{kind:form.taxKind};
      const next=upsertCatalogDraft(draft,{id,name:form.name.trim(),unit:form.unit.trim(),category:form.category,
        grossUnitKopecks:parseCatalogRubles(form.price),tax,active:true});
      setDraft(next);setForm(null);setConfirmed(false);setError(false);
    }catch{setError(true);}
  }
  async function save(retry:boolean){
    const live=latest.current,bearer=getToken();
    if(!bearer||!allowed(live,true)||live.capability.coordinator!==coordinator)return;
    const scope={...live.scope};let attempt;
    try{
      if(retry)attempt=coordinator.retry(scope,confirmed);
      else{
        if(!view||!usable()||form||archiveId||typeof crypto.randomUUID!=='function')return;
        attempt=coordinator.begin(scope,view,performance.now(),draft,crypto.randomUUID(),confirmed);
      }
    }catch{setError(true);return;}
    invalidate();const g=generation.current;
    try{
      live.capability.onInvalidate();
      if(!current(scope,bearer,true)){coordinator.uncertain(attempt.attempt);return;}
      const ack=await post<unknown>(base(scope)+'/replace',attempt.body);
      if(g!==generation.current||!current(scope,bearer,true)){coordinator.uncertain(attempt.attempt);return;}
      coordinator.settle(attempt.attempt,ack,performance.now());
    }catch{coordinator.uncertain(attempt.attempt);}
  }
  if(!allowed(p))return null;
  const visible=view&&sameCatalogOwner(view.scope,p.scope)&&bearerRef.current===getToken()?view:null;
  if(pending&&!sameCatalogOwner(pending.scope,p.scope))return <span className="note">Сначала разрешите незавершённое сохранение каталога.</span>;
  const writable=allowed(p,true);
  const editable=writable&&!stale&&!conflict&&phase==='idle'&&!!visible&&isStoQuoteFresh(visible.receivedAt,performance.now());
  const rows=visible?filterCatalogDraft(writable?draft:catalogDraft(visible),search,category,archived):[];
  let canSave=false;
  try{if(editable&&visible&&!pending&&!form&&!archiveId&&confirmed)
    canSave=!!makeCatalogReplace(p.scope,visible,performance.now(),draft,'preview-request-001',true);}catch{/* invalid */}
  return <section className="card stack" aria-label="Справочник услуг и расценок СТО">
    <b>Собственный каталог СТО</b>
    <button className="btn ghost small" type="button" disabled={phase==='loading'||pending?.phase==='sending'} onClick={load}>
      {phase==='loading'?'Загрузка…':dirty?'Проверить версию без удаления черновика':'Обновить каталог'}</button>
    {!pending&&dirty&&<div className="stack"><span className="note" role="status">Есть несохранённые изменения. При выходе или потере доступа черновик будет очищен.</span>
      <button type="button" className="btn ghost small" disabled={phase==='loading'} onClick={()=>{invalidate();}}>Удалить несохранённый черновик</button></div>}
    {!pending&&visible&&stale&&<span className="note" role="alert">{conflict?'Версия каталога изменилась. Черновик сохранён только для просмотра; удалите его явно перед загрузкой новой версии.':'Срок проверки версии истёк. Проверьте версию перед продолжением редактирования.'}</span>}
    {phase==='unavailable'&&<span className="note" role="alert">Каталог недоступен.</span>}
    {pending?<>
      {pending.phase==='sending'?<span role="status">Ожидаем подтверждение сохранения…</span>:
        pending.phase==='uncertain'?<div className="stack">
          <span className="note" role="alert">Результат неизвестен. Повтор той же команды может сохранить каталог сейчас.</span>
          <span>Версия {pending.body.expectedVersion+1}, позиций: {pending.body.items.length}</span>
          {writable&&<><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Подтверждаю повтор того же сохранения.</label>
            <button type="button" className="btn ghost small" disabled={!confirmed} onClick={()=>save(true)}>Повторить сохранение</button></>}
        </div>:<div className="stack"><span role="status">Сервер подтвердил сохранение. Обновите каталог для сверки.</span>
          <button type="button" className="btn ghost small" disabled={!editable||!visible||!catalogSaveMatches(pending,p.scope,visible,performance.now())}
            onClick={()=>{if(visible&&usable())coordinator.reconcile(p.scope,visible,performance.now());}}>Подтвердить обновлённый каталог</button>
          {visible&&!catalogSaveMatches(pending,p.scope,visible,performance.now())&&<span className="note">Точная версия не подтверждена. Новые изменения заблокированы.</span>}
        </div>}
    </>:visible?<>
      <span>{visible.version===0?'Каталог ещё не создан':'Версия '+visible.version} · {writable?draft.length:visible.items.length} позиций</span>
      <label>Поиск<input value={search} maxLength={240} onChange={e=>setSearch(e.target.value)}/></label>
      <label>Категория<select value={category} onChange={e=>setCategory(e.target.value as typeof category)}>
        <option value="all">Все</option><option value="work">Работы</option><option value="parts">Запчасти</option></select></label>
      <label><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>Показывать архив</label>
      {rows.length===0&&<span className="note">Нет подходящих позиций.</span>}
      {rows.map(i=><div key={i.id} className="stack">
        <b>{i.name}</b><span>{i.category==='work'?'Работа':'Запчасть'} · {formatStoQuoteMoney(i.grossUnitKopecks)}/{i.unit}</span>
        <span className="note">{!i.active?'Архив · ':''}{i.tax.kind==='included'?'Включённый налог: '+formatStoQuoteMoney(i.tax.unitTaxKopecks):
          i.tax.kind==='unknown'?'Налоговая разбивка неизвестна':'Налог не применяется'}</span>
        {editable&&i.active&&<><button className="btn ghost small" type="button" onClick={()=>{setForm(fromItem(i));setArchiveId(null);setConfirmed(false);}}>Редактировать</button>
          <button className="btn ghost small" type="button" onClick={()=>{setArchiveId(i.id);setForm(null);setConfirmed(false);}}>В архив</button></>}
        {editable&&archiveId===i.id&&<><span>Архивную позицию нельзя восстановить под тем же ID.</span>
          <button className="btn ghost small" type="button" onClick={()=>{if(usable()){setDraft(archiveCatalogDraft(draft,i.id));setArchiveId(null);setConfirmed(false);}}}>Подтвердить архивирование</button>
          <button className="btn ghost small" type="button" onClick={()=>setArchiveId(null)}>Отмена</button></>}
      </div>)}
      {editable&&<>
        <button className="btn ghost small" type="button" disabled={draft.length>=1000} onClick={()=>{setForm(emptyForm());setArchiveId(null);setConfirmed(false);}}>Добавить позицию</button>
        {form&&<div className="stack">
          <label>Название<input maxLength={240} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
          <label>Единица<input maxLength={240} value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}/></label>
          <label>Тип<select value={form.category} onChange={e=>setForm({...form,category:e.target.value as Form['category']})}>
            <option value="work">Работа</option><option value="parts">Запчасть</option></select></label>
          <label>Цена за единицу, ₽<input inputMode="decimal" value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></label>
          <label>Налог<select value={form.taxKind} onChange={e=>setForm({...form,taxKind:e.target.value as Form['taxKind'],taxPrice:''})}>
            <option value="unknown">Разбивка неизвестна</option><option value="included">Включён в цену</option><option value="not_applicable">Не применяется</option></select></label>
          {form.taxKind==='included'&&<label>Включённый налог за единицу, ₽<input inputMode="decimal" value={form.taxPrice} onChange={e=>setForm({...form,taxPrice:e.target.value})}/></label>}
          <button className="btn" type="button" onClick={applyForm}>Добавить изменения в черновик</button>
          <button className="btn ghost small" type="button" onClick={()=>{setForm(null);setError(false);}}>Отмена</button>
        </div>}
        <label><input type="checkbox" checked={confirmed} disabled={!!form||!!archiveId} onChange={e=>setConfirmed(e.target.checked)}/>
          Подтверждаю сохранение новой полной версии каталога. Отправленные сметы не изменятся.</label>
        <button className="btn" type="button" disabled={!canSave} onClick={()=>save(false)}>Сохранить каталог</button>
        <span className="note">Через 30 секунд требуется повторная ручная проверка версии. До повторной проверки сохранение недоступно; черновик не удаляется по таймеру.</span>
      </>}
    </>:<span className="note">Загрузите актуальную версию каталога.</span>}
    {error&&<span className="note" role="alert">Проверьте значения, актуальность версии и размер каталога.</span>}
  </section>;
}
