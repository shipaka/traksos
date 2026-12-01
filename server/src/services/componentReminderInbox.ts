import type {Db,Queryable} from '../db/index.ts';
import {componentMoscowDay} from '../domain/componentMaintenanceCalendar.ts';
import {componentReminderKey,parseComponentReminderCursor,componentReminderStages,type ComponentReminderIdentity,type CurrentComponentReminder} from '../domain/componentReminderPolicy.ts';

export interface ComponentReminderSource{
  /** Trusted internal discovery, ordered by canonical JSON key, exclusive
   * after cursor; no authorization from this stale discovery list.
   * May return previously marked candidates; caller advances cursor.
   */
  scan(db:Queryable,organizationId:string,after:string|null,limit:number):Promise<readonly ComponentReminderIdentity[]>;
  /** Must serialize against ownership/assignment/membership changes,
   * recipient settings, policy/mount revisions and verified mileage updates
   * with the same locks as their writers. Resolve current evidence at now
   * INSIDE the provided transaction; return null if not authorized/current.
   * For mechanics require actual current assignment and authorized component
   * evidence, not merely a membership or vehicle scope. No side effects.
   */
  lockCurrent(q:Queryable,identity:ComponentReminderIdentity,now:number):Promise<CurrentComponentReminder|null>;
}
export class ComponentReminderInbox{
  constructor(private readonly db:Db,private readonly source?:ComponentReminderSource,
    private readonly clock:()=>number=Date.now){}
  /** Internal bounded job primitive only. No HTTP, scheduler or push mount. */
  async storeBatch(organizationId:string,after:string|null=null,limit=100){
    if(!this.source||this.db.driver!=='pg')throw new Error('component_reminders_unavailable');
    if(!Number.isInteger(limit)||limit<1||limit>100||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(organizationId))
      throw new Error('invalid_component_reminder_batch');
    if(after!==null&&parseComponentReminderCursor(after).organizationId!==organizationId)
      throw new Error('invalid_component_reminder_cursor');
    const source=this.source;
    const discovered=await source.scan(this.db,organizationId,after,limit+1);
    if(!Array.isArray(discovered)||discovered.length>limit+1)throw new Error('invalid_component_reminder_scan');
    let previous=after;
    for(const c of discovered){
      const key=componentReminderKey(c);
      if(c.organizationId!==organizationId||(previous!==null&&key<=previous))throw new Error('invalid_component_reminder_scan');
      previous=key;
    }
    let stored=0,marked=0;
    for(const identity of discovered.slice(0,limit)){
      const result=await this.db.tx(async q=>{
        const now=this.clock(),today=componentMoscowDay(now);
        const current=await source.lockCurrent(q,identity,now);
        if(!current)return 0;
        if(componentReminderKey(current.identity)!==componentReminderKey(identity))
          throw new Error('component_reminder_scope_changed');
        const stages=componentReminderStages(current,now);
        if(!stages.length)return 0;
        // Supplement, never replace, the source's live assignment/owner checks.
        // Lock order must be agreed with #345 writers before enabling the job.
        const user=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
          and deleted_at is null and delete_requested_at is null and admin_preview_until is null
          and owner_id is null and (
            ($2='owner' and 'client'=any(roles) and not ('driver'=any(roles))) or
            ($2='mechanic' and cardinality(roles)=1 and roles[1] in ('client','driver'))
          ) for share`,[identity.recipientId,current.recipientRole]);
        if(!user||user.id!==identity.recipientId)return 0;
        // A lock wait across midnight must not emit yesterday's exact-day notice.
        if(componentMoscowDay(this.clock())!==today)return 0;
        let count=0;
        for(const stage of stages){
          const marker=await q.one(`insert into fleet_component_reminder_marks
            (organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id,recipient_id,stage)
            values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning stage`,
            [identity.organizationId,identity.vehicleId,identity.componentId,identity.installationEventId,
              identity.policyRevisionId,identity.recipientId,stage]);
          if(marker)count++;
        }
        if(!count)return 0;
        // A single durable notice for any new stages in this transaction.
        // No vehicle/serial/organization or policy details persist in the
        // visible inbox after future reassignment; open the live calendar.
        await q.query('insert into notifications(user_id,kind,title,body,data) values($1,$2,$3,$4,$5)',
          [identity.recipientId,'fleet_component_service_due','Плановое обслуживание',
            'Проверьте актуальные сроки обслуживания в календаре автопарка.',
            {kind:'component_service_review'}]);
        return count;
      });
      if(result){stored++;marked+=result;}
    }
    const last=discovered[Math.min(discovered.length,limit)-1];
    return {examined:Math.min(discovered.length,limit),stored,marked,
      nextCursor:discovered.length>limit&&last?componentReminderKey(last):null};
  }
}
