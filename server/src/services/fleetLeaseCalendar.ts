import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {readFleetLeaseCalendarLabels,sameFleetLeaseCalendarLabels} from './fleetLeaseCalendarLabels.ts';
import {projectFleetLeaseDeadlines,type LeaseRevision,type LeaseDeadline} from '../domain/fleetLeaseDeadline.ts';

export interface LeaseCalendarSession {actorId:string;sessionHash:string}
export interface LeaseCalendarScope {organizationId:string;authorityEpoch:string;snapshotRevision:string}
export interface LeaseCalendarEvidence {
  scope:LeaseCalendarScope;coverage:'complete'|'partial';revisions:readonly LeaseRevision[];
}
export interface LeaseCalendarAuthority {
  // Trusted server-selected organization, irreversible authority epoch and
  // monotonic snapshot revision. Must verify every visible vehicle/contract.
  read(q:Queryable,caller:LeaseCalendarSession):Promise<LeaseCalendarEvidence|null>;
  // Recheck the exact selected scope and source revision, including revocations,
  // contract changes, vehicle access and current disclosure policy.
  stillCurrent(q:Queryable,caller:LeaseCalendarSession,scope:LeaseCalendarScope):Promise<boolean>;
}
export type LeaseCalendarItem={id:string;vehicle_id:string;kind:LeaseDeadline['kind'];
  day:string;status:LeaseDeadline['status'];source:'confirmed_contract';vehicle_label?:string|null};
export type LeaseCalendarResult=
  | {status:'unavailable';items:[];unknown:null;truncated:false}
  | {status:'complete';items:LeaseCalendarItem[];unknown:number;truncated:boolean};
const hidden=():LeaseCalendarResult=>({status:'unavailable',items:[],unknown:null,truncated:false});
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
function day(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1900-01-01'||v>'9999-12-30')return false;
  const ms=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
export const validLeaseCalendarRange=(from:unknown,to:unknown):from is string=>day(from)&&day(to)&&
  from<=to&&Date.parse(to)-Date.parse(from)<62*86400000;
function validScope(s:LeaseCalendarScope):boolean{
  return !!s&&id(s.organizationId)&&id(s.authorityEpoch)&&id(s.snapshotRevision);
}
export async function liveLeaseCalendarOwner(q:Queryable,c:LeaseCalendarSession):Promise<string|null>{
  const row=await q.one<{allowed:boolean;today:string}>(`
    select exists(select 1 from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.user_id=$2::uuid and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null
        and u.owner_id is null and u.roles @> array['client']::text[]
        and not (u.roles && array['driver','admin','moderator']::text[])) as allowed,
      to_char(clock_timestamp() at time zone 'Europe/Moscow','YYYY-MM-DD') as today
  `,[c.sessionHash,c.actorId]);
  return row?.allowed===true&&day(row.today)?row.today:null;
}
async function boundedRead(q:Queryable){
  await q.query('set transaction isolation level repeatable read read only');
  await q.query("set local statement_timeout = '3000ms'");
  await q.query("set local lock_timeout = '1000ms'");
}

/** Additive candidate for leaseDates on the existing customer calendar.
 * No HTTP input may select the actor, organization, policy or snapshot.
 * This owner-only pilot is not mounted. The final fresh transaction narrows,
 * but cannot eliminate, the race with revocation after HTTP delivery begins.
 */
export async function fleetLeaseCalendar(db:Db,caller:LeaseCalendarSession,
  from:string,to:string,authority:LeaseCalendarAuthority,includeLabels=false):Promise<LeaseCalendarResult>{
  if(db.driver!=='pg'||!caller||!uuid(caller.actorId)||
    typeof caller.sessionHash!=='string'||! /^[0-9a-f]{64}$/.test(caller.sessionHash)||
    !validLeaseCalendarRange(from,to))return hidden();
  const identity={...caller};
  try{
    const first=await db.tx(async q=>{
      await boundedRead(q);
      const today=await liveLeaseCalendarOwner(q,identity);
      if(!today)return null;
      const evidence=await authority.read(q,{...identity});
      if(!evidence||!validScope(evidence.scope))return null;
      const scope={...evidence.scope};
      const report=projectFleetLeaseDeadlines({organizationId:scope.organizationId,
        authorityEpoch:scope.authorityEpoch,coverage:evidence.coverage,from,to,asOf:today,
        revisions:evidence.revisions});
      if(report.status!=='complete'||report.items.some(x=>!uuid(x.vehicleId)))return null;
      if(await authority.stillCurrent(q,{...identity},{...scope})!==true)return null;
      const items=report.items.slice(0,500).map((x):LeaseCalendarItem=>({
        id:createHash('sha256').update(JSON.stringify(['lease_calendar_v1',scope.organizationId,
          scope.authorityEpoch,x.contractId])).digest('hex'),
        vehicle_id:x.vehicleId,kind:x.kind,day:x.day,status:x.status,source:'confirmed_contract'
      }));
      const labels=includeLabels?await readFleetLeaseCalendarLabels(q,identity.actorId,items.map(x=>x.vehicle_id)):null;
      if(includeLabels&&!labels)return null;
      if(labels)for(const item of items)item.vehicle_label=labels.get(item.vehicle_id)??null;
      if(labels&&await authority.stillCurrent(q,{...identity},{...scope})!==true)return null;
      return {scope,today,labels,result:{status:'complete' as const,items,
        unknown:report.unknown,truncated:report.items.length>500}};
    });
    if(!first)return hidden();
    const current=await db.tx(async q=>{
      await boundedRead(q);
      if(await liveLeaseCalendarOwner(q,identity)!==first.today)return false;
      if(await authority.stillCurrent(q,{...identity},{...first.scope})!==true)return false;
      if(first.labels){
        const latest=await readFleetLeaseCalendarLabels(q,identity.actorId,[...first.labels.keys()]);
        if(!latest||!sameFleetLeaseCalendarLabels(first.labels,latest))return false;
        if(await authority.stillCurrent(q,{...identity},{...first.scope})!==true)return false;
      }
      return await liveLeaseCalendarOwner(q,identity)===first.today;
    });
    return current?first.result:hidden();
  }catch{return hidden();}
}
