import type {Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';
import {componentTaskKey,projectComponentServiceTask,type ComponentTaskScope} from '../domain/componentServiceTask.ts';
import {decodeComponentTaskEvents} from './componentServiceTaskStore.ts';
import {buildComponentPlanningQueue,type PlanningVehicle,type PlanningTask} from '../domain/componentPlanningQueue.ts';
import type {TechnicalWorkspaceRequest} from './fleetTechnicalWorkspaceReport.ts';
type Row=Parameters<typeof decodeComponentTaskEvents>[0][number]&{vehicle_id:string;component_id:string;installation_event_id:string;policy_revision_id:string};
export interface ComponentPlanningGrants{
  // Must independently verify access to the complete current task inventory,
  // historical component evidence and exact task scope in the same snapshot.
  inventory(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,vehicles:readonly PlanningVehicle[],asOfMs:number):Promise<boolean>;
  // Null = no verified currently applicable task/label. Not a permission
  // from mere membership. Verify current mount/policy and historical scope.
  taskLabel(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,task:PlanningTask['task'],asOfMs:number):Promise<string|null>;
}
export class ComponentPlanningQueueSource{
  constructor(private readonly grants?:ComponentPlanningGrants){}
  async read(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,vehicles:{complete:boolean;items:readonly PlanningVehicle[]},now:number){
    if(!this.grants||!await this.grants.inventory(q,actor,req,vehicles.items,now))return null;
    const membership=await q.one<{id:string}>(`select id from fleet_organization_memberships where organization_id=$1
      and user_id=$2 and member_role=$3 and ended_at is null`,[req.organizationId,actor.id,req.audience]);
    if(!membership)throw forbidden();
    const ids=vehicles.items.map(v=>v.vehicleId);
    const rows=ids.length?await q.query<Row>(`select vehicle_id,component_id,installation_event_id,policy_revision_id,sequence,event_id,actor_id,at_ms,payload
      from fleet_component_task_events where organization_id=$1 and vehicle_id=any($2::uuid[])
      order by vehicle_id,component_id,installation_event_id,policy_revision_id,sequence limit 100001`,[req.organizationId,ids]):[];
    if(rows.length>100000)return null;
    const allowed=new Set(ids),streams=new Map<string,{scope:ComponentTaskScope;rows:Row[]}>();
    for(const row of rows){
      if(!allowed.has(row.vehicle_id))throw forbidden();
      const scope={organizationId:req.organizationId,vehicleId:row.vehicle_id,componentId:row.component_id,
        installationEventId:row.installation_event_id,policyRevisionId:row.policy_revision_id};
      const key=componentTaskKey(scope),entry=streams.get(key)??{scope,rows:[]};
      entry.rows.push(row);streams.set(key,entry);
      if(streams.size>20000)return null;
    }
    const items:PlanningTask[]=[];let complete=vehicles.complete;
    for(const {scope,rows} of streams.values()){
      let task:PlanningTask['task'];
      try{task=projectComponentServiceTask(scope,decodeComponentTaskEvents(rows),now);}
      catch{throw conflict('invalid_component_task_history');}
      if(task.state==='completed'||task.state==='cancelled')continue;
      if(req.audience==='mechanic'&&(task.assignee?.userId!==actor.id||task.assignee?.membershipId!==membership.id))continue;
      const label=await this.grants.taskLabel(q,actor,req,task,now);
      if(label===null){complete=false;continue;}
      items.push({task,componentLabel:label});
    }
    return buildComponentPlanningQueue({organizationId:req.organizationId,audience:req.audience,
      actorId:actor.id,membershipId:membership.id,asOfMs:now,vehicles:vehicles.items,items,complete});
  }
}
