import {useId,useRef,useState} from 'react';
import {keepPartnerSearchVisible} from './partnerQueueSearchFocus20261211.ts';

function normalizedQueueQuery(value:string):string {
  const trimmed=value.trim(),compact=trimmed.toUpperCase().replace(/\s+/g,'');
  return /^[ABEKMHOPCTYXАВЕКМНОРСТУХ]\d{3}[ABEKMHOPCTYXАВЕКМНОРСТУХ]{2}\d{2,3}$/.test(compact)
    ?compact.replace(/[ABEKMHOPCTYX]/g,c=>'АВЕКМНОРСТУХ'['ABEKMHOPCTYX'.indexOf(c)]):trimmed;
}

/** Draft is local to the mounted account/workspace. Applying a search is one
 * request, not one per keystroke. Parent keeps this mounted during reads. */
export function ServiceQueueSearch({label,placeholder,hint,value,onSearch,partnerFocus=false,normalizeInspectionPlate=false}:{label:string;placeholder?:string;hint?:string;value:string;onSearch:(value:string)=>void;partnerFocus?:boolean;normalizeInspectionPlate?:boolean}){
  const [draft,setDraft]=useState(value);
  const hintId=useId();
  const input=useRef<HTMLInputElement>(null);
  return <form className="stack" onSubmit={e=>{e.preventDefault();const query=normalizeInspectionPlate?normalizedQueueQuery(draft):draft.trim();if(normalizeInspectionPlate)setDraft(query);onSearch(query);}}>
    <label className="stack"><span className="label">{label}</span>
      <input ref={input} onFocus={partnerFocus?e=>keepPartnerSearchVisible(e.currentTarget):undefined} className="field" type="search" maxLength={100} aria-describedby={hint?hintId:undefined} placeholder={placeholder} value={draft} onChange={e=>setDraft(e.target.value)}/>
    </label>
    {hint&&<small className="note" id={hintId}>{hint}</small>}
    <div className="row">
      <button type="submit" className="btn ghost small">Найти</button>
      {(draft||value)&&<button type="button" className="btn ghost small" onClick={()=>{if(partnerFocus)input.current?.focus();setDraft('');onSearch('');}}>Сбросить поиск</button>}
    </div>
    {draft.trim()!==value.trim()&&<small className="note">Нажмите «Найти» для применения запроса.</small>}
  </form>;
}
