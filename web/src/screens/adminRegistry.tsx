import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { get, post, fmtPhone } from '../api.ts';
import { useLoad, useMe, Loading } from '../ui.tsx';
import './adminRegistry.css';
import {registryFilterKey,registryTags,validRegistryPage,validRegistryExport,registryDateError} from './adminRegistryPresentation20261209.ts';

type Filters = {
  q:string; role:string; region:string; city:string; status:string; verification:string;
  specialty:string; activity:string; company:string; tag:string; kind:string;
  ratingMin:string; from:string; to:string;
};
const DEFAULT:Filters = {q:'',role:'',region:'',city:'',status:'',verification:'',
  specialty:'',activity:'',company:'',tag:'',kind:'',ratingMin:'',from:'',to:''};
// Restore only an explicit same-tab trip to participant detail and back.
type RegistryReturn = {ownerId:string; registryHash:string; detailHash:string; applied:Filters; page:number; itemId:string};
let registryReturn:RegistryReturn|null=null;
function clearRegistryReturn() {
  registryReturn=null;
  if(typeof window!=='undefined')window.removeEventListener('hashchange',checkRegistryReturnRoute);
}
function checkRegistryReturnRoute() {
  if(registryReturn&&window.location.hash!==registryReturn.registryHash&&window.location.hash!==registryReturn.detailHash)clearRegistryReturn();
}
function rememberRegistryReturn(value:RegistryReturn) {
  clearRegistryReturn();
  registryReturn=value;
  window.addEventListener('hashchange',checkRegistryReturnRoute);
}
function takeRegistryReturn(ownerId:string|null) {
  const snapshot=registryReturn;
  clearRegistryReturn();
  return snapshot&&ownerId===snapshot.ownerId&&window.location.hash===snapshot.registryHash?snapshot:null;
}
const ROLE_NAMES:Record<string,string> = {
  client:'Клиент', driver:'Водитель', master:'Выездной мастер',
  tow:'Эвакуаторщик',service:'СТО / рембаза',insurer:'Страховой агент',
  inspection_operator:'Техосмотр',courier:'Курьер',moderator:'Модератор',admin:'Администратор',
};
const KIND_NAMES:Record<string,string>={master:'Мастер',tow:'Эвакуатор',service:'СТО',ecu:'Диагност ЭБУ'};
const SPECIALTY_NAMES:Record<string,string>={electric:'Электрика',diag:'Диагностика',air:'Пневматика и тормоза',tyre:'Шиномонтаж',hydraulics:'Гидравлика',autonomy:'Автономки и отопление',consult:'Консультация'};
const REGIONS:Record<string,string> = {spb:'Санкт-Петербург',lo:'Ленинградская область'};
const VERIFY:Record<string,string> = {pending:'Ожидает проверки',approved:'Проверен',rejected:'Отказано'};
function prettyRegion(value:string|null) {return value ? REGIONS[value]??value : 'Не определён';}
function formatDate(value:string|null) {return value ? new Date(value).toLocaleDateString('ru-RU'):'—';}
function selection(filters:Filters) {
  const p = new URLSearchParams();
  for (const [k,v] of Object.entries(filters)) if (v.trim()) p.set(k,v.trim());
  return p;
}
function downloadCsv(filename:string,csv:string) {
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function RegistryEdit({item,onSaved,onCancel,onBusy,onDirty}:{item:any;onSaved:()=>void;onCancel:()=>void;onBusy:(v:boolean)=>void;onDirty:(v:boolean)=>void}) {
  const [region,setRegion]=useState(item.region_source==='указан администратором' ? item.region??'' : '');
  const [city,setCity]=useState(item.city??'');
  const [tags,setTags]=useState((item.tags??[]).join(', '));
  const [note,setNote]=useState(item.note??'');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const submitting=useRef(false);
  const mounted=useRef(true);
  const heading=useRef<HTMLHeadingElement>(null);
  const preview=registryTags(tags);
  const initial=useRef(JSON.stringify([region,city,tags,note]));
  useEffect(()=>{mounted.current=true;heading.current?.focus();return()=>{mounted.current=false;};},[]);
  useEffect(()=>{onDirty(initial.current!==JSON.stringify([region,city,tags,note]));},[region,city,tags,note,onDirty]);
  return <form id={'registry-edit-'+item.id} className="tr-registry-editor" onSubmit={async e=>{
    e.preventDefault();
    if(submitting.current)return;
    if(preview.error){setError(preview.error);return;}
    submitting.current=true;setBusy(true);onBusy(true);setError('');
    try {
      const receipt=await post<{ok?:boolean}>('/api/admin/registry/'+encodeURIComponent(item.id)+'/metadata',{
        region:region.trim()||null,city:city.trim()||null,
        tags:preview.tags,note:note.trim(),
      });
      if(receipt?.ok!==true)throw new Error('Сохранение не подтверждено сервером.');
      if(mounted.current)onSaved();
    } catch(err){
      if(mounted.current)setError(err instanceof Error ? err.message:'Не удалось сохранить');
    } finally{
      submitting.current=false;
      if(mounted.current){setBusy(false);onBusy(false);}
    }
  }}>
    <h4 ref={heading} tabIndex={-1}>Внутренние данные: {item.company_name||item.center_name||item.name||'Участник'}</h4>
    <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}} className="stack">
    <p className="note">Редактируются только внутренние заметки реестра. Профиль, роли, телефоны, платежи и история заявок не изменятся.</p>
    <div className="tr-registry-fields">
      <label className="stack">Регион учёта
        <input className="field" value={region} maxLength={80} onChange={e=>setRegion(e.target.value)}
          placeholder="Например, spb, lo, Москва" />
      </label>
      <label className="stack">Город / населённый пункт
        <input className="field" value={city} maxLength={120} onChange={e=>setCity(e.target.value)} placeholder="Гатчина" />
      </label>
      <label className="stack">Теги через запятую
        <input className="field" value={tags} onChange={e=>setTags(e.target.value)} placeholder="VIP, автопарк, ночные заявки" />
      </label>
    </div>
    <label className="stack">Внутренняя заметка
      <textarea className="field" value={note} maxLength={2000} rows={3} onChange={e=>setNote(e.target.value)}
        placeholder="Что важно знать администратору об участнике" />
    </label>
    <p className="note">Итоговые теги ({preview.tags.length}): {preview.tags.join(', ')||'нет тегов'}. Повторы объединяются.</p>
    {preview.error&&<p className="err" role="status">{preview.error}</p>}
    </fieldset>
    {error && <div className="banner bad" role="alert">{error}</div>}
    <div className="row">
      <button className="btn small" disabled={busy||!!preview.error} type="submit">{busy?'Сохраняется…':'Сохранить карточку'}</button>
      <button className="btn ghost small" type="button" disabled={busy} onClick={onCancel}>Отмена</button>
    </div>
  </form>;
}

export function AdminRegistry() {
  const { me } = useMe();
  const [draft,setDraft]=useState<Filters>({...DEFAULT});
  const [applied,setApplied]=useState<Filters>({...DEFAULT});
  const [page,setPage]=useState(1);
  const [reloadToken,setReloadToken]=useState(0);
  const [editing,setEditing]=useState<string|null>(null);
  const [editorBusy,setEditorBusy]=useState(false);
  const dirtyRef=useRef(false);
  const editorBusyRef=useRef(false);
  const onDirty=useRef((v:boolean)=>{dirtyRef.current=v;}).current;
  const onBusy=useRef((v:boolean)=>{editorBusyRef.current=v;setEditorBusy(v);}).current;
  const focusId=useRef<string|null>(null);
  const returnFocusId=useRef<string|null>(null);
  const focusAfterRead=useRef(false);
  const initializedAccount=useRef<string|null|undefined>(undefined);
  const resultsHeading=useRef<HTMLElement>(null);
  const [savedId,setSavedId]=useState<string|null>(null);
  const [pageNotice,setPageNotice]=useState('');
  function leaveEditor(){if(editorBusyRef.current)return false;if(dirtyRef.current&&!window.confirm('Сбросить несохранённые внутренние данные участника?'))return false;dirtyRef.current=false;setEditing(null);return true;}
  function closeEditor(){if(leaveEditor()){const id=editing;if(id)requestAnimationFrame(()=>document.getElementById('registry-trigger-'+id)?.focus());}}
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState('');
  const [exportInfo,setExportInfo]=useState('');
  const [filterError,setFilterError]=useState('');
  const exportLock=useRef(false);
  const activeAccount=useRef<string|null>(null);
  const activeFilters=useRef('');
  activeAccount.current=me?.id??null;
  const filterSnapshot=registryFilterKey(applied);
  activeFilters.current=filterSnapshot;
  const changed=filterSnapshot!==registryFilterKey(draft);
  useEffect(()=>{
    const owner=me?.id??null;
    if(initializedAccount.current===owner)return;
    const restore=takeRegistryReturn(owner);
    initializedAccount.current=owner;
    setDraft(restore?{...restore.applied}:{...DEFAULT});setApplied(restore?{...restore.applied}:{...DEFAULT});
    setPage(restore?.page??1);setReloadToken(0);
    setEditing(null);dirtyRef.current=false;onBusy(false);setSavedId(null);focusId.current=null;
    returnFocusId.current=restore?.itemId??null;focusAfterRead.current=false;
    setPageNotice('');setExportError('');setExportInfo('');setFilterError('');
  },[me?.id]);
  const params=useMemo(()=>{
    const p=selection(applied);p.set('page',String(page));p.set('pageSize','30');
    return p.toString();
  },[applied,page]);
  const result=useLoad<{ownerId:string|null;params:string;version:number;payload:any}>(
    async()=>{const payload=await get('/api/admin/registry?'+params);if(!validRegistryPage(payload,page,30))throw Error('Сервер вернул некорректную страницу реестра. Повторите чтение.');return {ownerId:me?.id??null,params,version:reloadToken,payload};},
    [params,me?.id,reloadToken]);
  const loaded=!!me?.id && !result.error && result.data?.ownerId===me.id &&
    result.data.params===params && result.data.version===reloadToken;
  const data=loaded?result.data!.payload:null;
  const total=Number(data?.total??0);
  const pages=Math.max(1,Math.ceil(total/30));
  useEffect(()=>{if(data&&page>pages){setPageNotice('Выдача изменилась. Переходим на последнюю доступную страницу.');setPage(pages);}},[data,page,pages]);
  useEffect(()=>{
    if(!data||page>pages)return;
    if(returnFocusId.current){
      const target=document.getElementById('registry-detail-'+returnFocusId.current);
      returnFocusId.current=null;
      (target??resultsHeading.current)?.focus();
    }else if(focusId.current){
      const target=document.getElementById('registry-trigger-'+focusId.current);
      focusId.current=null;
      (target??resultsHeading.current)?.focus();
    }else if(focusAfterRead.current){
      focusAfterRead.current=false;
      if(document.activeElement===document.body)resultsHeading.current?.focus();
    }
  },[data,page,pages]);
  function openDetail(e:MouseEvent<HTMLAnchorElement>,itemId:string) {
    // Modified clicks do not leave this editor; do not cache filters for another tab.
    if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    if(!leaveEditor()){e.preventDefault();return;}
    if(me?.id&&loaded)rememberRegistryReturn({ownerId:me.id,registryHash:window.location.hash,
      detailHash:'#/admin/user/'+itemId,applied:{...applied},page,itemId});
  }
  function set<K extends keyof Filters>(key:K,value:Filters[K]) {
    setDraft(prev=>{const next={...prev,[key]:value};if(key==='from'||key==='to')setFilterError(registryDateError(next.from,next.to));return next;});
  }
  async function exportFiltered() {
    if(exportLock.current||!loaded||changed||!me?.id)return;
    const owner=me.id,filterKey=filterSnapshot;
    exportLock.current=true;setExporting(true);setExportError('');setExportInfo('');
    try {
      const body:any={};
      for(const [k,v] of Object.entries(applied))if(v.trim())body[k]=v.trim();
      const response=await post<{filename:string;csv:string;count:number;total:number;truncated:boolean}>(
        '/api/admin/registry/export',body);
      if(activeAccount.current!==owner||activeFilters.current!==filterKey)return;
      if(!validRegistryExport(response))
        throw new Error('Некорректный файл реестра от сервера');
      const safeName=String(response.filename??'').replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,90);
      downloadCsv(safeName.endsWith('.csv')?safeName:'traksos-registry.csv',response.csv);
      setExportInfo(response.truncated
        ? `Выгружено ${response.count} из ${response.total}. Максимум 5000 строк за одну выгрузку — сузьте фильтры по региону или датам.`
        : `Выгружено ${response.count} карточек в CSV. Действие зарегистрировано в журнале.`);
    } catch(reason) {
      if(activeAccount.current===owner&&activeFilters.current===filterKey)
        setExportError(reason instanceof Error?reason.message:'Ошибка выгрузки');
    } finally{exportLock.current=false;setExporting(false);}
  }
  return <section className="tr-registry stack">
    <div className="tr-registry-intro">
      <div><h3>Единая база клиентов и партнёров</h3>
        <p className="note">Сведения автоматически собраны из регистраций, карточек компаний, исполнителей, СТО и истории работ. Дублирующая база контактов не создаётся.</p></div>
      <a className="btn ghost small" href="#/admin/section/access">+ Создать участника</a>
    </div>
    <form className="tr-registry-filter stack" onSubmit={e=>{
      e.preventDefault();
      if(draft.from&&draft.to&&draft.from>draft.to){
        setFilterError('Дата начала не может быть позже даты окончания.');return;
      }
      if(!leaveEditor())return;
      setFilterError('');setPageNotice('');setPage(1);setApplied({...draft});
      setExportError('');setExportInfo('');
    }}>
      <div className="tr-registry-fields">
        <label className="stack">Поиск
          <input className="field" type="search" value={draft.q} onChange={e=>set('q',e.target.value)}
            placeholder="Имя, компания, телефон, ИНН, госномер" maxLength={120} />
        </label>
        <label className="stack">Роль
          <select className="field" value={draft.role} onChange={e=>set('role',e.target.value)}>
            <option value="">Все роли</option>
            {Object.entries(ROLE_NAMES).map(([key,value])=><option key={key} value={key}>{value}</option>)}
          </select>
        </label>
        <label className="stack">Регион
          <input className="field" value={draft.region} onChange={e=>set('region',e.target.value)}
            placeholder="Санкт-Петербург, Ленинградская область, Москва…" maxLength={80}/>
        </label>
        <label className="stack">Город / адрес
          <input className="field" value={draft.city} onChange={e=>set('city',e.target.value)}
            placeholder="Гатчина, Выборг…" maxLength={120}/>
        </label>
        <label className="stack">Статус
          <select className="field" value={draft.status} onChange={e=>set('status',e.target.value)}>
            <option value="">Любой</option><option value="active">Активен</option><option value="blocked">Заблокирован</option>
          </select>
        </label>
        <label className="stack">Проверка партнёра
          <select className="field" value={draft.verification} onChange={e=>set('verification',e.target.value)}>
            <option value="">Любая</option><option value="pending">На проверке</option>
            <option value="approved">Одобрен</option><option value="rejected">Отклонён</option>
          </select>
        </label>
        <label className="stack">Активность
          <select className="field" value={draft.activity} onChange={e=>set('activity',e.target.value)}>
            <option value="">Любая</option><option value="with_orders">Есть заявки</option>
            <option value="without_orders">Без заявок</option><option value="recent_30">Заявки за 30 дней</option>
          </select>
        </label>
        <label className="stack">Компании / частные лица
          <select className="field" value={draft.company} onChange={e=>set('company',e.target.value)}>
            <option value="">Все</option><option value="yes">Компании и СТО</option><option value="no">Без компании</option>
          </select>
        </label>
        <label className="stack">Тип исполнителя
          <select className="field" value={draft.kind} onChange={e=>set('kind',e.target.value)}>
            <option value="">Все</option><option value="master">Мастер</option>
            <option value="tow">Эвакуатор</option><option value="service">СТО</option><option value="ecu">Диагност ЭБУ</option>
          </select>
        </label>
        <label className="stack">Специализация
          <select className="field" value={draft.specialty} onChange={e=>set('specialty',e.target.value)}><option value="">Все специализации</option>{Object.entries(SPECIALTY_NAMES).map(([code,label])=><option key={code} value={code}>{label}</option>)}</select>
        </label>
        <label className="stack">Тег
          <input className="field" value={draft.tag} onChange={e=>set('tag',e.target.value)}
            placeholder="VIP, автопарк…" maxLength={50}/>
        </label>
        <label className="stack">Рейтинг от
          <select className="field" value={draft.ratingMin} onChange={e=>set('ratingMin',e.target.value)}>
            <option value="">Любой</option><option value="3">3+</option>
            <option value="4">4+</option><option value="4.5">4,5+</option>
            <option value="5">5</option>
          </select>
        </label>
        <label className="stack">Зарегистрирован с
          <input className="field" type="date" aria-invalid={!!registryDateError(draft.from,draft.to)} aria-describedby="registry-date-error" value={draft.from} onChange={e=>set('from',e.target.value)} />
        </label>
        <label className="stack">По
          <input className="field" type="date" aria-invalid={!!registryDateError(draft.from,draft.to)} aria-describedby="registry-date-error" value={draft.to} onChange={e=>set('to',e.target.value)} />
        </label>
      </div>
      <div className="row">
        <button className="btn" disabled={editorBusy} type="submit">Найти участников</button>
        <button className="btn ghost" type="button" onClick={()=>{
          if(!leaveEditor())return;
          setDraft({...DEFAULT});setApplied({...DEFAULT});setPage(1);setPageNotice('');
          setFilterError('');setExportError('');setExportInfo('');
        }}>Сбросить</button>
        <button className="btn ghost" type="button" disabled={exporting||!loaded||changed}
          onClick={()=>void exportFiltered()}>{exporting?'Формируем CSV…':'Выгрузить найденных · CSV'}</button>
      </div>
    </form>
    <div id="registry-date-error">{filterError && <div className="banner bad" role="alert">{filterError}</div>}</div>
    {changed && <p className="note">Фильтры изменены, но ещё не применены. Нажмите «Найти участников» для обновления выдачи и CSV.</p>}
    {exportError && <div className="banner bad" role="alert">{exportError}</div>}
    {exportInfo && <p className="note" role="status">{exportInfo}</p>}
    {pageNotice&&<p className="note" role="status">{pageNotice}</p>}
    <button type="button" className="btn ghost small" onClick={()=>resultsHeading.current?.focus()}>К результатам поиска</button>
    <div className="tr-registry-results-header">
      <b ref={resultsHeading} tabIndex={-1} role="status">{data ? `Найдено участников: ${total}` : result.error?'Данные реестра недоступны':'Загружаем реестр'}</b>
      <div className="row">
        <span className="note">Регион последней заявки — не подтверждённый адрес проживания или работы.</span>
        <button type="button" className="btn ghost small"
          disabled={editorBusy} onClick={()=>{if(leaveEditor())setReloadToken(v=>v+1);}}>Обновить данные</button>
      </div>
    </div>
    {!data ? <div className="stack">
      <Loading error={result.error}/>
      {result.error&&<div className="row">
        <button type="button" className="btn ghost small"
          onClick={()=>{focusAfterRead.current=true;void result.reload();}}>Повторить загрузку реестра</button>
        {page>1&&<>
          <span className="note">Страница {page} недоступна.</span>
          <button type="button" className="btn ghost small" onClick={()=>{focusAfterRead.current=true;setPage(p=>Math.max(1,p-1));}}>← Предыдущая</button>
        </>}
      </div>}
    </div> : <>
      {data.items.length===0 && <div className="empty">По заданным параметрам участников нет. Измените фильтры.</div>}
      {data.items.map((item:any)=><article className="tr-registry-card card" key={item.id}>
        <div className="between">
          <div className="stack tr-registry-identity">
            <a id={'registry-detail-'+item.id} href={'#/admin/user/'+item.id} onClick={e=>openDetail(e,item.id)}><b>{item.company_name||item.center_name||item.name||'Без имени'}</b></a>
            {item.company_name && item.name && <span className="note">Контакт: {item.name}</span>}
            <span className="note">{fmtPhone(item.phone)}{item.company_inn||item.center_inn||item.worker_inn ? ' · ИНН '+(item.company_inn||item.center_inn||item.worker_inn):''}</span>
          </div>
          <div className="row">
            <span className={'pill '+(item.status==='blocked'?'bad':'')}>{item.status==='blocked'?'Заблокирован':'Активен'}</span>
            {item.verification && <span className="pill">{VERIFY[item.verification]||item.verification}</span>}
          </div>
        </div>
        <div className="tr-registry-facts">
          <span><b>Роль:</b> {(item.roles??[]).map((r:string)=>ROLE_NAMES[r]??r).join(', ')}</span>
          <span><b>Регион:</b> {prettyRegion(item.region)} <small className="note">({item.region_source})</small></span>
          {item.city && <span><b>Город:</b> {item.city}</span>}
          {item.center_address && <span><b>Адрес СТО:</b> {item.center_address}</span>}
          {item.specialties?.length>0 && <span><b>Специализации:</b> {item.specialties.map((code:string)=>SPECIALTY_NAMES[code]??code).join(', ')}</span>}
          {item.tax_status && <span><b>Налоговый статус:</b> {item.tax_status==='ip'?'ИП':item.tax_status==='self_employed'?'Самозанятый':item.tax_status}</span>}
          {item.kind && <span><b>Тип исполнителя:</b> {KIND_NAMES[item.kind]??item.kind}</span>}
          {item.rating!=null && <span><b>Рейтинг:</b> {item.rating} · {item.rating_count} отзывов</span>}
          <span><b>Автопарк:</b> {item.vehicles_count} ТС</span>
          <span><b>Заявок клиента:</b> {item.orders_client_count}</span>
          <span><b>Заявок исполнителя:</b> {item.orders_performer_count}</span>
          {item.center_name && <span><b>Заказов СТО:</b> {item.bookings_service_count}</span>}
          <span><b>Регистрация:</b> {formatDate(item.created_at)}</span>
          <span><b>Последняя активность:</b> {formatDate(item.last_seen_at)}</span>
          {item.tags?.length>0 && <span><b>Теги:</b> {item.tags.join(', ')}</span>}
        </div>
        {item.note && <p className="note"><b>Заметка:</b> {item.note}</p>}
        <div className="row">
          <a className="btn ghost small" href={'#/admin/user/'+item.id} onClick={e=>openDetail(e,item.id)}>Полная карточка и история</a>
          <button id={'registry-trigger-'+item.id} type="button" className="btn ghost small" disabled={editorBusy} aria-expanded={editing===item.id} aria-controls={editing===item.id?'registry-edit-'+item.id:undefined} aria-label={(editing===item.id?'Свернуть заметки: ':'Регион, теги и заметки: ')+(item.company_name||item.center_name||item.name||item.id)} onClick={()=>{if(editing===item.id){closeEditor();return;}if(leaveEditor()){setSavedId(null);setEditing(item.id);}}}>
            {editing===item.id?'Свернуть заметки':'Регион, теги и заметки'}
          </button>
        </div>
        {savedId===item.id&&<p role="status" className="note">Внутренние данные сохранены.</p>}
        {editing===item.id && <RegistryEdit key={item.id} item={item} onBusy={onBusy} onDirty={onDirty}
          onSaved={()=>{dirtyRef.current=false;onBusy(false);setSavedId(item.id);focusId.current=item.id;setEditing(null);setReloadToken(v=>v+1);}}
          onCancel={closeEditor}/>}
      </article>)}
      {pages>1 && <div className="row tr-registry-pagination">
        <button type="button" className="btn ghost small" disabled={page<=1||editorBusy}
          onClick={()=>{if(leaveEditor())setPage(p=>p-1);}}>← Предыдущая</button>
        <span className="note">Страница {page} из {pages}</span>
        <button type="button" className="btn ghost small" disabled={page>=pages||editorBusy}
          onClick={()=>{if(leaveEditor())setPage(p=>p+1);}}>Следующая →</button>
      </div>}
    </>}
    <p className="note">Выгрузка доступна только администратору и записывается в журнал. В CSV входят персональные данные — храните файл в защищённом месте. Не более 5 000 записей за одну выгрузку.</p>
  </section>;
}
