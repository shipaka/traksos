import type { Db } from '../db/index.ts';
import { bad, forbidden, type Ctx, type Router } from './router.ts';
import { FleetRepairCostReport, type RepairCostAuthority, type RepairCostSource } from '../services/fleetRepairCostReport.ts';
import { FleetRepairCostCapability, type RepairCostCapabilitySource, type RepairCostBudget } from '../services/fleetRepairCostCapability.ts';
import type { AuthUser } from './router.ts';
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

export type RepairCostCabinetDeps={
  enabled?:boolean;authority:RepairCostAuthority;source:RepairCostSource;
  capabilitySource:RepairCostCapabilitySource;budget:RepairCostBudget;
};
// Only this composition is eligible for mounting by createApp.
// Incomplete dependency sets must fail closed, even at runtime.
export function registerFleetRepairCostCabinetRoutes(r:Router,db:Db,d?:RepairCostCabinetDeps){
  if(d?.enabled!==true||db.driver!=='pg'||typeof d.authority!=='function'||typeof d.source!=='function'||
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
