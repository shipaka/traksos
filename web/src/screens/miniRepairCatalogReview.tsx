import { useEffect, useState } from 'react';
import { api,ApiError,getSessionEpoch } from '../api.ts';

type Counts={total:number;repair:number;missing:number;measurements:number;wiring:number;reviewed:number};
type Repair={scope:string;location:string;checks:string[];measurements:string[];wiring:string|null;originalPageReviewed:boolean;materials:{title:string;url:string}[]};
type RecordRow={family:string;format:string;code:string;description:string;source:string;scope:string;repair?:Repair|null};
type Query={family:string;format:string;code:string;filter:string;page:number;attempt:number};
type Result={available:false;publication:'research_only';reason?:'not_configured'|'snapshot_rejected'}|{available:true;publication:'research_only';sha256:string;counts:Counts;searchCounts?:Counts;families:({family:string;formats?:string[]}&Counts)[];formats:string[];total:number;page:number;pageSize:number;hasMore:boolean;records:RecordRow[]};
const endpoint='/api/admin/mini-research/repair-catalog';
function safeLink(url:string):boolean{
  try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
function SourceLink({url,title}:{url:string;title:string}){
  return safeLink(url)?<a href={url} target="_blank" rel="noopener noreferrer">{title}</a>:<span>Некорректная ссылка</span>;
}
export function MiniRepairCatalogReview(){return <MiniRepairCatalogSession key={getSessionEpoch()}/>;}
function MiniRepairCatalogSession(){
  const [family,setFamily]=useState(''),[format,setFormat]=useState(''),[code,setCode]=useState(''),[filter,setFilter]=useState('all');
  const [query,setQuery]=useState<Query>({family:'',format:'',code:'',filter:'all',page:1,attempt:0});
  const [data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [confirmed,setConfirmed]=useState<Query|null>(null);
  useEffect(()=>{
    let active=true;const epoch=getSessionEpoch();
    const params=new URLSearchParams({filter:query.filter,page:String(query.page)});
    if(query.family)params.set('family',query.family);
    if(query.format)params.set('format',query.format);
    if(query.code)params.set('code',query.code);
    setBusy(true);setError('');
    api('GET',endpoint+'?'+params).then((r:Result)=>{
      if(!r||r.publication!=='research_only'||(r.available!==true&&r.available!==false))throw Error('response');
      if(r.available&&(!Array.isArray(r.records)||!Array.isArray(r.families)||!Array.isArray(r.formats)||!r.counts||r.page!==query.page||!Number.isSafeInteger(r.total)||typeof r.hasMore!=='boolean'))throw Error('response');
      if(active&&getSessionEpoch()===epoch){setData(r);setConfirmed(query);}
    }).catch(err=>{if(active&&getSessionEpoch()===epoch){if(err instanceof ApiError&&(err.status===401||err.status===403)){setData(null);setConfirmed(null);}setError('Не удалось загрузить исследовательскую базу.');}})
      .finally(()=>{if(active&&getSessionEpoch()===epoch)setBusy(false);});
    return()=>{active=false;};
  },[query]);
  const familyFormats=data?.available===true?(family?data.families.find(f=>f.family===family)?.formats:undefined):undefined;
  const formats=familyFormats??(data?.available===true&&confirmed?.family===family?data.formats:[]);
  const formatsConfirmed=familyFormats!==undefined||data?.available===true&&confirmed?.family===family;
  const draftDirty=!!confirmed&&(family!==confirmed.family||format!==confirmed.format||code.trim()!==confirmed.code||filter!==confirmed.filter);
  const stale=!!confirmed&&(confirmed!==query||!!error||busy);
  const submit=(nextFamily=family,nextFormat=format,nextCode=code.trim(),nextFilter=filter)=>setQuery(q=>({family:nextFamily,format:nextFormat,code:nextCode,filter:nextFilter,page:1,attempt:q.attempt+1}));
  const clearCode=()=>{setCode('');submit(family,format,'',filter);};
  const clearFamily=()=>{setFamily('');setFormat('');submit('','',code.trim(),filter);};
  const reset=()=>{setFamily('');setFormat('');setCode('');setFilter('all');submit('','','','all');};
  const goPage=(page:number)=>{if(confirmed)setQuery(q=>({...confirmed,page,attempt:q.attempt+1}));};
  const applied=confirmed?[confirmed.family||'Все семейства',confirmed.format||'Все форматы',confirmed.code?'код '+confirmed.code:'без точного кода',confirmed.filter==='all'?'все записи':({repair:'есть справка',missing:'нет справки',measurements:'контрольные значения',wiring:'проводка',reviewed:'сверка страницы'} as Record<string,string>)[confirmed.filter]??confirmed.filter].join(' · '):'';
  return <section className="card stack" aria-label="Расширенная справка мини-диагностики">
    <h2>Расширенная справка · ТехБаза</h2>
    <p className="banner warn">Внутренняя исследовательская база. Не опубликовано для клиентов. Перед измерениями сверить точный блок и оригинал документа.</p>
    {busy&&<p role="status">Загрузка каталога…</p>}
    {error&&<p role="alert">{error}</p>}
    {data?.available===false&&<p role="status">{data.reason==='not_configured'?'Пакет справочника не настроен на сервере.':data.reason==='snapshot_rejected'?'Снимок справочника отклонён проверкой целостности или доступности.':'Справочник недоступен; причина не подтверждена.'} Доступ закрыт, демо-записи не подставляются.</p>}
    {(error||data?.available===false)&&<button className="btn ghost" onClick={()=>setQuery(q=>({...q,attempt:q.attempt+1}))}>Повторить</button>}
    {data?.available===true&&<>
      <b>Весь подтверждённый снимок (не только результаты поиска)</b>
      <div className="grid2">
        {([['Всего записей',data.counts.total],['С расширенной справкой',data.counts.repair],['Без справки',data.counts.missing],['С контрольными значениями',data.counts.measurements],['С проводкой',data.counts.wiring],['С отметкой сверки страницы',data.counts.reviewed]] as const).map(([label,n])=><div key={label} className="card"><span className="note">{label}</span><h3>{n}</h3></div>)}
      </div>
      <form className="stack" onSubmit={e=>{e.preventDefault();submit();}}>
        <label className="stack">Семейство ЭБУ<select className="field" value={family} onChange={e=>{setFamily(e.target.value);setFormat('');}}>
          <option value="">Все семейства</option>{data.families.map(f=><option key={f.family} value={f.family}>{f.family} ({f.repair}/{f.total})</option>)}
        </select></label>
        <label className="stack">Формат кода<select className="field" disabled={!formatsConfirmed} value={format} onChange={e=>setFormat(e.target.value)}><option value="">Все форматы</option>{formats.map(f=><option key={f} value={f}>{f}</option>)}</select>{!formatsConfirmed&&<span className="note">Нажмите «Найти» для подтверждения форматов выбранного семейства.</span>}</label>
        <label className="stack">Точный код<input className="field" value={code} maxLength={64} onChange={e=>setCode(e.target.value)} placeholder="SPN 789 FMI 2, S1A CONT, 00068"/></label>
        <label className="stack">Наполненность<select className="field" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">Все записи</option><option value="repair">Есть справка</option><option value="missing">Нет справки</option><option value="measurements">Есть контрольные значения</option><option value="wiring">Есть проводка</option><option value="reviewed">Отмечена сверка страницы</option>
        </select></label>
        <button className="btn" type="submit">Найти</button><button className="btn ghost small" type="button" onClick={reset}>Сбросить условия</button>
      </form>
      {stale&&<p className="banner warn" role="status">Последняя подтверждённая выдача, не результат текущего запроса. Запрошенная страница {query.page}; показана страница {data.page}.</p>}
      {draftDirty&&<p className="note">Условия изменены, нажмите «Найти» для применения.</p>}
      <p className="note">Применено: {applied}. Найдено: {data.total} · страница {data.page}. Коды сравниваются точно, включая ведущие нули.</p>
      {data.searchCounts&&<p className="note">По этому поиску: со справкой {data.searchCounts.repair}, без справки {data.searchCounts.missing}, с контрольными значениями {data.searchCounts.measurements}.</p>}
      {!data.records.length&&<div className="card stack"><p>Для применённых условий на этой странице записей нет.</p><div className="row">{code&&<button className="btn ghost small" onClick={clearCode}>Очистить точный код</button>}{family&&<button className="btn ghost small" onClick={clearFamily}>Все семейства</button>}</div></div>}
      {data.records.map(r=><article key={JSON.stringify([r.family,r.format,r.code])} className="card stack">
        <h3>{r.code}</h3><span className="note">{r.family} · {r.format}</span><p>{r.description}</p>
        <details><summary>Расширенная справка</summary><p>{r.scope}</p>
          {r.repair?<div className="stack">
            <p className="note">{r.repair.originalPageReviewed?'Есть отметка визуальной сверки страницы; это не подтверждение применимости.':'Предварительная справка; оригинал требует сверки.'}</p>
            <b>Где искать</b><p>{r.repair.location}</p>
            <b>Что проверить</b><ol>{r.repair.checks.map((v,i)=><li key={i}>{v}</li>)}</ol>
            <b>Контрольные значения / условия DTC</b>{r.repair.measurements.length?<ul>{r.repair.measurements.map((v,i)=><li key={i}>{v}</li>)}</ul>:<p>Не внесены</p>}
            <b>Проводка</b><p>{r.repair.wiring||'Точная схема не внесена'}</p><p className="note">{r.repair.scope}</p>
            {r.repair.materials.map(m=><div key={m.url}><SourceLink url={m.url} title={m.title}/></div>)}
          </div>:<p>Расширенной справки нет; точную причину не устанавливаем.</p>}
          <SourceLink url={r.source} title="Исходный документ"/>
        </details>
      </article>)}
      <div className="between"><button className="btn ghost" disabled={busy||(data.page<=1&&query.page<=1)} onClick={()=>goPage(stale?data.page:Math.max(1,data.page-1))}>Назад</button><button className="btn ghost" disabled={busy||stale||draftDirty||!data.hasMore} onClick={()=>goPage(data.page+1)}>Далее</button></div>
    </>}
  </section>;
}
