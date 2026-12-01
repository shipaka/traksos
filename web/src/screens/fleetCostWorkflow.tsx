import {useEffect,useRef,useState} from 'react';
import {getToken,post} from '../api.ts';
import {FleetCostSelectionForm} from './fleetCostSelectionForm.tsx';
import {FleetCostReportPanel} from './fleetCostReportPanel.tsx';
import {decodeCostReport} from './fleetCostReportView.ts';
import {FleetRepairMileagePanel} from './FleetRepairMileagePanel.tsx';
import {mileageRequestKey,decodeMileageReport} from './fleetRepairMileageView.ts';
import type {FleetCostSelection,FleetCostVehicleOption} from './fleetCostSelection.ts';
import {costWorkflowScope,costWorkflowRequest,sameCostWorkflowRequest,isOrderLedgerEnvelope} from './fleetCostWorkflowScope.ts';

type Props={enabled:boolean;sessionKey:string;ownerId:string;isCurrent:()=>boolean;repairMileageEnabled?:boolean;
  garage:readonly FleetCostVehicleOption[]};
const scope=(p:Props)=>costWorkflowScope(p.sessionKey,p.ownerId,p.garage);
export function FleetCostWorkflow(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <WorkflowSession key={scope(p)} {...p}/>;
}
function WorkflowSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const initialScope=useRef(scope(p)),token=useRef(getToken()),alive=useRef(false),invalid=useRef(false);
  const epoch=useRef(0),locked=useRef(false);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false);
  const [active,setActive]=useState<{epoch:number;request:FleetCostSelection}|null>(null);
  const [mileage,setMileage]=useState<{epoch:number;sessionKey:string;ownerId:string;requestKey:string;data:unknown}|null>(null);
  const [mileageUnavailable,setMileageUnavailable]=useState(false);
  const inScope=()=>!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&scope(latest.current)===initialScope.current;
  const current=()=>alive.current&&inScope();
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{invalid.current=true;epoch.current++;locked.current=false;setActive(null);setMileage(null);setMileageUnavailable(false);setBusy(false);setHidden(true);};
    window.addEventListener('traksos-auth-external-change',hide);
    window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const submit=(request:FleetCostSelection)=>{
    if(!current()||locked.current)return;
    const selected=costWorkflowRequest(request,latest.current.garage);
    if(!selected)return;
    locked.current=true;setBusy(true);setMileage(null);setMileageUnavailable(false);
    setActive({epoch:++epoch.current,request:selected});
  };
  if(hidden||invalid.current||!token.current||token.current!==getToken()||!p.isCurrent())return null;
  return <div className="stack">
    <FleetCostSelectionForm enabled={p.enabled} sessionKey={initialScope.current} isCurrent={inScope}
      vehicles={p.garage} busy={busy} onSubmit={submit}/>
    {active&&<FleetCostReportPanel key={active.epoch} enabled={p.enabled}
      sessionKey={initialScope.current+':'+active.epoch} ownerId={p.ownerId}
      isCurrent={()=>current()&&epoch.current===active.epoch}
      garage={p.garage} request={active.request} loadOnMount
      onBusyChange={value=>{
        if(current()&&epoch.current===active.epoch){locked.current=value;setBusy(value);
          if(value){setMileage(null);setMileageUnavailable(false);}}
      }}
      loadReport={async request=>{
        if(!current()||epoch.current!==active.epoch)throw Error('stale_cost_scope');
        const checked=costWorkflowRequest(request,latest.current.garage);
        if(!checked||!sameCostWorkflowRequest(checked,active.request))throw Error('invalid_cost_scope');
        const result=await post<unknown>('/api/fleet/cost-comparison',checked);
        if(!current()||epoch.current!==active.epoch)throw Error('stale_cost_scope');
        if(!isOrderLedgerEnvelope(result)||!decodeCostReport(result,checked,p.ownerId))throw Error('invalid_cost_source');
        if(latest.current.repairMileageEnabled===true){
          const extra=(result as Record<string,unknown>).repairMileage;
          if(extra===null||extra===undefined)setMileageUnavailable(true);
          else{
            if(!decodeMileageReport(extra,checked,p.ownerId))throw Error('invalid_mileage_report');
            setMileage({epoch:active.epoch,sessionKey:initialScope.current+':'+active.epoch,
              ownerId:p.ownerId,requestKey:mileageRequestKey(checked),data:extra});
          }
        }
        return result;
      }}/>}
    {active&&p.repairMileageEnabled===true&&mileage?.epoch===active.epoch&&
      <FleetRepairMileagePanel enabled={p.enabled} sessionKey={initialScope.current+':'+active.epoch}
        ownerId={p.ownerId} isCurrent={()=>current()&&epoch.current===active.epoch}
        garage={p.garage} request={active.request} response={mileage}/>}
    {active&&p.repairMileageEnabled===true&&mileageUnavailable&&
      <span className="note" role="status">Стоимость ремонта на 1000 км пока недоступна для выбранного периода.</span>}
  </div>;
}
