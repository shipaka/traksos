import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeInsuranceGroupCapability} from './insuranceGroupRecoveryView.ts';
import {InsuranceGroupBoundWorkflow} from './insuranceGroupBoundWorkflow.tsx';
import {insuranceGroupClientData,insuranceGroupClientOwner} from './insuranceGroupClientScope.ts';

export function InsuranceGroupClientEntry(){
  const {me,mode}=useMe();
  const owner=insuranceGroupClientOwner(me,mode),token=getToken();
  const generation=useRef({owner,token,roles:'',n:0});
  const roles=JSON.stringify([...(me?.roles??[])].sort());
  if(generation.current.owner!==owner||generation.current.token!==token||generation.current.roles!==roles)
    generation.current={owner,token,roles,n:generation.current.n+1};
  if(!owner||!token)return null;
  return <EntrySession key={generation.current.n} ownerId={owner} sessionKey={String(generation.current.n)}
    roles={me!.roles} isCurrent={()=>insuranceGroupClientOwner(me,mode)===owner&&getToken()===token}/>;
}
type Props={ownerId:string;sessionKey:string;roles:readonly string[];isCurrent:()=>boolean};
function EntrySession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),alive=useRef(false),epoch=useRef(0);
  const grant=useRef<ReturnType<typeof insuranceGroupClientData>>(null);
  const [data,setData]=useState<ReturnType<typeof insuranceGroupClientData>>(null);
  const current=()=>alive.current&&!!token.current&&token.current===getToken()&&
    latest.current.ownerId===p.ownerId&&latest.current.sessionKey===p.sessionKey&&latest.current.isCurrent();
  const clear=()=>{grant.current=null;setData(null);};
  const load=async()=>{
    const seq=++epoch.current;clear();
    if(!current()||document.visibilityState==='hidden')return;
    try{
      const capability=decodeInsuranceGroupCapability(await get<unknown>('/api/insurance/group-capability'));
      if(!capability||!current()||epoch.current!==seq)return;
      const [me,vehicles,agents]=await Promise.all([get<unknown>('/api/me'),get<unknown>('/api/vehicles'),get<unknown>('/api/insurance/agents')]);
      if(!current()||epoch.current!==seq)return;
      const next=insuranceGroupClientData(p.ownerId,me,vehicles,agents);
      grant.current=next;setData(next);
    }catch{if(current()&&epoch.current===seq)clear();}
  };
  useEffect(()=>{
    alive.current=true;void load();
    const changed=()=>{if(document.visibilityState==='visible')void load();else{epoch.current++;clear();}};
    const expired=()=>{epoch.current++;clear();};
    document.addEventListener('visibilitychange',changed);
    window.addEventListener('traksos-auth-external-change',expired);
    window.addEventListener('traksos-auth-expired',expired);
    return()=>{alive.current=false;epoch.current++;grant.current=null;
      document.removeEventListener('visibilitychange',changed);
      window.removeEventListener('traksos-auth-external-change',expired);
      window.removeEventListener('traksos-auth-expired',expired);
    };
  },[]);
  if(!data||!current())return null;
  return <InsuranceGroupBoundWorkflow enabled={true} ownerId={p.ownerId} roles={p.roles}
    sessionKey={p.sessionKey} garage={data.garage} agents={data.agents}
    isCurrent={()=>current()&&grant.current===data}/>;
}
