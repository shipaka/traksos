import {randomUUID} from 'node:crypto';
import type {Db} from '../db/index.ts';
import type {ComponentReminderInbox} from './componentReminderInbox.ts';
import {componentMoscowDay} from '../domain/componentMaintenanceCalendar.ts';
import {parseComponentReminderCursor} from '../domain/componentReminderPolicy.ts';
type Lease={cursor:string|null;scan_day:string|null};
export class ComponentReminderRunner{
  constructor(private readonly db:Db,private readonly inbox:Pick<ComponentReminderInbox,'storeBatch'>,
    private readonly intervalSeconds=300,private readonly clock:()=>number=Date.now){
    if(!Number.isInteger(intervalSeconds)||intervalSeconds<60||intervalSeconds>3600)throw Error('invalid_reminder_interval');
  }
  /** One bounded tick, invoked by the deployment's scheduler. Separate
   * transactions intentionally: the inbox commits each notice + marker. */
  async tick(organizationId:string){
    if(this.db.driver!=='pg'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(organizationId))
      throw Error('invalid_reminder_organization');
    const token=randomUUID(),day=componentMoscowDay(this.clock());
    const lease=await this.db.one<Lease>(`update fleet_component_reminder_runs
      set lease_token=$2,lease_until=clock_timestamp()+interval '10 minutes'
      where organization_id=$1 and enabled and next_run_at<=clock_timestamp()
      and (lease_until is null or lease_until<=clock_timestamp()) returning cursor,scan_day`,[organizationId,token]);
    if(!lease)return {status:'skipped' as const};
    try{
      const cursor=lease.scan_day===day?lease.cursor:null;
      if(cursor&&parseComponentReminderCursor(cursor).organizationId!==organizationId)throw Error('invalid_reminder_cursor');
      const result=await this.inbox.storeBatch(organizationId,cursor,100);
      // Lease owner only can advance. On crash/expired lease, a repeated
      // scan is safe because inbox has durable transactional deduplication.
      const saved=await this.db.one(`update fleet_component_reminder_runs
        set cursor=$3,scan_day=$4,lease_token=null,lease_until=null,
        next_run_at=clock_timestamp()+($5::integer*interval '1 second')
        where organization_id=$1 and lease_token=$2 and enabled returning organization_id`,
        [organizationId,token,result.nextCursor,day,result.nextCursor?0:this.intervalSeconds]);
      return {status:saved?'processed' as const:'lease_lost' as const,...result};
    }catch(e){
      await this.db.query(`update fleet_component_reminder_runs set lease_token=null,lease_until=null,
        next_run_at=clock_timestamp()+($3::integer*interval '1 second')
        where organization_id=$1 and lease_token=$2`,[organizationId,token,this.intervalSeconds]);
      throw e;
    }
  }
}
