import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetTechnicalWorkspaceReport} from '../services/fleetTechnicalWorkspaceReport.ts';
// Registrar is inactive. Must wire a canonical authorized source first.
export function registerFleetTechnicalWorkspaceRoutes(router:Router,service:FleetTechnicalWorkspaceReport){
  router.get('/api/fleet/organizations/:organizationId/technical-workspace',true,(c:AuthedCtx)=>{
    const a=c.query.getAll('audience'),from=c.query.getAll('fromMs'),to=c.query.getAll('toMs');
    if(a.length!==1||from.length>1||to.length>1||from.length!==to.length||
      (from.length===1&&(!/^\d{1,16}$/.test(from[0])||!/^\d{1,16}$/.test(to[0]))))throw bad('invalid_technical_workspace_request');
    return service.read(c.user,{organizationId:c.params.organizationId,audience:a[0],
      period:from.length?{fromMs:Number(from[0]),toMs:Number(to[0])}:null});
  });
}
