import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {classifyFleetDueDate} from '../domain/fleetDueDate.ts';
import {taskCalendarAt} from '../domain/fleetTaskCalendar.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const revisionId=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>BigInt(v)<=9223372036854775807n);
type Scope={actor:AuthUser;organizationId:string;vehicleId:string};
type DataKind='maintenance'|'repairs';
export type MechanicServiceGrant=Readonly<{
  actorId:string;organizationId:string;vehicleId:string;legacyOwnerId:string;
  membershipId:string;assignmentId:string;canReadMaintenance:boolean;canReadRepairs:boolean;
  // Exact source IDs authorized for this organization AND ownership period.
  // Never populate by a blanket owner-account query or by request data.
  maintenanceRevisionIds:readonly string[];
  repairOrderIds:readonly string[];
  workshopBookingIds:readonly string[];
  // Both are verified organization settings, not browser defaults.
  timeZone:string|null;leadDays:number|null;
  // True if the source authorization enumeration itself was truncated.
  repairsTruncated:boolean;
}>;
export interface MechanicServiceAuthorizer{
  // Existing #345 guard, explicit section capability, verified legal binding,
  // source membership and ownership period MUST be checked under locks.
  // Run callback on the same transaction. No default implementation.
  withAccess<T>(scope:Scope,kind:DataKind,read:(q:Queryable,grant:MechanicServiceGrant)=>Promise<T>):Promise<T>;
}
function scope(actor:AuthUser,organizationId:string,vehicleId:string):Scope{
  if(actor.status!=='active'||actor.owner_id||actor.roles.length!==1||
    !['client','driver'].includes(actor.roles[0]))throw forbidden();
  return {actor:{...actor,id:uuid.parse(actor.id)},organizationId:uuid.parse(organizationId),vehicleId:uuid.parse(vehicleId)};
}
function validate(s:Scope,g:MechanicServiceGrant,kind:DataKind){
  if(g.actorId!==s.actor.id||g.organizationId!==s.organizationId||g.vehicleId!==s.vehicleId||
    !uuid.safeParse(g.legacyOwnerId).success||!uuid.safeParse(g.membershipId).success||
    !uuid.safeParse(g.assignmentId).success||
    (kind==='maintenance'?g.canReadMaintenance!==true:g.canReadRepairs!==true))throw forbidden();
}
type MaintenanceRow={id:string;kind:'maintenance'|'inspection';due_on:string|null;source:'owner_confirmed'};
type RepairRow={id:string;source:'roadside'|'workshop';status:string;created_at:Date|string;completed_at:Date|string|null;planned_on:string|null};
const roadsideActive=['accepted','en_route','arrived','working','awaiting_confirmation'];
const workshopActive=['expected','arrived','diagnostics','in_work','waiting_part','agreeing','ready','invoiced','disputed'];
export function repairPhase(source:RepairRow['source'],status:string){
  if(source==='roadside'){
    if(status==='completed')return 'closed' as const;
    if(status==='cancelled'||status==='no_performer')return 'not_completed' as const;
    if(roadsideActive.includes(status))return 'active' as const;
    if(status==='searching'||status==='awaiting_owner')return 'pending' as const;
  }else if(source==='workshop'){
    if(status==='closed')return 'closed' as const;
    if(status==='cancelled'||status==='declined')return 'not_completed' as const;
    if(workshopActive.includes(status))return 'active' as const;
    if(status==='new'||status==='clarify')return 'pending' as const;
  }
  return 'unknown' as const;
}
export class FleetMechanicServiceRead{
  constructor(private readonly acl:MechanicServiceAuthorizer,private readonly now=()=>new Date()){}
  async maintenance(actor:AuthUser,organizationId:string,vehicleId:string){
    const s=scope(actor,organizationId,vehicleId);
    return this.acl.withAccess(s,'maintenance',async(q,g)=>{
      validate(s,g,'maintenance');
      const allowed=z.array(revisionId).max(100).parse(g.maintenanceRevisionIds);
      if(!g.timeZone||g.leadDays===null||!Number.isInteger(g.leadDays)||g.leadDays<0||g.leadDays>366)
        throw bad('calendar_unavailable','Календарь организации не настроен');
      const calendar=taskCalendarAt(this.now(),g.timeZone);
      // Select current revision BEFORE disclosure: an unshared new revision
      // must not resurrect a previously shared, superseded date.
      const rows=await q.query<MaintenanceRow>(`
        with latest as (
          select distinct on (kind) id,kind,due_on,source
          from fleet_maintenance_date_revisions
          where owner_id=$1 and vehicle_id=$2 and invalidated_at is null
          order by kind,id desc
        )
        select id::text,kind,due_on::text,source from latest
        where id=any($3::bigint[])`,[g.legacyOwnerId,g.vehicleId,allowed]);
      const items=(['maintenance','inspection'] as const).map(kind=>{
        const row=rows.find(r=>r.kind===kind);
        if(!row)return {kind,state:'unavailable' as const};
        const due=classifyFleetDueDate({dueDate:row.due_on,source:row.source,
          today:calendar.today,leadDays:g.leadDays});
        return {kind,state:'available' as const,dueOn:row.due_on,...due};
      });
      return {...calendar,items};
    });
  }
  async repairs(actor:AuthUser,organizationId:string,vehicleId:string,filter:'all'|'active'='all'){
    const s=scope(actor,organizationId,vehicleId);
    if(filter!=='all'&&filter!=='active')throw bad('invalid_filter');
    return this.acl.withAccess(s,'repairs',async(q,g)=>{
      validate(s,g,'repairs');
      const orders=z.array(uuid).max(200).parse(g.repairOrderIds);
      const bookings=z.array(uuid).max(200).parse(g.workshopBookingIds);
      // Original order and STO booking records; no copied repair history.
      // Only actual repair/service records; no prices, notes, numbers,
      // contacts, chat, identity, photos, or caller-controlled query fields.
      const rows=await q.query<RepairRow>(`
        select id,'roadside'::text as source,status,created_at,completed_at,null::text as planned_on
          from orders where vehicle_id=$1 and client_id=$2 and service='repair' and id=any($3::uuid[])
        union all
        select id,'workshop'::text as source,status,created_at,closed_at as completed_at,when_day::text as planned_on
          from service_bookings where vehicle_id=$1 and client_id=$2 and id=any($4::uuid[])
        order by created_at desc,source,id`,[g.vehicleId,g.legacyOwnerId,orders,bookings]);
      const mapped=rows.map(r=>({key:r.source+':'+r.id,source:r.source,
        status:r.status,phase:repairPhase(r.source,r.status),createdAt:r.created_at,
        plannedOn:r.planned_on,closedAt:repairPhase(r.source,r.status)==='closed'?r.completed_at:null}));
      const items=filter==='active'?mapped.filter(r=>r.phase==='active'||r.phase==='pending'):mapped;
      return {items:items.slice(0,50),truncated:g.repairsTruncated!==false||items.length>50,
        scope:'explicitly_authorized_sources' as const};
    });
  }
}
