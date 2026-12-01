import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {FleetCostWorkflow} from './fleetCostWorkflow.tsx';
import type {FleetCostVehicleOption} from './fleetCostSelection.ts';
import {FLEET_COST_CAPABILITY_PATH,fleetCostCapabilityScope,fleetCostCapabilityEnabled,fleetCostMileageEnabled} from './fleetCostCapabilityView.ts';

type Props={enabled:boolean;sessionKey:string;ownerId:string;isCurrent:()=>boolean;garage:readonly FleetCostVehicleOption[]};
const scope=(p:Props)=>fleetCostCapabilityScope(p.sessionKey,p.ownerId,p.garage);
export function FleetCostBoundWorkflow(p:Props){
  const key=scope(p);
  if(!p.enabled||!key||!p.isCurrent()||!getToken())return null;
  return <BoundSession key={key} {...p}/>;
}
function BoundSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initialScope=useRef(scope(p));
  const alive=useRef(false),invalid=useRef(false),epoch=useRef(0);
  const [allowed,setAllowed]=useState(false),[repairMileage,setRepairMileage]=useState(false);
  const allowedRef=useRef(false);
  const current=()=>alive.current&&!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&scope(latest.current)===initialScope.current;
  useEffect(()=>{
    alive.current=true;
    const show=(value:boolean,mileage=false)=>{allowedRef.current=value;setAllowed(value);setRepairMileage(value&&mileage);};
    const hide=()=>{invalid.current=true;epoch.current++;show(false);};
    const check=async()=>{
      const generation=++epoch.current;
      show(false);
      if(!current()||document.visibilityState==='hidden')return;
      try{
        const raw=await get<unknown>(FLEET_COST_CAPABILITY_PATH);
        if(current()&&generation===epoch.current)show(fleetCostCapabilityEnabled(raw),fleetCostMileageEnabled(raw));
      }catch{if(current()&&generation===epoch.current)show(false);}
    };
    const visibility=()=>{if(document.visibilityState==='visible')void check();
      else{epoch.current++;show(false);}};
    window.addEventListener('traksos-auth-external-change',hide);
    window.addEventListener('traksos-auth-expired',hide);
    document.addEventListener('visibilitychange',visibility);
    void check();
    return()=>{
      alive.current=false;allowedRef.current=false;epoch.current++;
      window.removeEventListener('traksos-auth-external-change',hide);
      window.removeEventListener('traksos-auth-expired',hide);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[]);
  if(!allowed||!current())return null;
  return <FleetCostWorkflow enabled={true} sessionKey={p.sessionKey} ownerId={p.ownerId}
    garage={p.garage} repairMileageEnabled={repairMileage} isCurrent={()=>allowedRef.current&&current()}/>;
}
