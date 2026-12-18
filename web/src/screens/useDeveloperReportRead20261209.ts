import {useEffect,useRef,useState} from 'react';
import {ApiError,get,getToken,getSessionEpoch} from '../api.ts';
import {validDeveloperReportResults} from './adminReportPresentation20261209.ts';
type State<T>={key:string;data:T[]|null;loading:boolean;error:string;readAt:number|null};
export function useDeveloperReportRead<T extends {id:string}>(scope:string,enabled:boolean,reportId:string|null,offset=0){
  const key=JSON.stringify([scope,getSessionEpoch(),reportId,offset]);
  const live=useRef(key);live.current=key;
  const [state,setState]=useState<State<T>>({key:'',data:null,loading:false,error:'',readAt:null});
  const refresh=useRef<()=>void>(()=>{});
  useEffect(()=>{
    const epoch=getSessionEpoch(),token=getToken();let alive=true,blocked=false,running=false,serial=0;
    const empty=(error='',loading=false)=>({key,data:null,loading,error,readAt:null});
    const valid=()=>alive&&!blocked&&enabled&&!!token&&getToken()===token&&getSessionEpoch()===epoch&&live.current===key&&navigator.onLine!==false;
    const clear=(error:string)=>{serial++;running=false;setState(empty(error));};
    const run=async()=>{
      if(!valid()||running)return;
      running=true;const request=++serial;
      setState(old=>old.key===key?{...old,loading:true,error:''}:empty('',true));
      try{
        const data=await get<unknown>('/api/admin/developer-reports'+(reportId?'?id='+encodeURIComponent(reportId):offset?'?offset='+offset:''));
        if(!validDeveloperReportResults<T>(data,reportId))throw Error('invalid report result');
        if(valid()&&request===serial)setState({key,data,loading:false,error:'',readAt:Date.now()});
      }catch(e){
        if(valid()&&request===serial){
          const transient=!reportId&&e instanceof ApiError&&e.status>=500&&e.status<=599;
          setState(old=>transient&&old.key===key&&old.data?{...old,loading:false,error:'Временная ошибка чтения'}:empty(reportId?'Не удалось проверить точный номер':'Не удалось проверить очередь'));
        }
      }finally{if(request===serial)running=false;}
    };
    const invalidate=()=>{blocked=true;clear('Сессия изменилась. Откройте раздел снова.');};
    const offline=()=>clear('Нет связи; очередь скрыта.');
    const online=()=>{if(valid())void run();};
    const connection=(e:Event)=>{if((e as CustomEvent<{online?:boolean}>).detail?.online===false)offline();else online();};
    const auth=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    for(const event of auth)window.addEventListener(event,invalidate);
    window.addEventListener('offline',offline);window.addEventListener('online',online);window.addEventListener('traksos-connection',connection);
    refresh.current=()=>void run();setState(empty('',enabled));if(valid())void run();else setState(empty(enabled?'Нет подтверждённого доступа или связи.':''));
    const timer=window.setInterval(()=>void run(),15000);
    return()=>{alive=false;serial++;window.clearInterval(timer);for(const event of auth)window.removeEventListener(event,invalidate);window.removeEventListener('offline',offline);window.removeEventListener('online',online);window.removeEventListener('traksos-connection',connection);refresh.current=()=>{};};
  },[key,enabled,reportId,offset]);
  const current=enabled&&!!getToken()&&navigator.onLine!==false&&state.key===key?state:null;
  return {data:current?.data??null,error:current?.error??'',loading:current?.loading??false,readAt:current?.readAt??null,reload:()=>refresh.current()};
}
