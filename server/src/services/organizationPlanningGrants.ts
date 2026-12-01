import type {Queryable} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';
import type {ComponentPlanningGrants} from './componentPlanningQueueSource.ts';
import type {TechnicalWorkspaceRequest} from './fleetTechnicalWorkspaceReport.ts';
import type {PlanningVehicle,PlanningTask} from '../domain/componentPlanningQueue.ts';
import type {ComponentEvent} from '../domain/fleetComponentLifecycle.ts';
import {decodeFleetComponentEvents} from './fleetComponentStore.ts';
import {decodeServiceRegistry,readServiceRegistryRows} from './componentServiceRegistry.ts';
import {projectComponentServicePlan} from '../domain/fleetComponentServicePlan.ts';
import {FleetTechnicalOrganizationAccess,type TechnicalVehicleGrant} from './fleetTechnicalOrganizationAccess.ts';
type Task=PlanningTask['task'];
type Row=Parameters<typeof decodeFleetComponentEvents>[0][number];
export interface OrganizationPlanningProof{
  /** Specific permission for the entire requested task inventory; the
   * membership grant alone never discloses a task or component history. */
  inventory(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,grants:readonly TechnicalVehicleGrant[],asOfMs:number):Promise<boolean>;
  task(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,task:Task,events:readonly ComponentEvent[],asOfMs:number):Promise<boolean>;
}
export class OrganizationPlanningGrants implements ComponentPlanningGrants{
  constructor(private readonly access:FleetTechnicalOrganizationAccess,private readonly proof:OrganizationPlanningProof){}
  async inventory(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,vehicles:readonly PlanningVehicle[],asOfMs:number){
    if(vehicles.length>500||new Set(vehicles.map(v=>v.vehicleId)).size!==vehicles.length)return false;
    const grants:TechnicalVehicleGrant[]=[];
    for(const v of vehicles)grants.push(await this.access.require(q,actor,{organizationId:req.organizationId,vehicleId:v.vehicleId},req.audience));
    return await this.proof.inventory(q,actor,req,grants,asOfMs)===true;
  }
  async taskLabel(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,task:Task,asOfMs:number){
    if(task.organizationId!==req.organizationId||task.lastAtMs>asOfMs)return null;
    const s={organizationId:req.organizationId,vehicleId:task.vehicleId},g=await this.access.require(q,actor,s,req.audience);
    if(req.audience==='mechanic'&&(task.assignee?.userId!==actor.id||task.assignee?.membershipId!==g.membershipId))return null;
    if(task.state==='completed'||task.state==='cancelled')return null;
    const physical=await q.query<Row>(`select sequence,event_id,actor_id,recorded_at_ms,payload from fleet_component_events
      where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001`,[s.organizationId,s.vehicleId]);
    if(!physical.length||physical.length>10000)return null;
    const events=decodeFleetComponentEvents(physical);
    // Proof must cover the entire physical and policy stream used below,
    // including the historical task/mount/legal epoch; no raw output.
    if(await this.proof.task(q,actor,g,task,events,asOfMs)!==true)return null;
    const registry=decodeServiceRegistry(s,events,await readServiceRegistryRows(q,s),asOfMs);
    const plan=projectComponentServicePlan({scope:s,events,asOfMs,policies:registry.policies,cycles:registry.cycles,
      odometer:null,maxReadingAgeMs:1});
    const item=plan.items.find(x=>x.componentId===task.componentId&&x.installationEventId===task.installationEventId&&
      x.policyRevisionId===task.policyRevisionId);
    return item?.label??null;
  }
}
