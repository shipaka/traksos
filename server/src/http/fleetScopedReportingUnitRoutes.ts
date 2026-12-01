import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetScopedReportingUnitRead} from '../services/fleetScopedReportingUnitRead.ts';
// Read-only filtering, not a grant/revoke route.
export function registerFleetScopedReportingUnitRoutes(router:Router,service:FleetScopedReportingUnitRead){
  router.get('/api/fleet/organizations/:organizationId/scoped-reporting-units',true,(c:AuthedCtx)=>{
    const audience=c.query.getAll('audience'),unit=c.query.getAll('unitId');
    if(audience.length!==1||unit.length>1)throw bad('invalid_scoped_unit_request');
    return service.read(c.user,{organizationId:c.params.organizationId,audience:audience[0],unitId:unit[0]??null});
  });
}
