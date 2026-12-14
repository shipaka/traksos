import { useEffect, useState } from 'react';
import { api } from '../api.ts';

type Row={id:string;category:'special-equipment';subcategory:'hdd';make:string;model:string;year:number;observedBuildMonth:string;engine:string;title:string;status:'editorial-pending';sourceIssue:number;sourceDate:string;scopeNote:string};
type Result={publication:'research_only';records:Row[]};
type Search={query:string;make:string;model:string;year:string;attempt:number};
const endpoint='/api/admin/mini-research/special-field-cards';
function isResult(value:unknown):value is Result {
  if(!value||typeof value!=='object')return false;
  const r=value as Result;
  return r.publication==='research_only'&&Array.isArray(r.records)&&r.records.every(x=>
    !!x&&x.category==='special-equipment'&&x.subcategory==='hdd'&&x.status==='editorial-pending'&&
    [x.id,x.make,x.model,x.observedBuildMonth,x.engine,x.title,x.sourceDate,x.scopeNote].every(s=>typeof s==='string')&&
    Number.isInteger(x.year)&&Number.isSafeInteger(x.sourceIssue)&&x.sourceIssue>0);
}
export function SpecialFieldReview(){
  const [query,setQuery]=useState(''),[make,setMake]=useState(''),[model,setModel]=useState(''),[year,setYear]=useState('');
  const [request,setRequest]=useState<Search|null>(null);
  const [data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const validYear=!year||(/^\d{4}$/.test(year)&&Number(year)>=1900&&Number(year)<=2100);
  useEffect(()=>{
    if(!request)return;
    let active=true;
    const params=new URLSearchParams({query:request.query});
    if(request.make)params.set('make',request.make);
    if(request.model)params.set('model',request.model);
    if(request.year)params.set('year',request.year);
    api('GET',endpoint+'?'+params).then((value:unknown)=>{
      if(!isResult(value))throw Error('response');
      if(active)setData(value);
    }).catch(()=>{if(active)setError('Редакционный поиск недоступен. Проверьте права и включение серверного модуля.');})
      .finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[request]);
  function submit(){
    if(!query.trim()||!validYear)return;
    setBusy(true);setError('');setData(null);
    setRequest(old=>({query:query.trim(),make:make.trim(),model:model.trim(),year,attempt:(old?.attempt??0)+1}));
  }
  return <section className="card stack" aria-label="Спецтехника — редакционный поиск">
    <h2>Спецтехника · Полевые карточки</h2>
    <p className="banner warn">Внутренняя проверка. Наблюдения на отдельных машинах не являются заводской схемой. Карточки не опубликованы для клиентов.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();submit();}}>
      <label className="stack">Предохранитель, провод или симптом<input className="field" required maxLength={200} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Например, Goodeng GS420-LS FU6"/></label>
      <div className="grid2">
        <label className="stack">Марка<input className="field" maxLength={100} value={make} onChange={e=>setMake(e.target.value)} placeholder="Goodeng"/></label>
        <label className="stack">Модель<input className="field" maxLength={100} value={model} onChange={e=>setModel(e.target.value)} placeholder="GS420-LS"/></label>
        <label className="stack">Год выпуска<input className="field" maxLength={4} inputMode="numeric" value={year} aria-invalid={!validYear} onChange={e=>setYear(e.target.value)}/></label>
      </div>
      {!validYear&&<p role="alert">Введите год от 1900 до 2100.</p>}
      <button className="btn" type="submit" disabled={!query.trim()||!validYear||busy}>Найти карточки</button>
    </form>
    {busy&&<p role="status">Поиск карточек…</p>}
    {error&&<p role="alert">{error}</p>}
    {data&&<div className="stack">
      <p role="status">Найдено: {data.records.length}</p>
      {!data.records.length&&<p>В редакционном каталоге нет совпадений по заданным условиям.</p>}
      {data.records.map(row=><article className="card stack" key={row.id}>
        <span className="note">Установки ГНБ · {row.make} {row.model} · {row.observedBuildMonth}</span>
        <h3>{row.title}</h3>
        <span className="pill">На редакционной проверке</span>
        <p>{row.engine}</p><p>{row.scopeNote}</p>
        <span className="note">Полевое наблюдение: {row.sourceDate} · задача №{row.sourceIssue}</span>
      </article>)}
    </div>}
  </section>;
}
