import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetComponentReplacementReport} from '../services/fleetComponentReplacementReport.ts';
/** No production mount until schema, source verification and ACL are approved. */
export function registerFleetComponentReplacementRoutes(router:Router,service?:FleetComponentReplacementReport){
  if(!service)return;
  router.get('/api/fleet/organizations/:organizationId/vehicles/:vehicleId/component-replacements',true,(c:AuthedCtx)=>{
    const from=c.query.getAll('fromMs'),to=c.query.getAll('toMs');
    if(from.length!==1||to.length!==1||!/^\d{1,16}$/.test(from[0])||!/^\d{1,16}$/.test(to[0]))
      throw bad('invalid_component_history_period');
    return service.read(c.user,{organizationId:c.params.organizationId,vehicleId:c.params.vehicleId,
      fromMs:Number(from[0]),toMs:Number(to[0])});
  });
}
