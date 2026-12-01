import { z } from 'zod';
import { parse,type Router,type AuthedCtx } from './router.ts';
import type { FleetMechanicDesk } from '../services/fleetMechanicDesk.ts';

// Intentionally unmounted: #345 staged organization registry is not a
// production authorization source until legal/vehicle cutover is approved.
export function registerFleetMechanicDeskRoutes(r:Router,desk:FleetMechanicDesk){
  const root='/api/fleet/organizations/:organizationId/mechanic/vehicles';
  r.get(root,true,(c:AuthedCtx)=>{
    const limit=c.query.get('limit');
    return desk.vehicles(c.user,c.params.organizationId,c.query.get('after'),
      limit===null?20:parse(z.coerce.number().int().min(1).max(50),limit));
  });
  r.get(root+'/:vehicleId/overview',true,(c:AuthedCtx)=>
    desk.overview(c.user,c.params.organizationId,c.params.vehicleId));
  r.get(root+'/:vehicleId/maintenance',true,(c:AuthedCtx)=>
    desk.maintenance(c.user,c.params.organizationId,c.params.vehicleId));
  r.get(root+'/:vehicleId/repairs',true,(c:AuthedCtx)=>
    desk.repairs(c.user,c.params.organizationId,c.params.vehicleId,
      parse(z.enum(['all','active']),c.query.get('filter')??'all')));
  r.get(root+'/:vehicleId/tasks',true,(c:AuthedCtx)=>
    desk.tasks(c.user,c.params.organizationId,c.params.vehicleId,{
      after:c.query.get('after')??undefined,filter:c.query.get('filter')??undefined,
      day:c.query.get('day')??undefined}));
  r.get(root+'/:vehicleId/defect-sheets',true,(c:AuthedCtx)=>
    desk.sheets(c.user,c.params.organizationId,c.params.vehicleId,c.query.get('after')??undefined));
  r.get(root+'/:vehicleId/defect-sheets/:sheetId',true,(c:AuthedCtx)=>{
    const before=c.query.get('before');
    return desk.history(c.user,c.params.organizationId,c.params.vehicleId,c.params.sheetId,
      before===null?undefined:parse(z.coerce.number().int().min(1).max(10001),before));
  });
}
