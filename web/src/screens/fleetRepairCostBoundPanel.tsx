import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {FleetRepairCostPanel} from './fleetRepairCostPanel.tsx';
import {decodeRepairCostCapability,type RepairCostCapabilityView} from './fleetRepairCostView.ts';

type Props={enabled:boolean;sessionKey:string;ownerId:string;isCurrent:()=>boolean};
const scope=(p:Props)=>JSON.stringify([p.sessionKey,p.ownerId]);
export function FleetRepairCostBoundPanel(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <BoundSession key={scope(p)} {...p}/>;
}
function BoundSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(scope(p)),alive=useRef(false),invalid=useRef(false);
  const generation=useRef(0);
  const [cap,setCap]=useState<{generation:number;value:RepairCostCapabilityView}|null>(null);
  const inScope=()=>!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&scope(latest.current)===initial.current;
  const current=()=>alive.current&&inScope()&&document.visibilityState!=='hidden';
  const refresh=async()=>{
    const g=++generation.current;setCap(null);
    if(!current())return;
    try{
      const raw=await get<unknown>('/api/fleet/repair-cost-comparison/capability');
      if(!current()||g!==generation.current)return;
      const decoded=decodeRepairCostCapability(raw,latest.current.ownerId);
      if(decoded)setCap({generation:g,value:decoded});
    }catch{/* Disabled, forbidden or unavailable: leave the optional panel hidden. */}
  };
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{generation.current++;setCap(null);};
    const auth=()=>{invalid.current=true;hide();};
    const visibility=()=>{if(document.visibilityState==='hidden')hide();else void refresh();};
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    document.addEventListener('visibilitychange',visibility);
    void refresh();
    return()=>{alive.current=false;generation.current++;
      window.removeEventListener('traksos-auth-external-change',auth);
      window.removeEventListener('traksos-auth-expired',auth);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  if(!cap||!inScope()||cap.generation!==generation.current)return null;
  return <div className="stack">
    <FleetRepairCostPanel enabled sessionKey={initial.current+':'+cap.generation} ownerId={p.ownerId}
      accessRevision={cap.value.accessRevision} options={cap.value.options}
      isCurrent={()=>current()&&cap.generation===generation.current}/>
    <button className="btn ghost small" type="button" onClick={()=>void refresh()}>Обновить доступные группы работ</button>
  </div>;
}
