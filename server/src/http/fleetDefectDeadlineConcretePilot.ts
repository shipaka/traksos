import type {Db} from '../db/index.ts';
import type {Router} from './router.ts';
import {composeFleetDefectDeadlineRoutes} from './fleetDefectDeadlineComposition.ts';
import {registerFleetDefectDeadlineGrantManagement} from './fleetDefectDeadlineGrantManagement.ts';
import {deadlineRegistryFactory} from '../services/fleetDefectDeadlineRegistrySource.ts';
import {FleetDefectDeadlineGrantProvider,type DefectReadGrantApproval} from '../services/fleetDefectDeadlineGrantStore.ts';
import {createDefectGrantNotifier} from '../services/fleetDefectDeadlineGrantNotify.ts';
type Live={live(ids:string[],event:Record<string,unknown>):void};
type Options={enabled?:boolean;nonproduction?:boolean;sandbox?:boolean;staffPilotEnabled?:boolean;
  schemaReady?:boolean;policyApproved?:boolean;approval?:DefectReadGrantApproval;notifier?:Live;clock?:()=>number};
// Host-only concrete composition. Do not mount alongside the earlier
// injected deadline composition: choose exactly one path in root integration.
// Explicit policy and schema attestations are release gates, not auto detection.
export function composeConcreteDefectDeadlinePilot(router:Router,db:Db,o:Options={}){
  const disabled={deadlineRegistered:false,grantManagementRegistered:false};
  if(o.enabled!==true||o.nonproduction!==true||o.sandbox!==false||o.staffPilotEnabled!==true||
    o.schemaReady!==true||o.policyApproved!==true||db.driver!=='pg'||!o.approval||!o.notifier)return disabled;
  const deadlineRegistered=composeFleetDefectDeadlineRoutes(router,db,{enabled:true,staffPilotEnabled:true,
    canonicalFactory:deadlineRegistryFactory,grants:new FleetDefectDeadlineGrantProvider(),clock:o.clock});
  const grantManagementRegistered=registerFleetDefectDeadlineGrantManagement(router,db,{
    enabled:true,nonproduction:true,deadlineRegistered,approval:o.approval,notify:createDefectGrantNotifier(db,o.notifier)});
  return {deadlineRegistered,grantManagementRegistered};
}
