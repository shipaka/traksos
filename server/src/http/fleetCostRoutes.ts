import type {Db} from '../db/index.ts';
import {bad,forbidden,type Ctx,type Router} from './router.ts';
import {FleetCostReport} from '../services/fleetCostReport.ts';
import {fleetCostOrderLedgerSource} from '../services/fleetCostOrderLedgerSource.ts';

import {fleetCostCapability} from '../services/fleetCostCapability.ts';

export const FLEET_COST_CAPABILITY_PATH='/api/fleet/cost-comparison/capability';
export const FLEET_COST_REPORT_PATH='/api/fleet/cost-comparison';

// Read-only POST keeps vehicle IDs and periods out of the URL. The report
// validates its strict body and rechecks the owner and vehicle scope in one
// read-only database snapshot. Never accept a payer or source from a caller.
export function registerFleetCostRoutes(r:Router,db:Db,options:{enabled?:boolean}={}){
  if(options.enabled!==true||db.driver!=='pg')return false;
  r.get(FLEET_COST_CAPABILITY_PATH,true,(c:Ctx)=>{
    if(c.query.toString()!=='')throw bad('validation','Проверьте параметры доступа');
    return fleetCostCapability(db,true,c.user);
  });
  const report=new FleetCostReport(db,fleetCostOrderLedgerSource);
  r.post(FLEET_COST_REPORT_PATH,true,async(c:Ctx)=>{
    const actor=c.user;
    if(!actor||actor.status!=='active'||actor.owner_id!==null||
      !actor.roles.includes('client')||actor.roles.includes('driver'))
      throw forbidden('Сравнение расходов доступно владельцу автопарка');
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры отчёта только в теле запроса');
    const result=await report.read(actor,c.body);
    // Do not combine independent payment registers until reconciliation can
    // prove economic deduplication. No bank settlement or mileage inference.
    return {source:'order_ledger' as const,bankVerified:false as const,
      ...result};
  });
  return true;
}
