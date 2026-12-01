import type {Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';
import type {ComponentTaskAuthority} from './componentServiceTaskStore.ts';
import type {ComponentTaskOptions} from '../domain/componentTaskOptions.ts';
import {selectedTaskAction} from '../domain/componentTaskOptions.ts';
import type {ComponentTaskScope,ComponentTaskAction,TaskAssignee,projectComponentServiceTask} from '../domain/componentServiceTask.ts';
import {componentTaskKey} from '../domain/componentServiceTask.ts';
import {decodeFleetComponentEvents} from './fleetComponentStore.ts';
import {decodeServiceRegistry,readServiceRegistryRows} from './componentServiceRegistry.ts';
import {projectComponentServicePlan} from '../domain/fleetComponentServicePlan.ts';
import {decodeFleetInternalRepairEvents} from './fleetInternalRepairStore.ts';
import {projectFleetInternalRepair} from '../domain/fleetInternalRepair.ts';
import {FleetTechnicalOrganizationAccess,type TechnicalVehicleGrant} from './fleetTechnicalOrganizationAccess.ts';
type Task=ReturnType<typeof projectComponentServiceTask>;
type Repair=ReturnType<typeof projectFleetInternalRepair>;
type PhysicalRow=Parameters<typeof decodeFleetComponentEvents>[0][number];
type RepairRow=Parameters<typeof decodeFleetInternalRepairEvents>[0][number];
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export interface OrganizationTaskProof {
  /** Exact task-specific historical permissions, all physical/policy rows,
   * and legal epoch. For preflight task=null, authorize scope, not existence. */
  read(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,s:ComponentTaskScope,t:Task|null):Promise<boolean>;
  write(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,s:ComponentTaskScope,t:Task|null,a:ComponentTaskAction):Promise<boolean>;
  /** A target employee is NOT an authenticated actor. Verify actual
   * assignment permission and target legal epoch without impersonation. */
  assignee(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,s:ComponentTaskScope,a:TaskAssignee):Promise<boolean>;
  /** Trusted exact task-to-work mapping. Never search by date or summary. */
  repairIds(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,t:Task):Promise<readonly string[]>;
  repair(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,t:Task,r:Repair):Promise<boolean>;
}
export async function readCurrentTaskComponent(q:Queryable,s:ComponentTaskScope,now:number){
  const scope={organizationId:s.organizationId,vehicleId:s.vehicleId};
  const rows=await q.query<PhysicalRow>(`select sequence,event_id,actor_id,recorded_at_ms,payload from fleet_component_events
    where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001`,[s.organizationId,s.vehicleId]);
  if(!rows.length||rows.length>10000)return null;
  const events=decodeFleetComponentEvents(rows);
  const registry=decodeServiceRegistry(scope,events,await readServiceRegistryRows(q,scope),now);
  const plan=projectComponentServicePlan({scope,events,asOfMs:now,policies:registry.policies,cycles:registry.cycles,
    odometer:null,maxReadingAgeMs:1});
  return plan.items.find(x=>x.componentId===s.componentId&&x.installationEventId===s.installationEventId&&x.policyRevisionId===s.policyRevisionId)??null;
}
export class OrganizationComponentTaskAuthority implements ComponentTaskAuthority{
  constructor(private readonly access:FleetTechnicalOrganizationAccess,private readonly proof:OrganizationTaskProof){}
  private async grant(q:Queryable,actor:AuthUser,s:ComponentTaskScope,t:Task|null){
    const org=await q.one<{created_by:string}>('select created_by from fleet_organizations where id=$1',[s.organizationId]);
    if(!org)throw forbidden();
    const audience=org.created_by===actor.id?'owner':'mechanic';
    const g=await this.access.require(q,actor,s,audience);
    if(t&&(componentTaskKey(t)!==componentTaskKey(s)||(audience==='mechanic'&&
      (t.assignee?.userId!==actor.id||t.assignee?.membershipId!==g.membershipId))))throw forbidden();
    if(await this.proof.read(q,actor,g,s,t)!==true)throw forbidden();
    return g;
  }
  async read(q:Queryable,actor:AuthUser,s:ComponentTaskScope,t:Task|null){await this.grant(q,actor,s,t);}
  private async assignees(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,s:ComponentTaskScope,t:Task){
    const rows=await q.query<{membershipId:string;userId:string;label:string}>(`select m.id as "membershipId",u.id as "userId",
      coalesce(nullif(btrim(u.name),''),'Механик') as label
      from fleet_organization_memberships m join users u on u.id=m.user_id
      join fleet_organization_vehicle_scopes a on a.membership_id=m.id and a.vehicle_id=$2
      and a.legacy_owner_id=$3 and a.revoked_at is null and a.invalidated_at is null
      where m.organization_id=$1 and m.member_role='mechanic' and m.ended_at is null
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null and u.owner_id is null
      and u.roles in (array['client']::text[],array['driver']::text[])
      order by m.id limit 101`,[s.organizationId,s.vehicleId,g.legacyOwnerId]);
    if(rows.length>100)return [];
    const result:ComponentTaskOptions['assignees']=[];
    for(const a of rows){
      if(!uuid(a.membershipId)||!uuid(a.userId)||typeof a.label!=='string'||!a.label.trim()||a.label.length>200)
        throw conflict('invalid_task_assignee');
      if(a.userId===actor.id||t.assignee?.membershipId===a.membershipId)continue;
      if(await this.proof.assignee(q,actor,g,s,{membershipId:a.membershipId,userId:a.userId})===true)result.push(a);
    }
    return result;
  }
  private async repairs(q:Queryable,actor:AuthUser,g:TechnicalVehicleGrant,t:Task,now:number){
    const ids=await this.proof.repairIds(q,actor,g,t);
    if(!Array.isArray(ids)||ids.length>100||!ids.every(uuid)||new Set(ids).size!==ids.length)
      throw conflict('invalid_task_repair_choices');
    const result:ComponentTaskOptions['repairs']=[];
    for(const repairId of ids){
      const rows=await q.query<RepairRow>(`select sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events
        where organization_id=$1 and vehicle_id=$2 and repair_id=$3 order by sequence limit 1001`,
        [t.organizationId,t.vehicleId,repairId]);
      if(!rows.length||rows.length>1000)continue;
      const r=projectFleetInternalRepair({organizationId:t.organizationId,vehicleId:t.vehicleId,repairId},decodeFleetInternalRepairEvents(rows),now);
      if(r.state!=='confirmed'||!r.report||!uuid(r.confirmationRef)||r.report.finishedAtMs<t.openedAtMs||
        !await this.proof.repair(q,actor,g,t,r))continue;
      result.push({kind:'internal_repair',repairId,confirmationRef:r.confirmationRef,finishedAtMs:r.report.finishedAtMs,label:r.report.workSummary.slice(0,200)});
    }
    return result;
  }
  async options(q:Queryable,actor:AuthUser,s:ComponentTaskScope,t:Task,now:number):Promise<ComponentTaskOptions>{
    const g=await this.grant(q,actor,s,t);
    if(t.state==='completed'||t.state==='cancelled')throw conflict('component_task_terminal');
    const current=await readCurrentTaskComponent(q,s,now);
    if(g.audience==='mechanic')return {audience:'mechanic',allowed:current&&t.state==='assigned'?['accepted']:[],assignees:[],repairs:[]};
    const allowed:ComponentTaskOptions['allowed']=['cancelled'];
    if(t.assignee)allowed.push('unassigned');
    if(!current)return {audience:'owner',allowed,assignees:[],repairs:[]};
    const assignees=await this.assignees(q,actor,g,s,t),repairs=await this.repairs(q,actor,g,t,now);
    allowed.push('rescheduled');if(assignees.length)allowed.push('assigned');if(repairs.length)allowed.push('completed');
    return {audience:'owner',allowed,assignees,repairs};
  }
  async mutate(q:Queryable,actor:AuthUser,s:ComponentTaskScope,t:Task|null,a:ComponentTaskAction,now:number){
    const g=await this.grant(q,actor,s,t);
    if(a.kind==='opened'){
      if(g.audience!=='owner'||t||!await readCurrentTaskComponent(q,s,now))throw forbidden();
    }else{
      if(!t||!selectedTaskAction(await this.options(q,actor,s,t,now),a))throw forbidden();
    }
    if(await this.proof.write(q,actor,g,s,t,a)!==true)throw forbidden();
  }
}
