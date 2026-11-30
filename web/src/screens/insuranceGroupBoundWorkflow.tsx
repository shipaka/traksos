import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {InsuranceGroupWorkflow} from './insuranceGroupWorkflow.tsx';
import {confirmedGroupCapability,insuranceGroupOwnerScope,type GroupOwnerScope} from './insuranceGroupBoundScope.ts';
import type {GarageVehicle} from './insuranceGroupWorkflowScope.ts';

type Props={
  /** Parent must supply a fresh authenticated owner, garage and session generation. */
  enabled:boolean;ownerId:string;roles:readonly string[];sessionKey:string;
  garage:readonly GarageVehicle[];agents:readonly {id:string;name:string}[];
  isCurrent:()=>boolean;
};
export function InsuranceGroupBoundWorkflow(p:Props){
  const scope=p.enabled?insuranceGroupOwnerScope(p.ownerId,p.sessionKey,p.roles,p.garage):null;
  if(!scope)return null;
  return <BoundSession key={JSON.stringify([scope.ownerId,scope.sessionKey])} {...p} scope={scope}/>;
}
function BoundSession(p:Props&{scope:GroupOwnerScope}){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),epoch=useRef(0),alive=useRef(false);
  const grant=useRef<{maxVehicles:number}|null>(null);
  const [capability,setCapability]=useState<{maxVehicles:number}|null>(null);
  const [checking,setChecking]=useState(true);
  const current=()=>alive.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.scope.ownerId===p.scope.ownerId&&
    latest.current.scope.sessionKey===p.scope.sessionKey&&latest.current.isCurrent();
  const clear=()=>{grant.current=null;setCapability(null);};
  const check=async()=>{
    const seq=++epoch.current;
    if(!current()){clear();setChecking(false);return;}
    clear();setChecking(true);
    const requested=latest.current.scope;
    try{
      const raw=await get<unknown>('/api/insurance/group-capability');
      if(!current()||seq!==epoch.current)return;
      const result=confirmedGroupCapability(raw,requested,latest.current.scope);
      grant.current=result;setCapability(result);
    }catch{if(current()&&seq===epoch.current)clear();}
    finally{if(current()&&seq===epoch.current)setChecking(false);}
  };
  useEffect(()=>{
    alive.current=true;
    void check();
    const visibility=()=>{
      if(document.visibilityState==='visible')void check();
      else{epoch.current++;clear();setChecking(false);}
    };
    document.addEventListener('visibilitychange',visibility);
    return()=>{alive.current=false;epoch.current++;grant.current=null;document.removeEventListener('visibilitychange',visibility);};
  },[]);
  // An absent or denied server capability never exposes the workflow.
  if(checking||!capability||!current())return null;
  return <InsuranceGroupWorkflow enabled={true} maxVehicles={capability.maxVehicles}
    sessionKey={p.sessionKey} garage={p.garage} agents={p.agents}
    isCurrent={()=>current()&&grant.current!==null}/>;
}
