import type {Router,AuthedCtx} from './router.ts';
import {z} from 'zod';
import {bad,parse} from './router.ts';
import type {ComponentServiceTaskStore} from '../services/componentServiceTaskStore.ts';
export function registerComponentServiceTaskRoutes(router:Router,store?:ComponentServiceTaskStore){
  if(!store)return false;
  const path='/api/fleet/organizations/:organizationId/vehicles/:vehicleId/components/:componentId/installations/:installationEventId/policies/:policyRevisionId/task';
  const scope=(c:AuthedCtx)=>({organizationId:c.params.organizationId,vehicleId:c.params.vehicleId,
    componentId:c.params.componentId,installationEventId:c.params.installationEventId,policyRevisionId:c.params.policyRevisionId});
  router.get(path+'/options',true,(c:AuthedCtx)=>{
    if([...c.query.keys()].length)throw bad('invalid_component_task_query');
    return store.options(c.user,scope(c));
  });
  router.post(path+'/open',true,async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_component_task_query');
    const command=parse(z.object({eventId:z.string().uuid(),expectedVersion:z.literal(0),action:z.object({kind:z.literal('opened'),plannedAtMs:z.number().int().safe().nonnegative().max(8640000000000000).nullable()}).strict()}).strict(),c.body);
    const r=await store.append(c.user,scope(c),command);
    return {key:r.key,version:r.task.version,state:r.task.state,replayed:r.replayed};
  });
  router.post(path+'/events',true,async(c:AuthedCtx)=>{
    if([...c.query.keys()].length)throw bad('invalid_component_task_query');
    const r=await store.appendFromOptions(c.user,scope(c),c.body);
    return {key:r.key,version:r.task.version,state:r.task.state,replayed:r.replayed};
  });
  return true;
}
