import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetInternalRepairStore} from '../services/fleetInternalRepairStore.ts';
// Inactive until own-personnel/source ACL, reconciliation and migrations are reviewed.
export function registerFleetInternalRepairRoutes(router:Router,store:FleetInternalRepairStore){
  const root='/api/fleet/organizations/:organizationId/vehicles/:vehicleId/internal-repairs';
  const vehicle=(c:AuthedCtx)=>({organizationId:c.params.organizationId,vehicleId:c.params.vehicleId});
  const scope=(c:AuthedCtx)=>({...vehicle(c),repairId:c.params.repairId});
  router.get(root,true,(c:AuthedCtx)=>{
    const after=c.query.getAll('after');if(after.length>1)throw bad('invalid_internal_repair_list');
    return store.list(c.user,{...vehicle(c),after:after[0]??null});
  });
  router.get(root+'/:repairId',true,(c:AuthedCtx)=>store.read(c.user,scope(c)));
  router.post(root+'/:repairId/events',true,(c:AuthedCtx)=>store.append(c.user,scope(c),c.body));
}
