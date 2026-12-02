import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetMechanicWorkloadReport} from '../services/fleetMechanicWorkloadReport.ts';
// Inactive until owner/historical cohort ACL is verified.
export function registerFleetMechanicWorkloadRoutes(router:Router,service:FleetMechanicWorkloadReport){
  router.get('/api/fleet/organizations/:organizationId/mechanic-workload',true,(c:AuthedCtx)=>{
    const from=c.query.getAll('fromMs'),to=c.query.getAll('toMs');
    if(from.length!==1||to.length!==1||!/^\d{1,16}$/.test(from[0])||!/^\d{1,16}$/.test(to[0]))throw bad('invalid_workload_period');
    return service.read(c.user,{organizationId:c.params.organizationId,fromMs:Number(from[0]),toMs:Number(to[0])});
  });
}
