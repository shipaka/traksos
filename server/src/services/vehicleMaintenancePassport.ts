import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {WORKS} from './service.ts';

// Keep PostgreSQL microseconds in the continuation key; JS Date truncates them.
const exactTime=z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/).refine(value=>{
  const millis=value.slice(0,23)+'Z',parsed=new Date(millis);
  return Number.isFinite(parsed.getTime())&&parsed.toISOString()===millis&&value.slice(0,4)!=='0000';
});
const cursorSchema=z.object({at:exactTime,source:z.enum(['order','booking']),id:z.string().uuid()}).strict();
const request=z.object({vehicleId:z.string().uuid(),limit:z.number().int().min(1).max(100).default(50),
  cursor:cursorSchema.optional()}).strict();
const detailRequest=z.object({vehicleId:z.string().uuid(),source:z.enum(['order','booking']),id:z.string().uuid()}).strict();
const billEvidence=z.object({step:z.union([z.literal(30),z.literal(60)]),units:z.number().int().min(1).max(100000)});
type Row={source:'order'|'booking';id:string;service:string;result:string|null;finished_at:Date|string;exact_at:string};
type Outcome='solved'|'cause_found'|'not_found'|'unknown'|'not_applicable'|'booking_closed';

// Closed work is not proof of payment or of a particular part being installed.
// No new history store: both records and historical payer come from canonical sources.
export class VehicleMaintenancePassport {
  constructor(private db:Db){}
  private assertOwner(actor:AuthUser){
    if(actor.status!=='active'||actor.owner_id||!actor.roles.includes('client')||actor.roles.includes('driver'))
      throw forbidden();
  }
  private async scope(q:Queryable,actor:AuthUser,vehicleId:string){
      const owner=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
        and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
        and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
      if(!owner)throw forbidden();
      const vehicle=await q.one<{id:string}>('select id from vehicles where id=$1 and owner_id=$2',[vehicleId,owner.id]);
      if(!vehicle)throw notFound('Машина не найдена');
      return {owner,vehicle};
  }
  async read(actor:AuthUser,input:unknown){
    this.assertOwner(actor);
    const parsed=request.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте машину и размер списка');
    const {vehicleId,limit,cursor}=parsed.data;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const {owner,vehicle}=await this.scope(q,actor,vehicleId);
      const rows=await q.query<Row>(`
        with history as (
        select 'order'::text as source,id,service::text as service,result::text as result,completed_at as finished_at
        from orders where vehicle_id=$1 and client_id=$2 and status='completed' and completed_at is not null
        union all
        select 'booking'::text as source,id,'service'::text as service,null::text as result,closed_at as finished_at
        from service_bookings where vehicle_id=$1 and client_id=$2 and status='closed' and closed_at is not null
        )
        select source,id,service,result,finished_at,
          to_char(finished_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as exact_at
        from history where $4::timestamptz is null or finished_at<$4::timestamptz
          or (finished_at=$4::timestamptz and (source,id)>($5::text,$6::uuid))
        order by finished_at desc,source,id limit $3`,[vehicleId,owner.id,limit+1,cursor?.at??null,cursor?.source??null,cursor?.id??null]);
      const hasMore=rows.length>limit;
      const page=rows.slice(0,limit),last=page[page.length-1];
      // Each page rechecks ownership; this is a continuation, not a frozen multi-request snapshot.
      const nextCursor=hasMore&&last?{at:last.exact_at,source:last.source,id:last.id}:null;
      return {vehicleId:vehicle.id,hasMore,nextCursor,scope:'closed_platform_records' as const,
        installedPartsCoverage:'unavailable' as const,mileageCoverage:'unavailable' as const,
        items:page.map(row=>{
          let outcome:Outcome='unknown';
          if(row.source==='booking')outcome='booking_closed';
          else if(row.service==='consult'||row.service==='tow')outcome='not_applicable';
          else if(row.result==='solved'||row.result==='cause_found'||row.result==='not_found')outcome=row.result;
          return {source:row.source,id:row.id,service:row.service,finishedAt:new Date(row.finished_at).toISOString(),outcome};
        })};
    });
  }
  // Exact source/record scope is checked again, independent of any earlier list response.
  async detail(actor:AuthUser,input:unknown){
    this.assertOwner(actor);
    const parsed=detailRequest.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте запись обслуживания');
    const {vehicleId,source,id}=parsed.data;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const {owner}=await this.scope(q,actor,vehicleId);
      const common={vehicleId,source,id,installedPartsCoverage:'unavailable' as const,
        mileageCoverage:'unavailable' as const,documentsCoverage:'unavailable' as const};
      if(source==='booking'){
        const row=await q.one<{works:unknown;ready_at:Date|null;invoiced_at:Date|null;closed_at:Date}>(
          `select works,ready_at,invoiced_at,closed_at from service_bookings
          where id=$1 and vehicle_id=$2 and client_id=$3 and status='closed' and closed_at is not null`,[id,vehicleId,owner.id]);
        if(!row)throw notFound('Запись обслуживания не найдена');
        const ordered=!!row.ready_at&&!!row.invoiced_at&&
          +new Date(row.ready_at)<=+new Date(row.invoiced_at)&&+new Date(row.invoiced_at)<=+new Date(row.closed_at);
        const known=Array.isArray(row.works)?[...new Set(row.works.filter((v):v is string=>typeof v==='string'&&WORKS.includes(v)))]:[];
        const categories=ordered?known:[];
        return {...common,finishedAt:new Date(row.closed_at).toISOString(),outcome:'booking_closed' as const,
          recordedWorkCategories:categories,workEvidence:categories.length?'recorded_categories_in_closed_booking' as const:'unavailable' as const,
          categoriesMayBeIncomplete:true,billedMinutes:null};
      }
      const row=await q.one<{service:string;result:string|null;bill:unknown;amount_confirmed_at:Date|null;completed_at:Date}>(
        `select service,result,bill,amount_confirmed_at,completed_at from orders
        where id=$1 and vehicle_id=$2 and client_id=$3 and status='completed' and completed_at is not null`,[id,vehicleId,owner.id]);
      if(!row)throw notFound('Запись обслуживания не найдена');
      const repair=row.service!=='consult'&&row.service!=='tow';
      const bill=billEvidence.safeParse(row.bill);
      const confirmed=!!row.amount_confirmed_at&&+new Date(row.amount_confirmed_at)<=+new Date(row.completed_at);
      const outcome:Outcome=!repair?'not_applicable':row.result==='solved'||row.result==='cause_found'||row.result==='not_found'?row.result:'unknown';
      return {...common,finishedAt:new Date(row.completed_at).toISOString(),service:row.service,outcome,
        recordedWorkCategories:[],workEvidence:'unavailable' as const,categoriesMayBeIncomplete:true,
        billedMinutes:repair&&confirmed&&bill.success?bill.data.step*bill.data.units:null};
    });
  }
}
