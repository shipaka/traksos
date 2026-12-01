import { useEffect,useRef,useState } from 'react';
import { getToken } from '../api.ts';
/** No persistence; invalidate responses on account/visibility/route changes. */
export function useReviewSession(reset:()=>void){
  const serial=useRef(0),working=useRef(false),resetRef=useRef(reset);
  resetRef.current=reset;
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  function ticket(){
    const n=++serial.current,token=getToken();
    return ()=>!!token&&n===serial.current&&getToken()===token&&document.visibilityState==='visible';
  }
  useEffect(()=>{
    const invalidate=()=>{serial.current++;working.current=false;setBusy(false);setError('');resetRef.current();};
    const events=['traksos-auth-external-change','traksos-auth-expired','pagehide'];
    events.forEach(e=>window.addEventListener(e,invalidate));document.addEventListener('visibilitychange',invalidate);
    return()=>{serial.current++;working.current=false;events.forEach(e=>window.removeEventListener(e,invalidate));document.removeEventListener('visibilitychange',invalidate);};
  },[]);
  async function run(task:(live:()=>boolean)=>Promise<void>){
    if(working.current||!getToken()||document.visibilityState!=='visible')return;
    const live=ticket();working.current=true;setBusy(true);setError('');
    try{await task(live);}catch{if(live())setError('Операция не подтверждена. Обновите состояние, не повторяйте решение автоматически.');}
    finally{if(live()){working.current=false;setBusy(false);}}
  }
  return {busy,error,run,ticket};
}
