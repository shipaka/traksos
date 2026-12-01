import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import type {TechnicalHistoryCapability} from './vehicleTechnicalHistoryPanel.tsx';
import {VehicleMaintenancePassportPanel} from './vehicleMaintenancePassportPanel.tsx';
import {passportCapabilityEnabled,passportCapabilityPath,passportCapabilityScope} from './vehicleMaintenancePassportCapabilityView.ts';

type Props={enabled:boolean;sessionKey:string;ownerId:string;vehicleId:string;isCurrent:()=>boolean;showStatus?:boolean;technicalHistory?:TechnicalHistoryCapability;componentHistory?:{enabled:boolean;organizationId:string;isCurrent:()=>boolean}};
export function VehicleMaintenancePassportBoundPanel(p:Props){
  const key=passportCapabilityScope(p.sessionKey,p.ownerId,p.vehicleId);
  if(!p.enabled||!key||!p.isCurrent()||!getToken())return null;
  return <BoundSession key={key} {...p}/>;
}
function BoundSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken());
  const scope=useRef(passportCapabilityScope(p.sessionKey,p.ownerId,p.vehicleId));
  const alive=useRef(false),invalid=useRef(false),epoch=useRef(0);
  const [allowed,setAllowed]=useState(false),[checking,setChecking]=useState(true);
  const current=()=>alive.current&&!invalid.current&&!!token.current&&getToken()===token.current&&
    latest.current.enabled&&latest.current.isCurrent()&&
    passportCapabilityScope(latest.current.sessionKey,latest.current.ownerId,latest.current.vehicleId)===scope.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{invalid.current=true;epoch.current++;setAllowed(false);};
    const check=async()=>{
      const generation=++epoch.current;
      setAllowed(false);setChecking(true);
      if(!current())return;
      const path=passportCapabilityPath(p.vehicleId);
      if(!path)return;
      try{
        const result=await get<unknown>(path);
        if(current()&&generation===epoch.current)setAllowed(passportCapabilityEnabled(result));
      }catch{if(current()&&generation===epoch.current)setAllowed(false);}
      finally{if(current()&&generation===epoch.current)setChecking(false);}
    };
    window.addEventListener('traksos-auth-external-change',hide);
    window.addEventListener('traksos-auth-expired',hide);
    // Refresh on return to a visible page; no periodic traffic or retry loop.
    const visibility=()=>{if(document.visibilityState==='visible')void check();
      else{epoch.current++;setAllowed(false);}};
    document.addEventListener('visibilitychange',visibility);
    void check();
    return()=>{
      alive.current=false;epoch.current++;
      window.removeEventListener('traksos-auth-external-change',hide);
      window.removeEventListener('traksos-auth-expired',hide);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[]);
  // Before the first effect, allowed is false; the existing history panel
  // independently verifies list/detail through the authenticated transport.
  if(!current())return null;
  if(!allowed)return p.showStatus?<span className="note" role="status">{checking?'Проверяем доступ к паспорту…':'Паспорт обслуживания сейчас недоступен. Закройте и откройте раздел для повторной проверки.'}</span>:null;
  return <VehicleMaintenancePassportPanel enabled={true} sessionKey={p.sessionKey}
    vehicleId={p.vehicleId} isCurrent={current} componentHistory={p.componentHistory} technicalHistory={p.technicalHistory}/>;
}
