import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetReadinessEvidenceStore} from '../services/fleetReadinessEvidence.ts';
import type {FleetVehicleReadinessTimelineReport} from '../services/fleetVehicleReadinessTimeline.ts';
// Inactive until historical membership and source-verification ACL are ready.
export function registerFleetReadinessEvidenceRoutes(router:Router,store:FleetReadinessEvidenceStore,timeline:FleetVehicleReadinessTimelineReport){
  const root='/api/fleet/organizations/:organizationId/vehicles/:vehicleId';
  const s=(c:AuthedCtx)=>({organizationId:c.params.organizationId,vehicleId:c.params.vehicleId});
  const obs=(c:AuthedCtx)=>({...s(c),observationId:c.params.observationId});
  router.get(root+'/readiness-timeline',true,(c:AuthedCtx)=>{
    const from=c.query.getAll('fromMs'),to=c.query.getAll('toMs');
    if(from.length!==1||to.length!==1||!/^\d{1,16}$/.test(from[0])||!/^\d{1,16}$/.test(to[0]))throw bad('invalid_timeline_period');
    return timeline.read(c.user,{...s(c),fromMs:Number(from[0]),toMs:Number(to[0])});
  });
  router.get(root+'/readiness-observations',true,(c:AuthedCtx)=>{
    const from=c.query.getAll('fromMs'),to=c.query.getAll('toMs'),after=c.query.getAll('after');
    if(from.length!==1||to.length!==1||after.length>1||!/^\d{1,16}$/.test(from[0])||!/^\d{1,16}$/.test(to[0]))throw bad('invalid_observation_list');
    return store.list(c.user,{...s(c),fromMs:Number(from[0]),toMs:Number(to[0]),after:after[0]??null});
  });
  router.get(root+'/readiness-observations/:observationId',true,(c:AuthedCtx)=>store.read(c.user,obs(c)));
  router.post(root+'/readiness-observations/:observationId/events',true,(c:AuthedCtx)=>store.append(c.user,obs(c),c.body));
}
