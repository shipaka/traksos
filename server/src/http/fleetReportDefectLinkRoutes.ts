import type {Router,AuthedCtx} from './router.ts';
import type {FleetReportDefectLinks} from '../services/fleetReportDefectLinks.ts';

// Staged only. No app mounting until the common legal binding and ACL
// validate every source for the same verified period.
export function registerFleetReportDefectLinkRoutes(r:Router,links:FleetReportDefectLinks){
  const root='/api/fleet/organizations/:organizationId/vehicles/:vehicleId/driver-reports/:reportId/defect-links';
  r.get(root,true,(c:AuthedCtx)=>links.list(c.user,c.params.organizationId,c.params.vehicleId,
    c.params.reportId,c.query.get('after')??undefined));
  r.post(root,true,(c:AuthedCtx)=>links.link(c.user,c.params.organizationId,c.params.vehicleId,
    c.params.reportId,c.body));
}
