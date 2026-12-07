import {useState} from 'react';

/** Draft is local to the mounted account/workspace. Applying a search is one
 * request, not one per keystroke. Parent keeps this mounted during reads. */
export function ServiceQueueSearch({label,placeholder,value,onSearch}:{label:string;placeholder?:string;value:string;onSearch:(value:string)=>void}){
  const [draft,setDraft]=useState(value);
  return <form className="stack" onSubmit={e=>{e.preventDefault();onSearch(draft.trim());}}>
    <label className="stack"><span className="label">{label}</span>
      <input className="field" type="search" maxLength={100} placeholder={placeholder} value={draft} onChange={e=>setDraft(e.target.value)}/>
    </label>
    <div className="row">
      <button type="submit" className="btn ghost small">Найти</button>
      {(draft||value)&&<button type="button" className="btn ghost small" onClick={()=>{setDraft('');onSearch('');}}>Сбросить поиск</button>}
    </div>
    {draft.trim()!==value.trim()&&<small className="note">Нажмите «Найти» для применения запроса.</small>}
  </form>;
}
