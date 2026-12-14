import { useEffect,useState } from 'react';
import { get } from '../api.ts';
type Row={
 id:string;category:'special-equipment';subcategory:'hdd';make:string;model:string;year:number;
 observedBuildMonth:string;engine:string;title:string;sourceDate:string;scopeNote:string;
 status:'field_observation';fullGuidanceAvailable:false;fuse:string;ratingA:number;factoryLabel:string;
 wireLabel:string;consumers:string[];powerNote:string;wiringNote:string;
};
type Result={publication:'basic_field_observations';records:Row[]};
type Request={query:string;make:string;model:string;year:string;attempt:number};
function validResult(value:unknown):value is Result {
 if(!value||typeof value!=='object')return false;
 const r=value as Result;
 return r.publication==='basic_field_observations'&&Array.isArray(r.records)&&r.records.every(x=>
   !!x&&x.category==='special-equipment'&&x.subcategory==='hdd'&&x.status==='field_observation'&&
   x.fullGuidanceAvailable===false&&Number.isInteger(x.year)&&Number.isFinite(x.ratingA)&&
   [x.id,x.make,x.model,x.observedBuildMonth,x.engine,x.title,x.sourceDate,x.scopeNote,x.fuse,x.factoryLabel,x.wireLabel,x.powerNote,x.wiringNote].every(s=>typeof s==='string')&&
   Array.isArray(x.consumers)&&x.consumers.every(v=>typeof v==='string'));
}
export function SpecialFieldCatalog(){
 const [query,setQuery]=useState(''),[make,setMake]=useState(''),[model,setModel]=useState(''),[year,setYear]=useState('');
 const [request,setRequest]=useState<Request|null>(null);
 const [data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const validYear=!year||(/^\d{4}$/.test(year)&&Number(year)>=1900&&Number(year)<=2100);
 useEffect(()=>{
   if(!request)return;
   let active=true;
   const q=new URLSearchParams({query:request.query});
   if(request.make)q.set('make',request.make);
   if(request.model)q.set('model',request.model);
   if(request.year)q.set('year',request.year);
   get('/api/techbase/special-field-cards?'+q).then((value:unknown)=>{
     if(!validResult(value))throw Error('response');
     if(active)setData(value);
   }).catch(()=>{if(active)setError('Не удалось получить полевые карточки. Проверьте подключение и доступ.');})
     .finally(()=>{if(active)setBusy(false);});
   return()=>{active=false;};
 },[request]);
 function submit(){
   if(busy||!query.trim()||!validYear)return;
   setData(null);setError('');setBusy(true);
   setRequest(old=>({query:query.trim(),make:make.trim(),model:model.trim(),year,attempt:(old?.attempt??0)+1}));
 }
 return <details className="card stack" aria-label="Поиск по спецтехнике">
   <summary><b>Спецтехника · Полевые сведения</b></summary>
   <p className="note">Установки ГНБ. Наблюдения на отдельных машинах, не заводские схемы.</p>
   <form className="stack" onSubmit={e=>{e.preventDefault();submit();}}>
     <label className="stack">Предохранитель, провод или симптом<input className="field" required maxLength={200} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Goodeng GS420-LS FU6"/></label>
     <div className="grid2">
       <label className="stack">Марка спецтехники<input className="field" maxLength={100} value={make} onChange={e=>setMake(e.target.value)}/></label>
       <label className="stack">Модель спецтехники<input className="field" maxLength={100} value={model} onChange={e=>setModel(e.target.value)}/></label>
       <label className="stack">Год выпуска спецтехники<input className="field" maxLength={4} inputMode="numeric" value={year} aria-invalid={!validYear} onChange={e=>setYear(e.target.value)}/></label>
     </div>
     {!validYear&&<p role="alert">Введите год от 1900 до 2100.</p>}
     <button className="btn" type="submit" disabled={busy||!query.trim()||!validYear}>Найти по спецтехнике</button>
   </form>
   {busy&&<p role="status">Загрузка полевых сведений…</p>}
   {error&&<p role="alert">{error}</p>}
   {data&&<div className="stack">
     <p role="status">Найдено: {data.records.length}</p>
     {!data.records.length&&<p>По заданным условиям полевых сведений нет.</p>}
     {data.records.map(row=><article className="card stack" key={row.id}>
       <h3>{row.make} {row.model} · {row.fuse} {row.ratingA} А</h3>
       <span className="note">ГНБ · {row.observedBuildMonth} · {row.engine}</span>
       <p>Маркировка: {row.factoryLabel} · {row.wireLabel}</p>
       <b>Наблюдавшиеся потребители</b>
       <ul>{row.consumers.map(v=><li key={v}>{v}</li>)}</ul>
       <p>{row.powerNote}</p><p>{row.wiringNote}</p>
       <p className="note">{row.scopeNote} Источник: полевая диагностика {row.sourceDate}.</p>
       <p className="note">Расширенная ремонтная карточка и схема пока не опубликованы.</p>
     </article>)}
   </div>}
 </details>;
}
