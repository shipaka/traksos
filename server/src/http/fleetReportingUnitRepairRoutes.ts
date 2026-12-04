import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetReportingUnitRepairReport} from '../services/fleetReportingUnitRepairReport.ts';
export function registerFleetReportingUnitRepairRoutes(router:Router,service:FleetReportingUnitRepairReport){
  router.get('/api/fleet/organizations/:organizationId/reporting-unit-repairs',true,(c:AuthedCtx)=>{
    const from=c.query.getAll('fromMs'),to=c.query.getAll('toMs'),level=c.query.getAll('level');
    if(from.length!==1||to.length!==1||level.length!==1||!/^\d{1,16}$/.test(from[0])||!/^\d{1,16}$/.test(to[0]))throw bad('invalid_unit_repair_period');
    return service.read(c.user,{organizationId:c.params.organizationId,fromMs:Number(from[0]),toMs:Number(to[0]),level:level[0]});
  });
}
