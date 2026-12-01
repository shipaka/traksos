import {bad,type AuthedCtx,type Router} from './router.ts';
import type {StoResourceWorkspace} from '../services/stoResourceWorkspace.ts';
import type {StoBayOperations} from '../services/stoBayOperations.ts';
import type {StoWorkAssignmentStore} from '../services/stoWorkAssignmentStore.ts';
import type {StoJointResourcePlan} from '../services/stoJointResourcePlan.ts';
import type {StoWorkerSchedule} from '../services/stoWorkerSchedule.ts';
const base='/api/service/branch-resources';
export function registerStoResourceWorkspaceRoutes(r:Router,options:{enabled:boolean;read:StoResourceWorkspace;bay:StoBayOperations;work:StoWorkAssignmentStore;joint:StoJointResourcePlan;schedule:StoWorkerSchedule}){
  if(options.enabled!==true)return;
  if(!options.joint||!options.schedule)throw Error('complete resource services required');
  r.get(base,true,(c:AuthedCtx)=>{
    const o=c.query.getAll('organizationId'),s=c.query.getAll('centerId');
    if(c.query.size!==2||o.length!==1||s.length!==1)throw bad('validation');
    return options.read.read(c.user.id,o[0],s[0]);
  });
  const clean=(c:AuthedCtx)=>{if(c.query.size)throw bad('validation');};
  r.post(base+'/bay',true,(c:AuthedCtx)=>{clean(c);return options.bay.change(c.user.id,c.body);});
  r.post(base+'/worker/plan',true,(c:AuthedCtx)=>{clean(c);return options.work.plan(c.user.id,c.body);});
  r.post(base+'/worker/cancel',true,(c:AuthedCtx)=>{clean(c);return options.work.cancel(c.user.id,c.body);});
  r.post(base+'/joint',true,(c:AuthedCtx)=>{clean(c);return options.joint.change(c.user.id,c.body);});
  r.post(base+'/worker/schedule',true,(c:AuthedCtx)=>{clean(c);return options.schedule.change(c.user.id,c.body);});
}
