import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type AuthUser,type Ctx,type Router} from './router.ts';
import {FleetCostReport} from '../services/fleetCostReport.ts';
import {fleetCostOrderLedgerSource} from '../services/fleetCostOrderLedgerSource.ts';

import {fleetCostCapability} from '../services/fleetCostCapability.ts';
import {FleetRepairMileageReport,type MileageAuthority,type MileageSource} from '../services/fleetRepairMileageReport.ts';

// Only server composition may install all three dependencies. No default
// source, synthetic completeness or new permission is granted by this switch.
export type FleetCostMileageExtension={authority:MileageAuthority;source:MileageSource;
  budget:(actor:AuthUser)=>Promise<void>};

export const FLEET_COST_CAPABILITY_PATH='/api/fleet/cost-comparison/capability';
export const FLEET_COST_REPORT_PATH='/api/fleet/cost-comparison';

// Read-only POST keeps vehicle IDs and periods out of the URL. The report
// validates its strict body and rechecks the owner and vehicle scope in one
// read-only database snapshot. Never accept a payer or source from a caller.
export function registerFleetCostRoutes(r:Router,db:Db,options:{enabled?:boolean;repairMileage?:FleetCostMileageExtension}={}){
  if(options.enabled!==true||db.driver!=='pg')return false;
  const extension=options.repairMileage;
  const mileage=extension&&typeof extension.authority==='function'&&typeof extension.source==='function'&&typeof extension.budget==='function'
    ? new FleetRepairMileageReport(db,extension.authority,extension.source):null;
  r.get(FLEET_COST_CAPABILITY_PATH,true,async(c:Ctx)=>{
    if(c.query.toString()!=='')throw bad('validation','Проверьте параметры доступа');
    const capability=await fleetCostCapability(db,true,c.user);
    return capability.enabled&&mileage?{...capability,repairMileage:true as const}:capability;
  });
  const report=new FleetCostReport(db,fleetCostOrderLedgerSource);
  r.post(FLEET_COST_REPORT_PATH,true,async(c:Ctx)=>{
    const actor=c.user;
    if(!actor||actor.status!=='active'||actor.owner_id!==null||
      !actor.roles.includes('client')||actor.roles.includes('driver'))
      throw forbidden('Сравнение расходов доступно владельцу автопарка');
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры отчёта только в теле запроса');
    if(mileage)await extension!.budget(actor);
    const result=await report.read(actor,c.body);
    let repairMileage:Awaited<ReturnType<FleetRepairMileageReport['read']>>|null=null;
    if(mileage){
      try{repairMileage=await mileage.read(actor,c.body);}
      catch(e){
        // The base report allows older/unfinished periods. Preserve that
        // response only for explicitly unsupported mileage windows; deny
        // stale/revoked access and unexpected evidence failures entirely.
        if(!(e instanceof HttpError&&e.status===400&&e.code==='invalid_repair_mileage_period'))throw e;
      }
    }
    // Do not combine independent payment registers until reconciliation can
    // prove economic deduplication. No bank settlement or mileage inference.
    return {source:'order_ledger' as const,bankVerified:false as const,
      ...result,...(mileage?{repairMileage}:{})};
  });
  return true;
}
