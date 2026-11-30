import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';

const request=z.object({vehicleId:z.string().uuid(),limit:z.number().int().min(1).max(100).default(50)}).strict();
type Row={source:'order'|'booking';id:string;service:string;result:string|null;finished_at:Date|string};
type Outcome='solved'|'cause_found'|'not_found'|'unknown'|'not_applicable'|'booking_closed';

// Closed work is not proof of payment or of a particular part being installed.
// No new history store: both records and historical payer come from canonical sources.
export class VehicleMaintenancePassport {
  constructor(private db:Db){}
  async read(actor:AuthUser,input:unknown){
    if(actor.status!=='active'||actor.owner_id||!actor.roles.includes('client')||actor.roles.includes('driver'))
      throw forbidden();
    const parsed=request.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте машину и размер списка');
    const {vehicleId,limit}=parsed.data;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const owner=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
        and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
        and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
      if(!owner)throw forbidden();
      const vehicle=await q.one<{id:string}>('select id from vehicles where id=$1 and owner_id=$2',[vehicleId,owner.id]);
      if(!vehicle)throw notFound('Машина не найдена');
      const rows=await q.query<Row>(`
        select 'order'::text as source,id,service::text as service,result::text as result,completed_at as finished_at
        from orders where vehicle_id=$1 and client_id=$2 and status='completed' and completed_at is not null
        union all
        select 'booking'::text as source,id,'service'::text as service,null::text as result,closed_at as finished_at
        from service_bookings where vehicle_id=$1 and client_id=$2 and status='closed' and closed_at is not null
        order by finished_at desc,source,id limit $3`,[vehicleId,owner.id,limit+1]);
      return {vehicleId:vehicle.id,hasMore:rows.length>limit,scope:'closed_platform_records' as const,
        installedPartsCoverage:'unavailable' as const,mileageCoverage:'unavailable' as const,
        items:rows.slice(0,limit).map(row=>{
          let outcome:Outcome='unknown';
          if(row.source==='booking')outcome='booking_closed';
          else if(row.service==='consult'||row.service==='tow')outcome='not_applicable';
          else if(row.result==='solved'||row.result==='cause_found'||row.result==='not_found')outcome=row.result;
          return {source:row.source,id:row.id,service:row.service,finishedAt:new Date(row.finished_at).toISOString(),outcome};
        })};
    });
  }
}
