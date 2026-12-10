import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { researchGroupKey,researchDecisionError,researchDate,researchTerm } from './miniResearchQa20261210.ts';

type Group={group_key:Record<string,string>,events:string,occurrences:string,first_received:string,last_received:string,
  first_apk:number,latest_apk:number,status:string,revision:number,evidence:string,commit_sha:string,release_code:number|null};
const labels:Record<string,string>={NEW:'Новые',IN_REVIEW:'В исследовании',VERIFIED:'Проверено',RELEASED:'Выпущено',REJECTED:'Отклонено'};
type Filters={vehicle:string,reason:string,search:string,sort:string};
type HistoryRow={revision:number,decision:{status:string,evidence:string,commitSha:string,releaseCode:number|null},created_at:string};
const initialFilters:Filters={vehicle:'ALL',reason:'ALL',search:'',sort:'RECENT'};
const reasons:Record<string,string>={UNKNOWN_CODE:'Неизвестный код',MEMORY_UNAVAILABLE:'Память недоступна',UNKNOWN_ECU:'Неизвестный ЭБУ',NO_DICTIONARY:'Нет подтверждённой расшифровки',INVALID_CAPTURE:'Неверная запись',NO_OBSERVATION:'Нет ответа в записи'};
const transitions:Record<string,string[]>={NEW:['IN_REVIEW','REJECTED'],IN_REVIEW:['NEW','VERIFIED','REJECTED'],VERIFIED:['IN_REVIEW','RELEASED'],RELEASED:['IN_REVIEW'],REJECTED:['IN_REVIEW']};
export function MiniResearchGroups(){
  const [rows,setRows]=useState<Group[]>([]),[filter,setFilter]=useState('NEW'),[page,setPage]=useState(0),[more,setMore]=useState(false);
  const [selected,setSelected]=useState<Group|null>(null),[status,setStatus]=useState(''),[evidence,setEvidence]=useState(''),[commit,setCommit]=useState(''),[version,setVersion]=useState('');
  const [draft,setDraft]=useState<Filters>(initialFilters),[applied,setApplied]=useState<Filters>(initialFilters);
  const [totals,setTotals]=useState<{status:string,groups:string}[]>([]);
  const [history,setHistory]=useState<HistoryRow[]>([]),[historyNext,setHistoryNext]=useState<number|null>(null),[historyOpen,setHistoryOpen]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [loaded,setLoaded]=useState(false),[stale,setStale]=useState(false),[blocked,setBlocked]=useState(false);
  const running=useRef(false),pageTitle=useRef<HTMLParagraphElement>(null),editor=useRef<HTMLHeadingElement>(null),opener=useRef<HTMLButtonElement|null>(null);
  const [focusPage,setFocusPage]=useState(0);
  const changed=JSON.stringify(draft)!==JSON.stringify(applied);
  const dirty=!!selected&&(status!==(transitions[selected.status]?.[0]??'')||evidence!==selected.evidence||commit!==selected.commit_sha||version!=='');
  const canLeave=()=>!dirty||window.confirm('Есть несохранённое решение. Отказаться от черновика?');
  const decisionError=researchDecisionError(status,evidence,commit,version);
  useEffect(()=>{if(selected)editor.current?.focus();},[selected]);
  useEffect(()=>{if(focusPage)pageTitle.current?.focus();},[focusPage]);
  async function run(fn:()=>Promise<void>){if(running.current)return;running.current=true;setBusy(true);setMessage('');try{await fn();}catch(e){if(e instanceof ApiError&&([401,403].includes(e.status)||e.code==='session_changed')){setRows([]);setTotals([]);setSelected(null);setHistory([]);setHistoryOpen(false);setLoaded(false);setStale(false);}setMessage('Операция не подтверждена. Проверьте права, поля и состояние списка.');}finally{running.current=false;setBusy(false);}}
  async function load(p:number,f:string,scope:Filters=applied){
    const params=new URLSearchParams({...scope,status:f,page:String(p)});
    const result=await api<{items:Group[],more:boolean,totals:{status:string,groups:string}[]}>('GET','/api/admin/mini-research/groups?'+params.toString());
    setRows(result.items);setMore(result.more);setPage(p);setFilter(f);setApplied(scope);setTotals(result.totals);setSelected(null);setHistoryOpen(false);setHistory([]);setHistoryNext(null);setLoaded(true);setStale(false);setBlocked(false);setFocusPage(v=>v+1);
  }
  async function loadHistory(g:Group,before:number|null=null){
    const result=await api<{items:HistoryRow[],next:number|null}>('POST','/api/admin/mini-research/group-history',{group:g.group_key,...(before!==null?{before}:{})});
    setHistory(old=>before===null?result.items:[...old,...result.items]);setHistoryNext(result.next);setHistoryOpen(true);
  }
  function choose(g:Group,button:HTMLButtonElement){if(selected&&researchGroupKey(selected.group_key)===researchGroupKey(g.group_key)){editor.current?.focus();return;}if(!canLeave())return;opener.current=button;setSelected(g);setStatus(transitions[g.status]?.[0]??'');setEvidence(g.evidence);setCommit(g.commit_sha);setVersion('');setHistory([]);setHistoryOpen(false);setHistoryNext(null);setBlocked(false);}
  function closeEditor(){if(!canLeave())return;setSelected(null);setHistoryOpen(false);setBlocked(false);if(opener.current&&!opener.current.disabled)opener.current.focus();else pageTitle.current?.focus();}
  function browse(p:number,f:string,scope:Filters=applied){if(!canLeave())return;void run(async()=>{try{await load(p,f,scope);}catch(e){setStale(true);throw e;}});}
  async function download(g:Group){
    const items:unknown[]=[];let after:string|undefined;
    for(let i=0;i<200;i++){
      const result:{items:unknown[],next:string|null}=await api('POST','/api/admin/mini-research/group-export',{group:g.group_key,...(after?{after}:{})});
      items.push(...result.items);
      if(!result.next){
        const body={schema:1,exportedAt:new Date().toISOString(),group:g.group_key,review:{status:g.status,evidence:g.evidence,commit:g.commit_sha,releaseCode:g.release_code},items};
        const url=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='traksos-mini-case.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        setMessage('Скачано событий: '+items.length);return;
      }
      if(after===result.next)throw Error('cursor');after=result.next;
    }
    throw Error('export limit');
  }
  return <section className="card"><h2>Очередь исследований по группам</h2>
    <p>Совпадение всех технических полей; версия APK учитывается отдельно. Статус не подтверждает физическую совместимость.</p>
    <label>Статус <select value={filter} disabled={busy} onChange={e=>browse(0,e.target.value)}>
      <option value="ALL">Все</option>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label>Транспорт <select value={draft.vehicle} disabled={busy} onChange={e=>setDraft({...draft,vehicle:e.target.value})}><option value="ALL">Все</option><option value="TRUCK">Тягачи</option><option value="TRAILER">Прицепы</option></select></label>
    <label>Причина <select value={draft.reason} disabled={busy} onChange={e=>setDraft({...draft,reason:e.target.value})}><option value="ALL">Все</option>{Object.entries(reasons).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label>Поиск <input maxLength={80} value={draft.search} onChange={e=>setDraft({...draft,search:e.target.value})} placeholder="Артикул, код, производитель" disabled={busy}/></label>
    <label>Порядок <select value={draft.sort} onChange={e=>setDraft({...draft,sort:e.target.value})} disabled={busy}><option value="RECENT">Последние</option><option value="REPEATED">Частые</option><option value="OLDEST">Давние</option></select></label>
    <button disabled={busy} onClick={()=>browse(0,filter,draft)}>Применить / обновить список</button>
    <button disabled={busy} onClick={()=>{if(!canLeave())return;setDraft(initialFilters);void run(async()=>{try{await load(0,filter,initialFilters);}catch(e){setStale(true);throw e;}});}}>Сбросить фильтры</button>
    {changed&&<p role="status">Фильтры изменены, но не применены. Нажмите «Применить» перед перелистыванием.</p>}
    {stale&&<p role="status">Последняя подтверждённая выдача устарела. Обновите список перед решением.</p>}
    {loaded&&<p>Группы по статусам в применённой области (до фильтра статуса): {Object.entries(labels).map(([v,l])=>l+': '+(totals.find(t=>t.status===v)?.groups??'0')).join(' · ')}</p>}
    <p ref={pageTitle} tabIndex={-1}>{loaded?`Страница ${page+1} · показано ${rows.length} групп`:'Список ещё не загружен. Нажмите «Применить / обновить список».'}</p>
    {rows.map(g=><div key={researchGroupKey(g.group_key)} className="card">
      <strong>{[g.group_key.maker,g.group_key.part,g.group_key.token].filter(Boolean).join(' · ')||'Неизвестный блок'}</strong>
      <p>Транспорт: {researchTerm(g.group_key.vehicle)} · Подключение: {researchTerm(g.group_key.route)} · Формат: {researchTerm(g.group_key.format)} · Источник: {researchTerm(g.group_key.origin)}</p>
      <p>HW: {g.group_key.hw||'—'} · SW: {g.group_key.sw||'—'} · {reasons[g.group_key.reason]??g.group_key.reason}</p>
      <p>Первое наблюдение: {researchDate(g.first_received)} · Последнее: {researchDate(g.last_received)}</p>
      <details><summary>Технические идентификаторы</summary><p>{g.group_key.vehicle} · {g.group_key.route} · {g.group_key.format} · {g.group_key.origin} · {g.group_key.reason}</p></details>
      <p>{labels[g.status]} · событий {g.events} · повторов {g.occurrences} · APK {g.first_apk}–{g.latest_apk}</p>
      <button disabled={busy||stale} onClick={e=>choose(g,e.currentTarget)}>Решение</button> <button disabled={busy} onClick={()=>void run(()=>download(g))}>Скачать группу JSON</button>
    </div>)}
    <button disabled={busy||changed||!loaded||page===0} onClick={()=>browse(page-1,filter)}>Назад</button>
    <button disabled={busy||changed||!loaded||!more} onClick={()=>browse(page+1,filter)}>Далее</button>
    {selected&&<div className="card"><h3 ref={editor} tabIndex={-1}>Решение: {selected.group_key.maker} {selected.group_key.part} {selected.group_key.token}</h3>
      <button disabled={busy} onClick={()=>void run(()=>loadHistory(selected))}>История решений</button>
      {historyOpen&&<div><h4>История</h4>{history.length===0&&<p>Решений пока нет.</p>}
        {history.map(h=><div key={h.revision}><p>Ревизия {h.revision} · {labels[h.decision.status]??h.decision.status} · {researchDate(h.created_at)}</p>
        <p>{h.decision.evidence||'Без комментария'}</p><p style={{overflowWrap:'anywhere'}}>{h.decision.commitSha||'Без коммита'}{h.decision.releaseCode!==null?' · APK '+h.decision.releaseCode:''}</p></div>)}
        {historyNext!==null&&<button disabled={busy} onClick={()=>void run(()=>loadHistory(selected,historyNext))}>Предыдущие решения</button>}</div>}
      <label>Новый статус <select value={status} onChange={e=>setStatus(e.target.value)} disabled={busy}>{(transitions[selected.status]??[]).map(v=><option key={v} value={v}>{labels[v]}</option>)}</select></label>
      <label>Источник / обоснование <textarea maxLength={800} value={evidence} onChange={e=>setEvidence(e.target.value)} disabled={busy}/></label>
      <label>SHA коммита (40 символов) <input maxLength={40} value={commit} onChange={e=>setCommit(e.target.value)} disabled={busy}/></label>
      {status==='RELEASED'&&<label>Опубликованный versionCode <input type="number" min={1} value={version} onChange={e=>setVersion(e.target.value)} disabled={busy}/></label>}
      {decisionError&&<p role="status" className="note">{decisionError}</p>}
      {blocked&&<p role="status">Запись по прежней ревизии заблокирована. Перечитайте список перед новым решением.</p>}
      <button disabled={busy||stale||blocked||!!decisionError} onClick={()=>void run(async()=>{
        try{await api('POST','/api/admin/mini-research/review',{group:selected.group_key,revision:selected.revision,status,evidence,commitSha:commit.trim(),releaseCode:status==='RELEASED'?Number(version):null});}
        catch(e){if(e instanceof ApiError&&(e.status===409||e.status===0||e.status>=500)){setBlocked(true);setStale(true);setMessage('Решение не подтверждено. Повторять запись нельзя; сначала обновите список.');return;}throw e;}
        setSelected(null);setBlocked(true);setHistoryOpen(false);setStale(true);
        try{await load(page,filter);setMessage('Решение сохранено');}catch(e){if(e instanceof ApiError&&([401,403].includes(e.status)||e.code==='session_changed')){setRows([]);setTotals([]);setLoaded(false);}setMessage('Решение сохранено. Не удалось обновить список; повторите только чтение.');}
      })}>Сохранить решение</button><button disabled={busy} onClick={closeEditor}>Отмена</button></div>}
    {message&&<p>{message}</p>}
  </section>;
}
