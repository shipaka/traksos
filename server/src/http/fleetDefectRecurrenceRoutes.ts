import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetDefectRecurrenceReport} from '../services/fleetDefectRecurrenceReport.ts';
// Inactive until canonical identities and full-history ACL are approved.
export function registerFleetDefectRecurrenceRoutes(router:Router,service:FleetDefectRecurrenceReport){
  router.get('/api/fleet/organizations/:organizationId/vehicles/:vehicleId/defect-recurrences',true,(c:AuthedCtx)=>{
    const from=c.query.getAll('fromMs'),to=c.query.getAll('toMs');
    if(from.length!==1||to.length!==1||!/^\d{1,16}$/.test(from[0])||!/^\d{1,16}$/.test(to[0]))throw bad('invalid_recurrence_period');
    return service.read(c.user,{organizationId:c.params.organizationId,vehicleId:c.params.vehicleId,fromMs:Number(from[0]),toMs:Number(to[0])});
  });
}
