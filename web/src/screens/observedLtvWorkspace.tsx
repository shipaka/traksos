import {useEffect,useRef,useState} from "react";
import {ApiError,get,getToken,onEvent} from "../api.ts";
import {ObservedLtvPanel} from "./observedLtvPanel.tsx";
import {decodeLtvCapability,ltvDiscoveryApplicable,ltvLeaseApplicable,
  type LtvCapabilityLease,type LtvDiscoveryFence} from "./observedLtvCapability.ts";

import {observedLtvPaths} from "./observedLtvStaffPaths.ts";

export interface LtvWorkspaceContext {
  // Host must change this on every authenticated workspace/session change,
  // even logout/login with the same token. It is not a financial permission.
  sessionEpoch:string;
  sessionToken:string;
}
type State={kind:"idle"|"loading"|"unavailable"|"denied"|"limited"|"error"}|
  {kind:"ready";lease:LtvCapabilityLease};
const foreground=()=>document.visibilityState==="visible";
const online=()=>navigator.onLine;
/** Integration candidate only. Mount in the authenticated admin workspace
 * after the host enables the complete server feature; no role-derived grant.
 */
export function ObservedLtvWorkspace({enabled,context,staffAssignmentId}:{enabled?:boolean;context?:LtvWorkspaceContext|null;staffAssignmentId?:string}){
  if(enabled!==true||!context?.sessionEpoch||!context.sessionToken||context.sessionToken!==getToken())return null;
  if(!observedLtvPaths(staffAssignmentId))return null;
  return <BoundWorkspace key={JSON.stringify([context.sessionEpoch,staffAssignmentId])} context={context} staffAssignmentId={staffAssignmentId}/>;
}
function BoundWorkspace({context,staffAssignmentId}:{context:LtvWorkspaceContext;staffAssignmentId?:string}){
  const [state,setState]=useState<State>({kind:"idle"});
  const [connected,setConnected]=useState(()=>foreground()&&online());
  const initial=useRef({...context});
  const generation=useRef(0),busy=useRef(false),invalid=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const cancelTimer=()=>{
    if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}
  };
  const clear=()=>{
    ++generation.current;busy.current=false;cancelTimer();
    setState({kind:"idle"});setConnected(foreground()&&online());
  };
  useEffect(()=>{
    const auth=()=>{invalid.current=true;clear();};
    const network=(e:Event)=>{
      if((e as CustomEvent<{online?:boolean}>).detail?.online===false){clear();setConnected(false);}
    };
    const off=onEvent(e=>{if(staffAssignmentId!==undefined&&e.type==="platform_staff_cabinet")auth();});
    window.addEventListener("traksos-auth-session-change",auth);
    document.addEventListener("visibilitychange",clear);
    window.addEventListener("online",clear);window.addEventListener("offline",clear);
    window.addEventListener("pagehide",clear);window.addEventListener("pageshow",clear);
    window.addEventListener("traksos-auth-external-change",auth);
    window.addEventListener("traksos-auth-expired",auth);
    window.addEventListener("traksos-connection",network);
    return ()=>{
      ++generation.current;busy.current=false;cancelTimer();
      off();window.removeEventListener("traksos-auth-session-change",auth);
      document.removeEventListener("visibilitychange",clear);
      window.removeEventListener("online",clear);window.removeEventListener("offline",clear);
      window.removeEventListener("pagehide",clear);window.removeEventListener("pageshow",clear);
      window.removeEventListener("traksos-auth-external-change",auth);
      window.removeEventListener("traksos-auth-expired",auth);
      window.removeEventListener("traksos-connection",network);
    };
  },[]);
  const sameSession=()=>initial.current.sessionEpoch===context.sessionEpoch&&
    initial.current.sessionToken===context.sessionToken&&context.sessionToken===getToken();
  const allowed=()=>sameSession()&&!invalid.current&&foreground()&&online();
  const discover=async()=>{
    if(!allowed()||busy.current)return;
    cancelTimer();busy.current=true;setConnected(true);
    const requestGeneration=++generation.current,requestToken=getToken(),requestParentEpoch=context.sessionEpoch,
      startedMs=Date.now(),monotonicStart=performance.now();
    const fence=():LtvDiscoveryFence=>({requestGeneration,currentGeneration:generation.current,
      requestToken,currentToken:getToken(),requestParentEpoch,currentParentEpoch:initial.current.sessionEpoch,
      startedMs,nowMs:Date.now(),monotonicStart,monotonicNow:performance.now(),
      foreground:foreground(),online:online()});
    const applicable=()=>allowed()&&ltvDiscoveryApplicable(fence());
    setState({kind:"loading"});
    try{
      const paths=observedLtvPaths(staffAssignmentId);
      if(!paths)return;
      const payload=await get<unknown>(paths.discovery);
      if(!applicable())return;
      const lease=decodeLtvCapability(payload,fence());
      if(!applicable())return;
      if(!lease){setState({kind:"unavailable"});return;}
      if(!ltvLeaseApplicable(lease,getToken(),Date.now(),performance.now(),foreground(),online()))return;
      setState({kind:"ready",lease});
      // Clear parent capability AND unmount the sensitive report panel.
      timer.current=setTimeout(()=>{if(requestGeneration===generation.current)clear();},
        Math.max(0,Math.min(lease.capability.validUntilMs-Date.now(),
          lease.durationMs-(performance.now()-lease.monotonicReceived))));
    }catch(error){
      if(!applicable())return;
      if(error instanceof ApiError&&(error.status===401||error.status===403)){
        invalid.current=true;setState({kind:"denied"});
      }else if(error instanceof ApiError&&error.status===404)setState({kind:"unavailable"});
      else if(error instanceof ApiError&&error.status===429)setState({kind:"limited"});
      else setState({kind:"error"});
    }finally{
      if(requestGeneration===generation.current){
        busy.current=false;
        if(!applicable())setState(s=>s.kind==="loading"?{kind:"idle"}:s);
      }
    }
  };
  if(!sameSession()||(invalid.current&&state.kind!=="denied"))return null;
  const lease=state.kind==="ready"&&connected&&allowed()&&
    ltvLeaseApplicable(state.lease,getToken(),Date.now(),performance.now(),foreground(),online())?state.lease:null;
  return <section className="card stack" aria-label="Финансовая аналитика">
    <b>Финансовая аналитика</b>
    <p className="note">Отчёт доступен только при подтверждённых полномочиях. Данные не загружаются автоматически.</p>
    <button className="btn ghost" type="button" disabled={!allowed()||state.kind==="loading"} onClick={()=>void discover()}>
      {state.kind==="loading"?"Проверка…":lease?"Проверить доступ заново":"Проверить доступ к отчёту"}
    </button>
    <div role="status" aria-live="polite">
      {!connected&&<p className="note">Доступ очищен. Проверьте соединение и запросите его заново.</p>}
      {connected&&state.kind==="unavailable"&&<p className="note">Подтверждённый отчёт недоступен.</p>}
      {connected&&state.kind==="denied"&&<p className="note">Доступ не подтверждён. Откройте кабинет заново.</p>}
      {connected&&state.kind==="limited"&&<p className="note">Лимит запросов. Повторите позже.</p>}
      {connected&&state.kind==="error"&&<p className="note">Не удалось проверить доступ.</p>}
    </div>
    {lease&&<ObservedLtvPanel capability={lease.capability} staffAssignmentId={staffAssignmentId}/>}
  </section>;
}
