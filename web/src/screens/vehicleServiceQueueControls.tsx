import {useEffect,useRef,useState} from 'react';
import {get,getToken,onEvent} from '../api.ts';

/** Use a local generation as a React key; never put bearer credentials in keys,
 * URLs or displayed data. Auth events retire all screen-local input. */
export function useVehicleQueueSession(){
  const [epoch,setEpoch]=useState(0);
  useEffect(()=>{
    const retire=()=>setEpoch(v=>v+1);
    window.addEventListener('traksos-auth-session-change',retire);
    return ()=>window.removeEventListener('traksos-auth-session-change',retire);
  },[]);
  return epoch;
}
export function useVehicleQueuePage<T>(path:string,scope:string,enabled:boolean,decode:(value:unknown)=>T){
  const [revision,setRevision]=useState(0);
  const key=scope+'|'+path+'|'+revision;
  const live=useRef(key);live.current=key;
  const serial=useRef(0);
  const [state,setState]=useState<{key:string;data:T|null;error:string}>({key:'',data:null,error:''});
  const reload=()=>{serial.current++;setState({key:'',data:null,error:''});setRevision(v=>v+1);};
  useEffect(()=>{
    const expected=++serial.current,token=getToken();
    setState({key:'',data:null,error:''});
    if(!enabled||!token)return;
    const valid=()=>serial.current===expected&&live.current===key&&getToken()===token;
    get<unknown>(path).then(value=>{
      if(!valid())return;
      const data=decode(value);
      if(valid())setState({key,data,error:''});
    }).catch(error=>{
      if(valid())setState({key,data:null,error:error instanceof Error?error.message:'Не удалось загрузить реестр'});
    });
    return ()=>{serial.current++;};
  },[key,enabled]);
  useEffect(()=>{
    if(!enabled)return;
    const off=onEvent(e=>{if(e.type==='vehicle_service'||e.type==='connection_restored')reload();});
    window.addEventListener('traksos-auth-session-change',reload);
    return ()=>{off();window.removeEventListener('traksos-auth-session-change',reload);};
  },[scope,enabled]);
  const current=enabled&&state.key===key?state:null;
  return {data:current?.data??null,error:current?.error??'',loading:enabled&&!current,reload};
}
export function VehicleQueueSearch({search,setSearch,apply,clear,reload,disabled=false}:{
  search:string;setSearch:(value:string)=>void;apply:()=>void;clear:()=>void;reload:()=>void;disabled?:boolean;
}){
  return <form className="stack" onSubmit={e=>{e.preventDefault();if(!disabled)apply();}}>
    <label className="stack"><span className="label">Поиск заявки или автомобиля</span>
      <input className="field" type="search" maxLength={100} disabled={disabled}
        placeholder="Номер заявки, марка, модель или госномер" value={search}
        onChange={e=>setSearch(e.target.value)}/></label>
    <div className="row">
      <button type="submit" className="btn small" disabled={disabled}>Найти</button>
      <button type="button" className="btn ghost small" disabled={disabled} onClick={clear}>Сбросить</button>
      <button type="button" className="btn ghost small" disabled={disabled} onClick={reload}>Обновить</button>
    </div>
  </form>;
}
export function VehicleQueuePager({page,count,setPage,disabled=false}:{
  page:number;count:number;setPage:(page:number)=>void;disabled?:boolean;
}){
  const pages=Math.max(1,Math.ceil(count/30));
  return <div className="row" role="group" aria-label="Страницы реестра">
    <button type="button" className="btn ghost small" disabled={disabled||page<=1} onClick={()=>setPage(page-1)}>Предыдущая</button>
    <span>Страница {page} из {pages}</span>
    <button type="button" className="btn ghost small" disabled={disabled||page>=pages} onClick={()=>setPage(page+1)}>Следующая</button>
    {page>pages&&<button type="button" className="btn ghost small" disabled={disabled} onClick={()=>setPage(1)}>К первой странице</button>}
  </div>;
}
