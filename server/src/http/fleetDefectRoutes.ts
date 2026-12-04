import type {Router,AuthedCtx} from './router.ts';
import type {FleetDefectStore} from '../services/fleetDefectStore.ts';
// Staged registrar; do not activate without the verified #345 authorization
// adapter and reviewed SQL migrations. Server guard applies to all roles.
export function registerFleetDefectRoutes(router:Router,store:FleetDefectStore){
  const base='/api/fleet/organizations/:organizationId/vehicles/:vehicleId/defects';
  const scope=(ctx:AuthedCtx)=>({organizationId:ctx.params.organizationId,vehicleId:ctx.params.vehicleId});
  router.get(base,true,(ctx:AuthedCtx)=>store.list(ctx.user,{...scope(ctx),after:ctx.query.get('after'),limit:20}));
  router.get(base+'/:defectId',true,(ctx:AuthedCtx)=>store.read(ctx.user,{...scope(ctx),defectId:ctx.params.defectId}));
  router.post(base+'/:defectId/events',true,(ctx:AuthedCtx)=>store.append(ctx.user,{...scope(ctx),defectId:ctx.params.defectId},ctx.body));
}
