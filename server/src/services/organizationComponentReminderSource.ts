import type {Queryable} from '../db/index.ts';
import {readLockedComponentReminderConsent} from './componentReminderPreferenceStore.ts';
import {active,lockAccounts} from './fleetOrganizationInvitations.ts';
import type {ComponentReminderSource} from './componentReminderInbox.ts';
import {componentReminderKey,parseComponentReminderCursor,type ComponentReminderIdentity,type CurrentComponentReminder} from '../domain/componentReminderPolicy.ts';
import {decodeComponentTaskEvents} from './componentServiceTaskStore.ts';
import {projectComponentServiceTask,type ComponentTaskScope} from '../domain/componentServiceTask.ts';
import {decodeFleetComponentEvents} from './fleetComponentStore.ts';
import {decodeServiceRegistry,readServiceRegistryRows} from './componentServiceRegistry.ts';
import {projectComponentServicePlan,type VerifiedComponentOdometer} from '../domain/fleetComponentServicePlan.ts';
import type {ComponentEvent} from '../domain/fleetComponentLifecycle.ts';
type Row=Parameters<typeof decodeFleetComponentEvents>[0][number];
type TaskRow=Parameters<typeof decodeComponentTaskEvents>[0][number];
export interface ReminderDeliveryProof{
  /** Background authority, NOT a fabricated user's session. Verify actual
   * legal epoch, notification/data rights, exact responsibility and complete
   * physical/policy evidence. Lock preference and odometer sources with
   * their canonical writers; null means no delivery. */
  lockEvidence(q:Queryable,identity:ComponentReminderIdentity,context:{ownerId:string;membershipId:string;
    recipientRole:'owner'|'mechanic';vehicleScopeId:string|null;events:readonly ComponentEvent[];asOfMs:number}):
    Promise<{odometer:VerifiedComponentOdometer|null}|null>;
}
export class OrganizationComponentReminderSource implements ComponentReminderSource{
  constructor(private readonly proof:ReminderDeliveryProof,private readonly maxReadingAgeMs:number){
    if(!Number.isSafeInteger(maxReadingAgeMs)||maxReadingAgeMs<=0)throw Error('invalid_reminder_reading_age');
  }
  async scan(q:Queryable,organizationId:string,after:string|null,limit:number){
    if(!Number.isInteger(limit)||limit<1||limit>101)throw Error('invalid_reminder_scan');
    const c=after?parseComponentReminderCursor(after):null;
    if(c&&c.organizationId!==organizationId)throw Error('invalid_reminder_cursor');
    // Candidate discovery only. Old assignments are harmless candidates:
    // exact current membership, policy, task state and consent are rechecked
    // under locks before any notification. No account impersonation.
    const rows=await q.query<ComponentReminderIdentity>(`with latest as (
      select distinct on (vehicle_id,component_id,installation_event_id) vehicle_id,component_id,installation_event_id,revision_id
        from fleet_component_service_revisions where organization_id=$1
        order by vehicle_id,component_id,installation_event_id,sequence desc
    ), candidates as (
      select l.*,o.created_by as recipient_id from latest l cross join fleet_organizations o where o.id=$1
      union
      select l.*,u.id as recipient_id from latest l join fleet_component_task_events t on t.organization_id=$1
        and t.vehicle_id=l.vehicle_id and t.component_id=l.component_id and t.installation_event_id=l.installation_event_id
        and t.policy_revision_id=l.revision_id and t.payload->>'kind'='assigned'
        join users u on u.id::text=t.payload->'assignee'->>'userId'
    )
    select $1::uuid as "organizationId",vehicle_id as "vehicleId",component_id as "componentId",
      installation_event_id as "installationEventId",revision_id as "policyRevisionId",recipient_id as "recipientId"
      from candidates where ($2::uuid is null or (vehicle_id,component_id,installation_event_id,revision_id,recipient_id)>
        ($2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::uuid))
      order by vehicle_id,component_id,installation_event_id,revision_id,recipient_id limit $7`,
      [organizationId,c?.vehicleId??null,c?.componentId??null,c?.installationEventId??null,c?.policyRevisionId??null,c?.recipientId??null,limit]);
    for(const r of rows)componentReminderKey(r);
    return rows;
  }
  async lockCurrent(q:Queryable,i:ComponentReminderIdentity,now:number):Promise<CurrentComponentReminder|null>{
    componentReminderKey(i);
    await q.query('set transaction isolation level read committed');
    const org=await q.one<{created_by:string}>('select created_by from fleet_organizations where id=$1 for update',[i.organizationId]);
    if(!org||!await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[i.vehicleId,org.created_by]))return null;
    const accounts=await lockAccounts(q,...new Set([org.created_by,i.recipientId])),o=accounts.get(org.created_by),a=accounts.get(i.recipientId);
    if(!active(o)||o.owner_id||o.roles.length!==1||o.roles[0]!=='client'||!active(a)||a.owner_id||a.roles.length!==1)return null;
    const own=await q.one<{id:string}>(`select id from fleet_organization_memberships where organization_id=$1
      and user_id=$2 and member_role='owner' and ended_at is null`,[i.organizationId,org.created_by]);
    if(!own)return null;
    const recipientRole=i.recipientId===org.created_by?'owner':'mechanic';
    let membershipId=own.id,vehicleScopeId:string|null=null;
    if(recipientRole==='mechanic'){
      if(!['client','driver'].includes(a.roles[0]))return null;
      const m=await q.one<{id:string;scope_id:string}>(`select m.id,g.id as scope_id from fleet_organization_memberships m
        join fleet_organization_vehicle_scopes g on g.membership_id=m.id and g.vehicle_id=$3 and g.legacy_owner_id=$4
        and g.revoked_at is null and g.invalidated_at is null where m.organization_id=$1 and m.user_id=$2
        and m.member_role='mechanic' and m.ended_at is null`,[i.organizationId,i.recipientId,i.vehicleId,org.created_by]);
      if(!m)return null;membershipId=m.id;vehicleScopeId=m.scope_id;
      const s:ComponentTaskScope={organizationId:i.organizationId,vehicleId:i.vehicleId,componentId:i.componentId,
        installationEventId:i.installationEventId,policyRevisionId:i.policyRevisionId};
      const rows=await q.query<TaskRow>(`select sequence,event_id,actor_id,at_ms,payload from fleet_component_task_events
        where organization_id=$1 and vehicle_id=$2 and component_id=$3 and installation_event_id=$4 and policy_revision_id=$5
        order by sequence limit 1001`,[s.organizationId,s.vehicleId,s.componentId,s.installationEventId,s.policyRevisionId]);
      if(!rows.length||rows.length>1000)return null;
      const task=projectComponentServiceTask(s,decodeComponentTaskEvents(rows),now);
      if(!['assigned','accepted'].includes(task.state)||task.assignee?.userId!==i.recipientId||task.assignee.membershipId!==membershipId)return null;
    }
    const s={organizationId:i.organizationId,vehicleId:i.vehicleId};
    const rows=await q.query<Row>(`select sequence,event_id,actor_id,recorded_at_ms,payload from fleet_component_events
      where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001`,[i.organizationId,i.vehicleId]);
    if(!rows.length||rows.length>10000)return null;
    const events=decodeFleetComponentEvents(rows);
    const evidence=await this.proof.lockEvidence(q,i,{ownerId:org.created_by,membershipId,vehicleScopeId,recipientRole,events,asOfMs:now});
    if(!evidence)return null;
    const preferences=await readLockedComponentReminderConsent(q,i.organizationId,membershipId,i.recipientId);
    if(!preferences.inboxEnabled)return null;
    const registry=decodeServiceRegistry(s,events,await readServiceRegistryRows(q,s),now);
    const plan=projectComponentServicePlan({scope:s,events,asOfMs:now,policies:registry.policies,cycles:registry.cycles,
      odometer:evidence.odometer,maxReadingAgeMs:this.maxReadingAgeMs});
    const item=plan.items.find(x=>x.componentId===i.componentId&&x.installationEventId===i.installationEventId&&x.policyRevisionId===i.policyRevisionId);
    if(!item)return null;
    return {identity:i,asOfMs:now,recipientRole,responsibilityVerified:true,preferences,
      item:{componentId:item.componentId,installationEventId:item.installationEventId,policyRevisionId:item.policyRevisionId,label:item.label,
        dueAtMs:item.dueAtMs,time:item.time,km:item.km,status:item.status}};
  }
}
