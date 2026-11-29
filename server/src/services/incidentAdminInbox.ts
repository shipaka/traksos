// #335: grouped durable notices from the new operation journal only.
// Existing order SLA, support, payment reconciliation and technical risk
// notifications remain separate. No push, provider call, replay or scheduler.
import type {Db} from '../db/index.ts';

const MAX_ADMINS=100;
type Candidate={correlation_id:string;operation_kind:'financial'|'other'};
export class IncidentAdminInbox {
  constructor(private db:Db){}
  async tick(limit:number){
    if(!Number.isInteger(limit)||limit<1||limit>200)throw new Error('incident_inbox_invalid_limit');
    return this.db.tx(async q=>{
      // Lock current permanent admin accounts before operations, as the admin
      // reader does. A preview role must not receive persistent staff notices.
      const admins=await q.query<{id:string}>(`select id from users
        where status='active' and deleted_at is null and 'admin'=any(roles)
          and admin_preview_until is null order by id limit $1 for share`,[MAX_ADMINS+1]);
      if(admins.length===0)return {state:'no_admin' as const,announced:0,notifications:0};
      if(admins.length>MAX_ADMINS)return {state:'recipient_limit' as const,announced:0,notifications:0};
      const rows=await q.query<Candidate>(`select o.correlation_id,o.operation_kind
        from incident_operations o
        where o.disposition in ('manual_review','reconcile','schedule_retry')
          and not exists(select 1 from incident_admin_inbox_markers m where m.correlation_id=o.correlation_id)
        order by o.updated_at,o.correlation_id limit $1 for update of o skip locked`,[limit]);
      let announced=0,financial=0;
      for(const row of rows){
        // A concurrent transaction or retry after a lost commit ACK cannot
        // create a second notice: count only newly inserted markers.
        const inserted=await q.one<{correlation_id:string}>(`insert into incident_admin_inbox_markers(correlation_id)
          values($1) on conflict(correlation_id) do nothing returning correlation_id`,[row.correlation_id]);
        if(!inserted)continue;
        announced++;
        if(row.operation_kind==='financial')financial++;
      }
      if(announced===0)return {state:'no_new_in_batch' as const,announced:0,notifications:0};
      // One grouped inbox item per permanent admin; no identifiers or payment
      // details in the message. The authenticated journal remains authoritative.
      await q.query(`insert into notifications(user_id,kind,title,body,data)
        select id,'incident_admin',$2,$3,$4::jsonb from users where id=any($1::uuid[])`,[
        admins.map(x=>x.id),'Новые инциденты платформы',
        'Требуется проверка операций: '+announced+'. Финансовых для сверки: '+financial+'.',
        JSON.stringify({kind:'incident_admin',count:announced,financialCount:financial})]);
      return {state:'announced' as const,announced,notifications:admins.length};
    });
  }
}
