import {useLayoutEffect,useRef,useState} from 'react';
import {vehiclePlateSearchKey as plateKey} from './vehiclePlateSearch.ts';

const PAGE_SIZE=20;
const normalize=(value:unknown)=>String(value??'').toLocaleLowerCase('ru-RU').trim().replace(/ё/g,'е');
/** Only the recent closed bookings already returned by /api/base.
 * No claim to search all historic workshop records. */
export function useStoRecentHistory<T extends {number?:unknown;vehicle?:any;client?:any;needName?:unknown;statusName?:unknown;works?:unknown[]}>(items:T[],onChange?:()=>void,initial?:{query:string;page:number}|null,settledRead=false){
  const [query,setQuery]=useState(initial?.query??'');
  const [page,setPage]=useState(initial?.page??1);
  const search=useRef<HTMLInputElement>(null), result=useRef<HTMLSpanElement>(null);
  const pendingFocus=useRef<'search'|'result'|null>(null);
  useLayoutEffect(()=>{
    const target=pendingFocus.current;
    pendingFocus.current=null;
    if(target==='search')search.current?.focus();
    if(target==='result')result.current?.focus();
  },[query,page]);
  const words=normalize(query).split(/\s+/).filter(Boolean), plate=plateKey(query);
  const filtered=items.filter(b=>{
    if(plate&&plateKey(b.vehicle?.plate)===plate)return true;
    const haystack=normalize([b.number,b.vehicle?.brand,b.vehicle?.model,b.vehicle?.year,
      b.vehicle?.plate,b.client?.name,b.needName,b.statusName,...(Array.isArray(b.works)?b.works:[])].join(' '));
    return words.every(word=>haystack.includes(word));
  });
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  const current=Math.min(page,pages);
  // Persist the visible clamp only after a confirmed read. A temporary empty
  // list during loading/error must not erase the page restored by Back.
  useLayoutEffect(()=>{if(settledRead&&page>pages)setPage(pages);},[settledRead,page,pages]);
  const rows=filtered.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE);
  const pageFor=(matches:(item:T)=>boolean)=>{
    const index=filtered.findIndex(matches);
    return index<0?null:Math.floor(index/PAGE_SIZE)+1;
  };
  const changeQuery=(value:string)=>{setQuery(value);setPage(1);onChange?.();};
  const move=(value:number)=>{pendingFocus.current='result';setPage(Math.max(1,Math.min(pages,value)));onChange?.();};
  const controls=<div className="stack" aria-label="История СТО за 30 дней">
    <p className="note">Здесь закрытые, отклонённые и отменённые записи, обновлённые за последние 30 дней. Более ранние записи в этом списке недоступны.</p>
    <label className="stack"><span className="label">Поиск по недавней истории</span>
      <input ref={search} className="field" type="search" maxLength={100} value={query} placeholder="Номер, машина, клиент, работа"
        onChange={e=>changeQuery(e.target.value)}/>
    </label>
    {query&&<button type="button" className="btn ghost small" onClick={()=>{pendingFocus.current='search';changeQuery('');}}>Сбросить поиск</button>}
    <span ref={result} tabIndex={-1} className="note" role="status">Найдено: {filtered.length} из {items.length} · страница {current} из {pages}</span>
    {pages>1&&<nav className="row" aria-label="Страницы истории СТО">
      <button type="button" className="btn ghost small" disabled={current===1} onClick={()=>move(current-1)}>Предыдущая страница истории</button>
      <button type="button" className="btn ghost small" disabled={current===pages} onClick={()=>move(current+1)}>Следующая страница истории</button>
    </nav>}
  </div>;
  return {rows,controls,query,current,pageFor,restorePage:setPage};
}
