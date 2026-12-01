import type { Db } from '../db/index.ts';
import { bad, forbidden, type Ctx, type Router } from './router.ts';
import { FleetRepairCostReport, type RepairCostAuthority, type RepairCostSource } from '../services/fleetRepairCostReport.ts';
export const FLEET_REPAIR_COST_PATH='/api/fleet/repair-cost-comparison';
export function registerFleetRepairCostRoutes(r:Router,db:Db,options:{
  enabled?:boolean; authority?:RepairCostAuthority; source?:RepairCostSource;
}={}){
  if(options.enabled!==true||db.driver!=='pg'||!options.authority||!options.source)return false;
  const report=new FleetRepairCostReport(db,options.authority,options.source);
  r.post(FLEET_REPAIR_COST_PATH,true,async(c:Ctx)=>{
    if(!c.user)throw forbidden();
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    return report.read(c.user,c.body);
  });
  return true;
}
