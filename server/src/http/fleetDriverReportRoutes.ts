import {z} from 'zod';
import {parse,type Router,type AuthedCtx} from './router.ts';
import type {FleetDriverReports} from '../services/fleetDriverReports.ts';

// Internal staged registrar. Do not mount before approved legal binding,
// live ACL and disclosure/urgent-message policy.
export function registerFleetDriverReportRoutes(r:Router,reports:FleetDriverReports){
  const root='/api/fleet/organizations/:organizationId/vehicles/:vehicleId/driver-reports';
  r.get(root,true,(c:AuthedCtx)=>reports.list(c.user,c.params.organizationId,c.params.vehicleId,
    {after:c.query.get('after')??undefined,status:c.query.get('status')??undefined}));
  r.get(root+'/attention',true,(c:AuthedCtx)=>
    reports.attention(c.user,c.params.organizationId,c.params.vehicleId));
  r.post(root,true,(c:AuthedCtx)=>reports.mutate(c.user,c.params.organizationId,c.params.vehicleId,c.body));
  r.get(root+'/:reportId/history',true,(c:AuthedCtx)=>{
    const before=c.query.get('before');
    return reports.history(c.user,c.params.organizationId,c.params.vehicleId,c.params.reportId,
      before===null?10001:parse(z.coerce.number().int().min(1).max(10001),before));
  });
}
