import type {Router,AuthedCtx} from './router.ts';
import type {FleetReportingUnitStore} from '../services/fleetReportingUnitStore.ts';
// Full hierarchy management only; no mechanic/group-scoped access yet.
export function registerFleetReportingUnitRoutes(router:Router,store:FleetReportingUnitStore){
  const root='/api/fleet/organizations/:organizationId/reporting-units';
  const scope=(c:AuthedCtx)=>({organizationId:c.params.organizationId});
  router.get(root,true,(c:AuthedCtx)=>store.read(c.user,scope(c)));
  router.post(root+'/events',true,(c:AuthedCtx)=>store.append(c.user,scope(c),c.body));
}
