import {bad,type Router,type AuthedCtx,type AuthUser} from './router.ts';
import type {FleetDefectDeadlineReport} from '../services/fleetDefectDeadlineReport.ts';
// Inactive until canonical live #342/#345 authority and session fence exist.
export function registerFleetDefectDeadlineRoutes(router:Router,service:FleetDefectDeadlineReport,bindActor:(c:AuthedCtx)=>AuthUser=c=>c.user){
  router.get('/api/fleet/organizations/:organizationId/defect-deadlines',true,(c:AuthedCtx)=>{
    const allowed=new Set(['audience','from','to']);let unexpected=false;
    c.query.forEach((_v,k)=>{if(!allowed.has(k))unexpected=true;});
    const a=c.query.getAll('audience'),from=c.query.getAll('from'),to=c.query.getAll('to');
    if(unexpected||a.length!==1||from.length!==1||to.length!==1)throw bad('invalid_defect_deadline_request');
    return service.read(bindActor(c),{organizationId:c.params.organizationId,audience:a[0],from:from[0],to:to[0]});
  });
}
