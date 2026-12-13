import {useEffect,useRef,useState} from 'react';
import {ApiError,get,getToken,post,put} from '../api.ts';
import {useMe} from '../ui.tsx';
import {sameTemplateDraft,templateMatches,templateQuantityValid,templateTime} from './masterTemplatePresentation20261209.ts';

const path='/api/master/work-templates';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Draft={title:string;unit:string;quantityMilli:number;referenceUnitPriceKopecks:number|null};
type Revision=Draft & {templateId:string;revision:number;archived:boolean;createdAt:string};
type Form={title:string;unit:string;quantity:string;price:string};
type Mutation={kind:'create';id:string;draft:Draft}|{kind:'edit';id:string;expectedRevision:number;draft:Draft}|{kind:'archive';id:string;expectedRevision:number};
const emptyForm=():Form=>({title:'',unit:'работа',quantity:'1',price:''});
function decimal(s:string,places:number,max:number){
  const value=s.trim().replace(',','.');
  if(!new RegExp('^\\d+(?:\\.\\d{1,'+places+'})?$').test(value)||value.length>18)throw Error('invalid');
  const [whole,fraction='']=value.split('.');
  const n=Number(whole)*10**places+Number(fraction.padEnd(places,'0'));
  if(!Number.isSafeInteger(n)||n<0||n>max)throw Error('invalid');
  return n;
}
function draft(f:Form):Draft{
  const title=f.title.trim(),unit=f.unit.trim(),quantityMilli=decimal(f.quantity,3,1000000);
  if(title.length<2||title.length>80||unit.length<1||unit.length>24||quantityMilli<1||/[\u0000-\u001f\u007f]/.test(title+unit))throw Error('invalid');
  return {title,unit,quantityMilli,referenceUnitPriceKopecks:f.price.trim()===''?null:decimal(f.price,2,100000000)};
}
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
function row(v:unknown):Revision{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid response');
  const x=v as Record<string,unknown>;
  if(typeof x.templateId!=='string'||!uuid.test(x.templateId)||!integer(x.revision,1,2147483647)||
     typeof x.title!=='string'||x.title.length<2||x.title.length>80||typeof x.unit!=='string'||x.unit.length<1||x.unit.length>24||
     !integer(x.quantityMilli,1,1000000)||(x.referenceUnitPriceKopecks!==null&&!integer(x.referenceUnitPriceKopecks,0,100000000))||
     typeof x.archived!=='boolean'||typeof x.createdAt!=='string'||!Number.isFinite(Date.parse(x.createdAt)))throw Error('invalid response');
  return {templateId:x.templateId,revision:x.revision,title:x.title,unit:x.unit,quantityMilli:x.quantityMilli,
    referenceUnitPriceKopecks:x.referenceUnitPriceKopecks,archived:x.archived,createdAt:x.createdAt};
}
function list(v:unknown){
  if(!Array.isArray(v)||v.length>100)throw Error('invalid response');
  const rows=v.map(row);
  if(rows.some(x=>x.archived)||new Set(rows.map(x=>x.templateId)).size!==rows.length)throw Error('invalid response');
  return rows;
}
function newId(){
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const hex=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
const display=(n:number,places:number)=>(n/10**places).toLocaleString('ru-RU',{maximumFractionDigits:places,useGrouping:false});
const formOf=(r:Revision):Form=>({title:r.title,unit:r.unit,quantity:display(r.quantityMilli,3),price:r.referenceUnitPriceKopecks===null?'':display(r.referenceUnitPriceKopecks,2)});
function caption(r:Revision){return display(r.quantityMilli,3)+' '+r.unit+' · '+(r.referenceUnitPriceKopecks===null?'без справочной цены':display(r.referenceUnitPriceKopecks,2)+' ₽ за единицу (справочно)');}

/** Mount only in the master cabinet. No automatic requests or order mutations. */
export function MasterWorkTemplates(){
  const {me,mode}=useMe();
  const token=getToken();
  if(mode!=='performer'||!me?.roles.includes('master')||me.performer?.kind!=='master'||!token||!('masterWorkTemplatesEnabled' in me)||me.masterWorkTemplatesEnabled!==true)return null;
  return <ForSession key={me.id+':'+token} token={token}/>;
}
function ForSession({token}:{token:string}){
  const [rows,setRows]=useState<Revision[]|null>(null);
  const [archivePage,setArchivePage]=useState<{items:Revision[];next:string|null}|null>(null);
  const [form,setForm]=useState<Form>(emptyForm);
  const [query,setQuery]=useState('');
  const [quantityError,setQuantityError]=useState(false);
  const [nameConflict,setNameConflict]=useState(false);
  const [revisionConflict,setRevisionConflict]=useState<string|null>(null);
  const [refreshNeeded,setRefreshNeeded]=useState(false);
  const nameInput=useRef<HTMLInputElement>(null);
  const [archiveCursors,setArchiveCursors]=useState<(string|undefined)[]>([undefined]);
  const [archiveRetry,setArchiveRetry]=useState<{after:string|undefined;cursors:(string|undefined)[]}|null>(null);
  const [historyRetry,setHistoryRetry]=useState<{id:string;title:string;source:'active'|'archive';next?:number}|null>(null);
  const formHeading=useRef<HTMLElement>(null),confirmHeading=useRef<HTMLElement>(null),quantityInput=useRef<HTMLInputElement>(null);
  const focusForm=useRef(false),focusConfirm=useRef(false);
  const editOrigin=useRef<string|null>(null),archiveOrigin=useRef<string|null>(null);
  useEffect(()=>{if(focusForm.current){focusForm.current=false;formHeading.current?.focus();}});
  useEffect(()=>{if(focusConfirm.current){focusConfirm.current=false;confirmHeading.current?.focus();}});
  const [edit,setEdit]=useState<Revision|null>(null);
  const [confirm,setConfirm]=useState<Revision|null>(null);
  const [history,setHistory]=useState<{id:string;title:string;source:'active'|'archive';items:Revision[];next:number|null}|null>(null);
  const historyHeading=useRef<HTMLElement>(null);
  useEffect(()=>{if(history)historyHeading.current?.focus();},[history?.id,history?.source]);
  const [pending,setPending]=useState<Mutation|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const focusRead=useRef<string|null>(null);
  useEffect(()=>{
    if(busy||pending||!focusRead.current)return;
    const id=focusRead.current;
    focusRead.current=null;
    document.getElementById(id)?.focus();
  });
  const active=useRef(true),running=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const valid=()=>active.current&&getToken()===token;
  function begin(){if(running.current||!valid())return false;running.current=true;setBusy(true);setError('');setNotice('');return true;}
  function end(){running.current=false;if(valid())setBusy(false);}
  function reset(){setForm(emptyForm());setEdit(null);setConfirm(null);setQuantityError(false);setNameConflict(false);setRevisionConflict(null);}
  const dirty=()=>{const initial=edit?formOf(edit):emptyForm();return Object.keys(initial).some(k=>form[k as keyof Form]!==initial[k as keyof Form]);};
  const canDiscard=()=>!dirty()||window.confirm('Сбросить несохранённые изменения шаблона?');
  function restore(id:string|null){if(id)requestAnimationFrame(()=>document.getElementById(id)?.focus());}
  function cancelEdit(){if(!canDiscard())return;reset();restore(editOrigin.current);}
  function openEdit(r:Revision){if(!canDiscard())return;editOrigin.current='template-edit-'+r.templateId;focusForm.current=true;setEdit(r);setForm(formOf(r));setQuantityError(false);setNameConflict(false);setRevisionConflict(null);setConfirm(null);}
  function openArchiveConfirm(r:Revision){archiveOrigin.current='template-archive-'+r.templateId;focusConfirm.current=true;setConfirm(r);}
  async function loadRows(){const data=list(await get<unknown>(path));if(valid())setRows(data);}
  async function load(){
    if(pending||running.current||!canDiscard()||!begin())return;
    try{await loadRows();if(valid()){focusRead.current="work-templates-active-title";setRefreshNeeded(false);reset();setHistory(null);setHistoryRetry(null);}}
    catch{if(valid()){focusRead.current='work-templates-load';setRows(null);setArchivePage(null);setHistory(null);reset();setError('Не удалось загрузить шаблоны. Повторите запрос.');}}
    finally{end();}
  }
  async function refreshListOnly(){
    if(pending||running.current||!valid())return;
    running.current=true;setBusy(true);setError('');
    try{await loadRows();if(valid()){focusRead.current=dirty()?"work-templates-editor-title":"work-templates-active-title";setRefreshNeeded(false);}}
    catch(e){if(valid()){
      if(e instanceof ApiError&&[401,403].includes(e.status)){setRows(null);setArchivePage(null);setHistory(null);setHistoryRetry(null);setArchiveRetry(null);reset();setRefreshNeeded(false);}
      else{setRefreshNeeded(true);setError('Список не обновился. Повторите только чтение.');}
    }}finally{end();}
  }
  async function loadArchive(after?:string,cursors:(string|undefined)[]=[undefined]){
    if(pending||!begin())return;
    try{
      const data=await get<unknown>(path+'/archive'+(after?'?afterTemplateId='+encodeURIComponent(after):''));
      if(!data||typeof data!=='object')throw Error('invalid response');
      const x=data as {items?:unknown;nextAfter?:unknown};
      if(!Array.isArray(x.items)||x.items.length>50||
        (x.nextAfter!==null&&(typeof x.nextAfter!=='string'||!uuid.test(x.nextAfter))))throw Error('invalid response');
      const items=x.items.map(row);
      if(items.some((r,i)=>!r.archived||(i>0&&r.templateId.toLowerCase()<=items[i-1].templateId.toLowerCase())||
        (after!==undefined&&r.templateId.toLowerCase()<=after.toLowerCase()))||
        (x.nextAfter!==null&&(!items.length||x.nextAfter!==items[items.length-1].templateId)))throw Error('invalid response');
      if(valid()){focusRead.current="work-templates-archive-title";setArchivePage({items,next:x.nextAfter as string|null});setArchiveCursors(cursors);setArchiveRetry(null);setHistory(old=>old?.source==='archive'?null:old);setHistoryRetry(old=>old?.source==='archive'?null:old);}
    }catch(e){if(valid()){
      if(e instanceof ApiError&&[401,403].includes(e.status)){setArchivePage(null);setHistory(null);setRows(null);setArchiveRetry(null);setHistoryRetry(null);reset();}
      else if(e instanceof ApiError&&(e.status===0||e.status>=500)){focusRead.current='work-templates-retry-archive';setArchiveRetry({after,cursors});}
      else {focusRead.current='work-templates-load-archive';setArchivePage(null);setHistory(old=>old?.source==='archive'?null:old);setArchiveRetry(null);}
      setError('Не удалось загрузить страницу архива. '+(e instanceof ApiError&&(e.status===0||e.status>=500)?'Предыдущая страница не обновлена.':'Повторите запрос.'));
    }}finally{end();}
  }
  async function readHistory(id:string,title:string,source:'active'|'archive',next?:number){
    if(pending||!begin())return;
    try{
      const data=await get<unknown>(path+'/'+id+'/history'+(next===undefined?'':'?beforeRevision='+next));
      if(!data||typeof data!=='object')throw Error('invalid response');
      const x=data as {items?:unknown;nextBefore?:unknown};
      if(!Array.isArray(x.items)||x.items.length>50||(x.nextBefore!==null&&!integer(x.nextBefore,1,2147483646)))throw Error('invalid response');
      const items=x.items.map(row);
      if(items.some((r,i)=>r.templateId!==id||(i>0&&r.revision>=items[i-1].revision)||(next!==undefined&&r.revision>=next))||
        (x.nextBefore!==null&&(!items.length||x.nextBefore!==items[items.length-1].revision)))throw Error('invalid response');
      if(valid()){focusRead.current="work-templates-history-title";setHistory(old=>({id,title,source,items:next!==undefined&&old?.id===id?[...old.items,...items]:items,next:x.nextBefore as number|null}));setHistoryRetry(null);}
    }catch(e){if(valid()){if(e instanceof ApiError&&[401,403].includes(e.status)){setHistory(null);setHistoryRetry(null);setArchiveRetry(null);if(!keepEditor)setRows(null);else setRows(current=>current?.filter(r=>r.templateId!==m.id)??null);setArchivePage(null);reset();}else if(e instanceof ApiError&&(e.status===0||e.status>=500)){focusRead.current="work-templates-retry-history";setHistoryRetry({id,title,source,next});}else{setHistory(null);setHistoryRetry(null);}setError('Не удалось загрузить историю.');}}finally{end();}
  }
  async function send(m:Mutation){
    if(!begin())return;
    const keepEditor=m.kind==='archive'&&(edit?edit.templateId!==m.id:dirty());
    setPending(m);
    try{
      const result=m.kind==='create'?await post<unknown>(path,{templateId:m.id,draft:m.draft}):
        m.kind==='edit'?await put<unknown>(path+'/'+m.id,{expectedRevision:m.expectedRevision,draft:m.draft}):
        await post<unknown>(path+'/'+m.id+'/archive',{expectedRevision:m.expectedRevision});
      if(!result||typeof result!=='object')throw Error('invalid response');
      const x=result as {revision?:unknown;replayed?:unknown};
      const saved=row(x.revision);
      if(typeof x.replayed!=='boolean'||saved.templateId!==m.id||saved.revision!==(m.kind==='create'?1:m.expectedRevision+1)||saved.archived!==(m.kind==='archive'))throw Error('invalid response');
      if(m.kind!=='archive'&&(saved.title!==m.draft.title||saved.unit!==m.draft.unit||saved.quantityMilli!==m.draft.quantityMilli||saved.referenceUnitPriceKopecks!==m.draft.referenceUnitPriceKopecks))throw Error('invalid response');
      if(!valid())return;
      setPending(null);
      if(keepEditor){setConfirm(null);focusRead.current='work-templates-editor-title';}
      else reset();
      setHistory(old=>keepEditor&&old?.source==='active'&&old.id!==m.id?old:null);
      setHistoryRetry(old=>keepEditor&&old?.source==='active'&&old.id!==m.id?old:null);
      setArchiveRetry(null);setRows(null);setArchivePage(null);
      setNotice(m.kind==='archive'?'Шаблон в архиве.':'Шаблон сохранён.');
      try{await loadRows();if(valid())setRefreshNeeded(false);}catch(e){if(valid()){
        const accessLost=e instanceof ApiError&&[401,403].includes(e.status);
        if(accessLost){setRows(null);reset();setHistory(null);setHistoryRetry(null);focusRead.current='work-templates-load';}
        else focusRead.current='work-templates-refresh';
        setRefreshNeeded(!accessLost);
        setError('Изменение подтверждено, но список не обновился. Повторите только чтение.');
      }}
    }catch(e){
      if(!valid())return;
      if(e instanceof ApiError&&e.status===409&&e.code==='template_duplicate_name'&&m.kind!=='archive'){
        setPending(null);setNameConflict(true);setError('Такое название уже есть. Исправьте его.');requestAnimationFrame(()=>nameInput.current?.focus());
      }else if(e instanceof ApiError&&e.status===409&&e.code==='template_revision_conflict'&&m.kind==='edit'){
        setPending(null);setRevisionConflict(m.id);setRows(null);
        setError('Версия шаблона изменилась. Сравните актуальную версию со своим черновиком.');
        try{await loadRows();if(valid())setRefreshNeeded(false);}
        catch(readError){if(valid()){
          if(readError instanceof ApiError&&[401,403].includes(readError.status)){setRows(null);setArchivePage(null);setHistory(null);setHistoryRetry(null);setArchiveRetry(null);reset();setRefreshNeeded(false);}
          else{setRefreshNeeded(true);setError('Не удалось получить актуальную версию. Черновик сохранён на экране; повторите чтение.');}
        }}
      }else if(e instanceof ApiError&&[400,403,404,409].includes(e.status)&&e.code!=='session_changed'){
        setPending(null);
        if(keepEditor&&e.status!==403){
          setRows(null);setConfirm(null);setRefreshNeeded(true);focusRead.current='work-templates-refresh';
        }else{setRows(null);setArchivePage(null);setHistory(null);setArchiveRetry(null);setHistoryRetry(null);reset();}
        setError('Изменение отклонено. Обновите список перед новой попыткой.');
      }else setError('Ответ не подтверждён. Повторите именно этот запрос, не создавая новый шаблон.');
    }finally{end();}
  }
  const disabled=busy||!!pending;
  function save(){
    if(revisionConflict||nameConflict||refreshNeeded)return;
    if(!edit&&(rows===null||rows.length>=100))return;
    if(!templateQuantityValid(form.quantity)){setQuantityError(true);quantityInput.current?.focus();return;}
    try{const d=draft(form);if(edit&&sameTemplateDraft(edit,d)){setNotice('Изменений нет. Новая версия не создана.');return;}void send(edit?{kind:'edit',id:edit.templateId,expectedRevision:edit.revision,draft:d}:{kind:'create',id:newId(),draft:d});}
    catch{setError('Проверьте название, единицу, количество (до 1000) и справочную цену (до 1 000 000 ₽).');}
  }
  return <section className="stack masterWorkTemplates" aria-label="Личные шаблоны работ">
    <div className="card">
      <b>Личные шаблоны работ</b>
      <p className="note">Черновики описаний работ. Справочная цена не меняет тариф, расчёт заявки или фактическую оплату.</p>
      {rows===null&&<p className="note">Сначала загрузите активные шаблоны. После этого откроется форма создания.</p>}
      <button type="button" id="work-templates-load" className="btn" disabled={disabled} onClick={()=>void load()}>Загрузить шаблоны</button>
      <button type="button" id="work-templates-load-archive" className="btn" disabled={disabled} onClick={()=>void loadArchive()}>Загрузить архив</button>
      {busy&&<span role="status">Обработка…</span>}
      {error&&<span role="alert">{error}</span>}
      {notice&&<span role="status">{notice}</span>}
      {refreshNeeded&&<button type="button" id="work-templates-refresh" className="btn ghost" disabled={disabled} onClick={()=>void refreshListOnly()}>Повторить загрузку списка</button>}
      {pending&&<button type="button" className="btn" disabled={busy} onClick={()=>void send(pending)}>Повторить тот же запрос</button>}
    </div>
    {(rows!==null||revisionConflict!==null||(refreshNeeded&&(edit!==null||dirty())))&&<>
      {rows?.length===0&&<div className="card note">Активных шаблонов нет.</div>}
      {rows&&<span id="work-templates-active-title" tabIndex={-1} className="note">Активных шаблонов: {rows.length} из 100. {rows.length>=100?'Для создания нового архивируйте ненужный шаблон. Редактирование доступно.':''}</span>}
      <label>Поиск по названию или единице<input className="field" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {rows&&rows.length>0&&!rows.some(r=>templateMatches(r,query))&&<p className="note">Совпадений нет.</p>}
      {(rows??[]).filter(r=>templateMatches(r,query)).map(r=><div className="card" key={r.templateId}>
        <b>{r.title}</b><span className="note">{caption(r)} · версия {r.revision} · {templateTime(r.createdAt)}</span>
        <button type="button" className="btn" disabled={disabled} id={'template-edit-'+r.templateId} onClick={()=>openEdit(r)}>Редактировать {r.title}</button>
        <button type="button" className="btn" disabled={disabled} id={'template-history-active-'+r.templateId} onClick={()=>void readHistory(r.templateId,r.title,'active')}>История {r.title}</button>
        <button type="button" className="btn" disabled={disabled} id={'template-archive-'+r.templateId} onClick={()=>openArchiveConfirm(r)}>В архив {r.title}</button>
      </div>)}
      {confirm&&<div className="card"><b ref={confirmHeading} tabIndex={-1}>Архивировать «{confirm.title}», версия {confirm.revision}?</b><p className="note">Шаблон исчезнет из активного списка. История сохранится, архивный оригинал останется только для чтения.</p>
        <button type="button" className="btn" disabled={disabled} onClick={()=>void send({kind:'archive',id:confirm.templateId,expectedRevision:confirm.revision})}>Подтвердить архивирование</button>
        <button type="button" className="btn" disabled={disabled} onClick={()=>{setConfirm(null);restore(archiveOrigin.current);}}>Отмена</button></div>}
      <form className="card stack" onSubmit={e=>{e.preventDefault();if(!disabled)save();}}>
        <b id="work-templates-editor-title" ref={formHeading} tabIndex={-1}>{edit?'Редактирование: '+edit.title:'Новый шаблон'}</b>
        {revisionConflict&&<div className="card stack" role="status">
          <b>Конфликт версий · черновик не отправлен повторно</b>
          <span>Ваш черновик: версия {edit?.revision}, поля ниже.</span>
          {rows?.find(r=>r.templateId===revisionConflict)?(()=>{
            const latest=rows!.find(r=>r.templateId===revisionConflict)!;
            return <><b>Актуальная версия {latest.revision}: {latest.title}</b><span>{caption(latest)}</span>
              <button type="button" className="btn ghost" disabled={disabled} onClick={()=>{if(!edit)return;const original=formOf(edit),current=formOf(latest);const keys=Object.keys(original) as (keyof Form)[];const collisions=keys.filter(k=>form[k]!==original[k]&&current[k]!==original[k]&&current[k]!==form[k]);if(collisions.length&&!window.confirm('Изменились и ваши, и серверные значения полей: '+collisions.map(k=>({title:'название',unit:'единица',quantity:'количество',price:'цена'}[k])).join(', ')+'. Оставить ваш ввод в этих полях?'))return;setForm(Object.fromEntries(keys.map(k=>[k,form[k]===original[k]?current[k]:form[k]])) as Form);setEdit(latest);setRevisionConflict(null);setError('');setNotice('Неизменённые поля обновлены с сервера. Проверьте оставшийся черновик и отдельно нажмите «Сохранить шаблон».');}}>Использовать эту версию как основу черновика</button></>;
          })():<span>{rows===null?'Актуальная версия ещё не получена.':'Шаблон больше не активен. Перезапись недоступна.'}</span>}
        </div>}
        <label>Название<input ref={nameInput} aria-invalid={nameConflict} aria-describedby={nameConflict?'template-name-conflict':undefined} value={form.title} maxLength={80} disabled={disabled} onChange={e=>{setNameConflict(false);setForm({...form,title:e.target.value});}}/></label>
        {nameConflict&&<span id="template-name-conflict" role="alert">Такое название уже есть. Выберите другое.</span>}
        <label>Единица измерения<input value={form.unit} maxLength={24} disabled={disabled} onChange={e=>setForm({...form,unit:e.target.value})}/></label>
        <label>Количество<input ref={quantityInput} aria-invalid={quantityError} aria-describedby="template-quantity-hint" inputMode="decimal" value={form.quantity} maxLength={18} disabled={disabled} onChange={e=>{setQuantityError(false);setForm({...form,quantity:e.target.value});}}/></label><span id="template-quantity-hint" className={quantityError?'err':'note'}>Количество: от 0,001 до 1000, не более трёх знаков после запятой.</span>
        <label>Справочная цена за единицу, ₽ (необязательно)<input inputMode="decimal" value={form.price} maxLength={18} disabled={disabled} onChange={e=>setForm({...form,price:e.target.value})}/></label>
        <button type="submit" className="btn masterWorkTemplateSave" disabled={disabled||refreshNeeded||!!revisionConflict||nameConflict||(!edit&&(rows===null||rows.length>=100))}>Сохранить шаблон</button>
        {edit&&<button type="button" className="btn" disabled={disabled} onClick={cancelEdit}>Отменить редактирование</button>}
      </form>
    </>}
    {archivePage&&<section className="card stack" aria-label="Архив шаблонов">
      <b id="work-templates-archive-title" tabIndex={-1}>Архив шаблонов · страница {archiveCursors.length}</b><p className="note">Архивные работы доступны только для просмотра. Чтобы увидеть недавно архивированные шаблоны, загрузите архив снова.</p>
      {archivePage.items.length===0&&<span className="note">Архивных шаблонов на этой странице нет.</span>}
      {archivePage.items.map(r=><div className="stack" key={r.templateId}>
        <b>{r.title}</b><span className="note">{caption(r)} · архивная версия {r.revision}</span>
        <button type="button" className="btn" disabled={disabled} id={'template-history-archive-'+r.templateId} onClick={()=>void readHistory(r.templateId,r.title,'archive')}>История архивного шаблона {r.title}</button>
      </div>)}
      {archivePage.next!==null&&<button type="button" className="btn" disabled={disabled} onClick={()=>void loadArchive(archivePage.next!,[...archiveCursors,archivePage.next!])}>Следующая страница архива</button>}
      {archiveCursors.length>1&&<><button type="button" className="btn" disabled={disabled} onClick={()=>{const cursors=archiveCursors.slice(0,-1);void loadArchive(cursors[cursors.length-1],cursors);}}>Предыдущая страница архива</button><button type="button" className="btn" disabled={disabled} onClick={()=>void loadArchive()}>К первой странице</button></>}
      <button type="button" className="btn" disabled={disabled} onClick={()=>{restore('work-templates-load-archive');setArchivePage(null);setArchiveRetry(null);setHistory(old=>old?.source==='archive'?null:old);setHistoryRetry(old=>old?.source==='archive'?null:old);}}>Закрыть архив</button>
    </section>}
    {archiveRetry&&<div className="card note" role="status">Страница архива не загружена.<button type="button" id="work-templates-retry-archive" className="btn" disabled={disabled} onClick={()=>void loadArchive(archiveRetry.after,archiveRetry.cursors)}>Повторить чтение страницы архива</button></div>}
    {historyRetry&&<div className="card note" role="status">История не обновлена.<button type="button" id="work-templates-retry-history" className="btn" disabled={disabled} onClick={()=>void readHistory(historyRetry.id,historyRetry.title,historyRetry.source,historyRetry.next)}>Повторить чтение истории</button></div>}
    {history&&<div className="card stack"><b id="work-templates-history-title" ref={historyHeading} tabIndex={-1}>История версий: {history.title}</b><span className="note">Загружено {history.items.length} версий{history.next===null?' · все доступные версии':''}</span>
      {history.items.map(r=><div key={r.revision}><b>Версия {r.revision}{r.archived?' · архив':''}</b><div>{r.title}</div><span className="note">{caption(r)} · {templateTime(r.createdAt)}</span></div>)}
      {history.next!==null&&<button type="button" className="btn" disabled={disabled} onClick={()=>void readHistory(history.id,history.title,history.source,history.next!)}>Ещё версии</button>}
      <button type="button" className="btn" disabled={disabled} onClick={()=>{restore('template-history-'+history.source+'-'+history.id);setHistory(null);setHistoryRetry(null);}}>Закрыть историю</button>
    </div>}
  </section>;
}
