import type { Db } from '../db/index.ts';
import { bad, forbidden, type Ctx, type Router } from './router.ts';
import { FleetRepairCostReport, type RepairCostAuthority, type RepairCostSource } from '../services/fleetRepairCostReport.ts';
import { FleetRepairCostCapability, type RepairCostCapabilitySource, type RepairCostBudget } from '../services/fleetRepairCostCapability.ts';
import type { AuthUser } from './router.ts';
import {createMaterialCabinetTransport,type MaterialCabinetTransportDeps} from './fleetRepairMaterialCabinetTransport.ts';
export const FLEET_REPAIR_COST_CAPABILITY_PATH='/api/fleet/repair-cost-comparison/capability';
export const FLEET_REPAIR_COST_PATH='/api/fleet/repair-cost-comparison';
export function registerFleetRepairCostRoutes(r:Router,db:Db,options:{
  enabled?:boolean; authority?:RepairCostAuthority; source?:RepairCostSource;
  beforeRead?:(actor:AuthUser)=>Promise<void>;
}={}){
  if(options.enabled!==true||db.driver!=='pg'||!options.authority||!options.source)return false;
  const report=new FleetRepairCostReport(db,options.authority,options.source);
  r.post(FLEET_REPAIR_COST_PATH,true,async(c:Ctx)=>{
    if(!c.user)throw forbidden();
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    if(options.beforeRead)await options.beforeRead(c.user);
    return report.read(c.user,c.body);
  });
  return true;
}

type LegacyRepairCostCabinetDeps={
  enabled?:boolean;backend?:'legacy';authority:RepairCostAuthority;source:RepairCostSource;
  capabilitySource:RepairCostCapabilitySource;budget:RepairCostBudget;material?:never;
};
type MaterialRepairCostCabinetDeps={
  enabled?:boolean;backend:'material';material:MaterialCabinetTransportDeps;
  authority?:never;source?:never;capabilitySource?:never;budget?:never;
};
export type RepairCostCabinetDeps=LegacyRepairCostCabinetDeps|MaterialRepairCostCabinetDeps;
// Only this composition is eligible for mounting by createApp.
// Incomplete dependency sets must fail closed, even at runtime.
export function registerFleetRepairCostCabinetRoutes(r:Router,db:Db,d?:RepairCostCabinetDeps){
  if(d?.enabled!==true||db.driver!=='pg')return false;
  // Router.match is first-match: never register a second report/capability pair.
  if(r.match('POST',FLEET_REPAIR_COST_PATH)||r.match('GET',FLEET_REPAIR_COST_CAPABILITY_PATH))return false;
  if(d.backend==='material'){
    if(d.authority!==undefined||d.source!==undefined||d.capabilitySource!==undefined||d.budget!==undefined)return false;
    const transport=createMaterialCabinetTransport(db,d.material);
    if(!transport)return false;
    r.post(FLEET_REPAIR_COST_PATH,true,transport.report);
    r.get(FLEET_REPAIR_COST_CAPABILITY_PATH,true,transport.capability);
    return true;
  }
  if((d.backend!==undefined&&d.backend!=='legacy')||d.material!==undefined)return false;
  if(typeof d.authority!=='function'||typeof d.source!=='function'||
    typeof d.capabilitySource!=='function'||typeof d.budget!=='function')return false;
  const capability=new FleetRepairCostCapability(db,d.capabilitySource);
  const mounted=registerFleetRepairCostRoutes(r,db,{enabled:true,authority:d.authority,source:d.source,
    beforeRead:actor=>d.budget(actor,'report')});
  if(!mounted)return false;
  r.get(FLEET_REPAIR_COST_CAPABILITY_PATH,true,async(c:Ctx)=>{
    if(!c.user)throw forbidden();
    if(c.query.toString()!=='')throw bad('validation','Проверьте параметры доступа');
    await d.budget(c.user,'capability');
    return capability.read(c.user);
  });
  return true;
}
