import {useState} from 'react';

const PAGE_SIZE=20;
const normalize=(value:unknown)=>String(value??'').toLocaleLowerCase('ru-RU').trim().replace(/ё/g,'е');
/** Only the recent closed bookings already returned by /api/base.
 * No claim to search all historic workshop records. */
export function useStoRecentHistory<T extends {number?:unknown;vehicle?:any;client?:any;needName?:unknown;statusName?:unknown;works?:unknown[]}>(items:T[],onChange?:()=>void){
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const words=normalize(query).split(/\s+/).filter(Boolean);
  const filtered=items.filter(b=>{
    const haystack=normalize([b.number,b.vehicle?.brand,b.vehicle?.model,b.vehicle?.year,
      b.vehicle?.plate,b.client?.name,b.needName,b.statusName,...(Array.isArray(b.works)?b.works:[])].join(' '));
    return words.every(word=>haystack.includes(word));
  });
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  const current=Math.min(page,pages);
  const rows=filtered.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE);
  const changeQuery=(value:string)=>{setQuery(value);setPage(1);onChange?.();};
  const move=(value:number)=>{setPage(Math.max(1,Math.min(pages,value)));onChange?.();};
  const controls=<div className="stack" aria-label="История СТО за 30 дней">
    <p className="note">Здесь закрытые, отклонённые и отменённые записи, обновлённые за последние 30 дней. Более ранние записи в этом списке недоступны.</p>
    <label className="stack"><span className="label">Поиск по недавней истории</span>
      <input className="field" type="search" maxLength={100} value={query} placeholder="Номер, машина, клиент, работа"
        onChange={e=>changeQuery(e.target.value)}/>
    </label>
    {query&&<button type="button" className="btn ghost small" onClick={()=>changeQuery('')}>Сбросить поиск</button>}
    <span className="note" role="status">Найдено: {filtered.length} из {items.length} · страница {current} из {pages}</span>
    {pages>1&&<div className="row">
      <button type="button" className="btn ghost small" disabled={current===1} onClick={()=>move(current-1)}>Предыдущая страница истории</button>
      <button type="button" className="btn ghost small" disabled={current===pages} onClick={()=>move(current+1)}>Следующая страница истории</button>
    </div>}
  </div>;
  return {rows,controls,query};
}
