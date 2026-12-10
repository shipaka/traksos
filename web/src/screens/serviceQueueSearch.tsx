import {useState} from 'react';

/** Draft is local to the mounted account/workspace. Applying a search is one
 * request, not one per keystroke. Parent keeps this mounted during reads. */
function normalizedQueueQuery(value:string):string {
  const trimmed=value.trim();
  const compact=trimmed.toUpperCase().replace(/\s+/g,'');
  return /^[ABEKMHOPCTYXАВЕКМНОРСТУХ]\d{3}[ABEKMHOPCTYXАВЕКМНОРСТУХ]{2}\d{2,3}$/.test(compact)
    ? compact.replace(/[ABEKMHOPCTYX]/g,c=>'АВЕКМНОРСТУХ'['ABEKMHOPCTYX'.indexOf(c)]) : trimmed;
}
export function ServiceQueueSearch({label,placeholder,value,onSearch}:{label:string;placeholder?:string;value:string;onSearch:(value:string)=>void}){
  const [draft,setDraft]=useState(value);
  return <form className="stack" onSubmit={e=>{e.preventDefault();const query=normalizedQueueQuery(draft);setDraft(query);onSearch(query);}}>
    <label className="stack"><span className="label">{label}</span>
      <input className="field" type="search" maxLength={100} placeholder={placeholder} value={draft} onChange={e=>setDraft(e.target.value)}/>
    </label>
    <div className="row">
      <button type="submit" className="btn ghost small">Найти</button>
      {(draft||value)&&<button type="button" className="btn ghost small" onClick={()=>{setDraft('');onSearch('');}}>Сбросить поиск</button>}
    </div>
    {normalizedQueueQuery(draft)!==normalizedQueueQuery(value)&&<small className="note">Нажмите «Найти» для применения запроса.</small>}
  </form>;
}
