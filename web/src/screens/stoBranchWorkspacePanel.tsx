import { useEffect, useRef, useState } from 'react';
import { get, getToken } from '../api.ts';
import { StoResourceWorkspacePanel } from './stoResourceWorkspacePanel.tsx';
import { branchStatuses, decodeStoBranchWorkspace, type StoBranchView } from './stoBranchWorkspaceView.ts';

// Mount only with the verified organization from the parent session/capability.
// This panel does NOT switch the legacy /api/base cabinet or its write actions.
export function StoBranchWorkspacePanel(props:{enabled:boolean;organizationId:string|null;sessionScope:string;resourcesEnabled?:boolean}) {
  if(!props.enabled||!props.organizationId||!props.sessionScope)return null;
  return <ScopedBranchPanel key={JSON.stringify([props.sessionScope,props.organizationId])} organizationId={props.organizationId} resourcesEnabled={props.resourcesEnabled===true}/>;
}
function ScopedBranchPanel({organizationId,resourcesEnabled}:{organizationId:string;resourcesEnabled:boolean}){
  const [selected,setSelected]=useState<string|null>(null);
  const [generation,setGeneration]=useState(0);
  const [visible,setVisible]=useState(()=>document.visibilityState==='visible');
  const [state,setState]=useState<{key:string;token:string|null;data:StoBranchView|null;error:boolean}|null>(null);
  const seq=useRef(0);
  const key=JSON.stringify([organizationId,selected,generation]);
  const activeKey=useRef(key);activeKey.current=key;
  const refresh=()=>{++seq.current;setState(null);setGeneration(n=>n+1);};
  useEffect(()=>{
    const reset=()=>{
      ++seq.current;setState(null);setSelected(null);
      setVisible(document.visibilityState==='visible');
      setGeneration(n=>n+1);
    };
    document.addEventListener('visibilitychange',reset);
    window.addEventListener('traksos-auth-external-change',reset);
    window.addEventListener('traksos-auth-expired',reset);
    window.addEventListener('pagehide',reset);
    window.addEventListener('pageshow',reset);
    return ()=>{
      ++seq.current;
      document.removeEventListener('visibilitychange',reset);
      window.removeEventListener('traksos-auth-external-change',reset);
      window.removeEventListener('traksos-auth-expired',reset);
      window.removeEventListener('pagehide',reset);
      window.removeEventListener('pageshow',reset);
    };
  },[]);
  useEffect(()=>{
    const request=++seq.current;const token=getToken();
    setState(null);
    if(!visible||!token)return;
    const params=new URLSearchParams({organizationId});
    if(selected!==null)params.set('centerId',selected);
    const current=()=>seq.current===request&&activeKey.current===key&&getToken()===token&&document.visibilityState==='visible';
    void get<unknown>('/api/service/branch-workspace?'+params.toString()).then(raw=>{
      if(!current())return;
      const data=decodeStoBranchWorkspace(raw,organizationId,selected);
      if(current())setState({key,token,data,error:false});
    }).catch(()=>{if(current())setState({key,token,data:null,error:true});});
    return ()=>{++seq.current;};
  },[key,organizationId,selected,visible]);
  const current=visible&&state?.key===key&&state.token===getToken()?state:null;
  const data=current?.data;
  return <section className="card stack">
    <div className="row" style={{justifyContent:'space-between'}}>
      <b>Филиалы СТО</b>
      <button type="button" className="btn ghost small" onClick={()=>{setSelected(null);refresh();}}>Обновить список</button>
    </div>
    {!visible?null:current?.error?<div className="note" role="alert">
      Данные филиала недоступны. Проверьте полномочия или обновите список.
    </div>:!data?<span className="note" role="status">Загрузка филиалов…</span>:<>
      <label className="col">Выберите филиал
        <select value={selected??''} onChange={e=>{++seq.current;setState(null);setSelected(e.target.value||null);}}>
          <option value="">Не выбран</option>
          {data.branches.map(b=><option key={b.centerId} value={b.centerId}>{b.name} · {b.address}</option>)}
        </select>
      </label>
      {data.selected&&<>
        <div className="note">Заявки текущего юридического периода с {new Date(data.selected.since).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'})}. Только операционные статусы.</div>
        {branchStatuses.map(([status,label])=><div className="row" key={status} style={{justifyContent:'space-between'}}>
          <span>{label}</span><b>{data.selected!.counts[status].toLocaleString('ru-RU')}</b>
        </div>)}
        <span className="note">Снимок: {new Date(data.asOf).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК. Эти счётчики не отражают загрузку постов и финансы.</span>
        <button type="button" className="btn ghost small" onClick={refresh}>Обновить показатели</button>
        {resourcesEnabled&&<StoResourceWorkspacePanel key={organizationId+":"+data.selected.centerId} organizationId={organizationId} centerId={data.selected.centerId}/> }
      </>}
    </>}
  </section>;
}
