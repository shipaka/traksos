import { useEffect, useState } from 'react';
import { api } from '../api.ts';

type Counts={total:number;repair:number;missing:number;measurements:number;wiring:number;reviewed:number};
type Repair={scope:string;location:string;checks:string[];measurements:string[];wiring:string|null;originalPageReviewed:boolean;materials:{title:string;url:string}[]};
type RecordRow={family:string;format:string;code:string;description:string;source:string;scope:string;repair?:Repair|null};
type Result={available:false;publication:'research_only';reason?:'snapshot_rejected'|'not_configured'}|{available:true;publication:'research_only';sha256:string;counts:Counts;families:({family:string}&Counts)[];formats:string[];total:number;page:number;pageSize:number;hasMore:boolean;records:RecordRow[]};
const endpoint='/api/admin/mini-research/repair-catalog';
function safeLink(url:string):boolean{
  try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
function SourceLink({url,title}:{url:string;title:string}){
  return safeLink(url)?<a href={url} target="_blank" rel="noopener noreferrer">{title}</a>:<span>Некорректная ссылка</span>;
}
export function MiniRepairCatalogReview(){
  const [family,setFamily]=useState(''),[format,setFormat]=useState(''),[code,setCode]=useState(''),[filter,setFilter]=useState('all');
  const [query,setQuery]=useState({family:'',format:'',code:'',filter:'all',page:1,attempt:0});
  const [data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [applied,setApplied]=useState<typeof query|null>(null);
  useEffect(()=>{
    let active=true;
    const params=new URLSearchParams({filter:query.filter,page:String(query.page)});
    if(query.family)params.set('family',query.family);
    if(query.format)params.set('format',query.format);
    if(query.code)params.set('code',query.code);
    setBusy(true);setError('');
    api('GET',endpoint+'?'+params).then((r:Result)=>{
      if(!r||r.publication!=='research_only'||(r.available!==true&&r.available!==false))throw Error('response');
      if(r.available&&(!Array.isArray(r.records)||!Array.isArray(r.families)||!Array.isArray(r.formats)||!r.counts))throw Error('response');
      if(active){setData(r);setApplied(query);}
    }).catch(()=>{if(active)setError('Не удалось загрузить исследовательскую базу.');})
      .finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[query]);
  function submit(){setQuery(q=>({family,format:applied?.family===family?format:'',code:code.trim(),filter,page:1,attempt:q.attempt+1}));}
  const stale=!!data&&(busy||!!error||applied!==query);
  const dirty=!!applied&&(family!==applied.family||format!==applied.format||code.trim()!==applied.code||filter!==applied.filter);
  const formatsReady=applied?.family===family;
  return <section className="card stack" aria-label="Расширенная справка мини-диагностики">
    <h2>Расширенная справка · ТехБаза</h2>
    <p className="banner warn">Внутренняя исследовательская база. Не опубликовано для клиентов. Перед измерениями сверить точный блок и оригинал документа.</p>
    {busy&&<p role="status">Загрузка каталога…</p>}
    {error&&<p role="alert">{error}</p>}
    {data?.available===false&&<p>{data.reason==='snapshot_rejected'?'Снимок справочника отклонён проверкой целостности или формата.':'Проверенный пакет справочника ещё не настроен на сервере.'} Данные не подменяются демо-записями.</p>}
    {(error||data?.available===false)&&<button className="btn ghost" onClick={()=>setQuery(q=>({...q,attempt:q.attempt+1}))}>Повторить</button>}
    {data?.available===true&&<>
      {stale&&<p role="status">Показана последняя подтверждённая выдача. Новые условия ещё не подтверждены.</p>}
      <h3>Весь снимок (не результаты поиска)</h3>
      <div className="grid2">
        {([['Всего записей',data.counts.total],['С расширенной справкой',data.counts.repair],['Без справки',data.counts.missing],['С контрольными значениями',data.counts.measurements],['С проводкой',data.counts.wiring],['С отметкой сверки страницы',data.counts.reviewed]] as const).map(([label,n])=><div key={label} className="card"><span className="note">{label}</span><h3>{n}</h3></div>)}
      </div>
      <form className="stack" onSubmit={e=>{e.preventDefault();submit();}}>
        <label className="stack">Семейство ЭБУ<select className="field" value={family} onChange={e=>{setFamily(e.target.value);setFormat('');}}>
          <option value="">Все семейства</option>{data.families.map(f=><option key={f.family} value={f.family}>{f.family} ({f.repair}/{f.total})</option>)}
        </select></label>
        <label className="stack">Формат кода<select className="field" value={format} disabled={!formatsReady} onChange={e=>setFormat(e.target.value)}><option value="">Все форматы</option>{(formatsReady?data.formats:[]).map(f=><option key={f} value={f}>{f}</option>)}</select></label>
        {!formatsReady&&<p className="note">Нажмите «Найти», чтобы получить форматы выбранного семейства.</p>}
        <label className="stack">Точный код<input className="field" value={code} maxLength={64} onChange={e=>setCode(e.target.value)} placeholder="SPN 789 FMI 2, S1A CONT, 00068"/></label>
        <label className="stack">Наполненность<select className="field" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">Все записи</option><option value="repair">Есть справка</option><option value="missing">Нет справки</option><option value="measurements">Есть контрольные значения</option><option value="wiring">Есть проводка</option><option value="reviewed">Отмечена сверка страницы</option>
        </select></label>
        <button className="btn" type="submit">Найти</button>
      </form>
      {dirty&&<p className="note">Условия изменены. Нажмите «Найти».</p>}
      {applied&&<p className="note">Применено: {applied.family||'все семейства'} · {applied.format||'все форматы'} · {applied.code||'любой код'} · {applied.filter}</p>}
      <p className="note">Найдено по поиску: {data.total} · страница {data.page}. Коды сравниваются точно, включая ведущие нули.</p>
      {!stale&&data.total===0&&<div className="stack"><p>По этим условиям совпадений нет.</p><button className="btn ghost" onClick={()=>{setCode('');setQuery(q=>({...q,family,format:formatsReady?format:'',code:'',filter,page:1,attempt:q.attempt+1}));}}>Очистить точный код</button><button className="btn ghost" onClick={()=>{setFamily('');setFormat('');setCode('');setFilter('all');setQuery(q=>({family:'',format:'',code:'',filter:'all',page:1,attempt:q.attempt+1}));}}>Сбросить все фильтры</button></div>}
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
      <div className="between"><button className="btn ghost" disabled={busy||(!error&&data.page<=1)||dirty} onClick={()=>applied&&setQuery({...applied,page:error?data.page:data.page-1,attempt:query.attempt+1})}>Назад</button><button className="btn ghost" disabled={stale||dirty||!data.hasMore} onClick={()=>setQuery(q=>({...q,page:data.page+1}))}>Далее</button></div>
    </>}
  </section>;
}
