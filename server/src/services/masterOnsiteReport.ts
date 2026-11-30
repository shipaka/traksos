import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, HttpError } from '../http/router.ts';

export const onsitePhases=['diagnosis','repair','waiting_parts'] as const;
export type OnsitePhase=typeof onsitePhases[number];
export interface OnsiteCommand {
  requestId:string;
  assignmentEventId:string;
  phase:OnsitePhase;
  startMs:number;
  endMs:number;
}
export interface OnsiteInterval extends OnsiteCommand {
  id:string;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validMs=(n:unknown):n is number=>typeof n==='number' && Number.isSafeInteger(n) &&
  n>=Date.UTC(2015,0,1) && n<=8_640_000_000_000_000;
const day=86_400_000;
const maxPerAssignment=200;
const assignmentTypes=['accepted','offer_chosen','offer_autopicked'];
const resetTypes=['performer_dropped','retry','no_performer','cancelled'];

export function parseOnsiteCommand(raw:unknown):OnsiteCommand {
  if(!raw || typeof raw!=='object' || Array.isArray(raw))throw bad('bad_onsite_report');
  const v=raw as Record<string,unknown>;
  const keys=['requestId','assignmentEventId','phase','startMs','endMs'];
  if(Object.keys(v).length!==keys.length || keys.some(k=>!Object.hasOwn(v,k)) ||
     typeof v.requestId!=='string'||!uuid.test(v.requestId)||
     typeof v.assignmentEventId!=='string'||!/^[1-9][0-9]{0,18}$/.test(v.assignmentEventId)||
     typeof v.phase!=='string'||!onsitePhases.some(p=>p===v.phase)||
     !validMs(v.startMs)||!validMs(v.endMs)||v.endMs<=v.startMs||v.endMs-v.startMs>day)
    throw bad('bad_onsite_report','Укажите этап и завершённый интервал не более 24 часов');
  return {requestId:v.requestId.toLowerCase(),assignmentEventId:v.assignmentEventId,
    phase:v.phase as OnsitePhase,startMs:v.startMs,endMs:v.endMs};
}
interface OrderRow {
  status:string;
  acceptedMs:number|null;
  arrivalMs:number|null;
}
interface AnchorEvent {id:string;type:string;actorId:string|null;assignedId:string|null;atMs:number|null;}
interface Anchor {id:string;arrivalMs:number;}
export function resolveOnsiteAnchor(actorId:string,order:OrderRow,events:readonly AnchorEvent[]):Anchor|null {
  if(!validMs(order.acceptedMs)||!validMs(order.arrivalMs)||order.arrivalMs<order.acceptedMs)return null;
  let index=-1;
  for(let i=0;i<events.length;i++)if(assignmentTypes.includes(events[i].type))index=i;
  if(index<0)return null;
  const assignment=events[index], after=events.slice(index+1);
  if(assignment.assignedId!==actorId||!validMs(assignment.atMs)||assignment.atMs>order.arrivalMs)return null;
  const arrivals=after.filter(e=>e.type==='arrive');
  if(arrivals.length!==1||arrivals[0].actorId!==actorId||!validMs(arrivals[0].atMs)||
     arrivals[0].atMs<order.arrivalMs)return null;
  const arrivalIndex=after.indexOf(arrivals[0]);
  if(after.some((e,i)=>resetTypes.includes(e.type)&&(i<=arrivalIndex||e.type!=='cancelled')))return null;
  return {id:assignment.id,arrivalMs:order.arrivalMs};
}

// Exact replay before status/window checks: lost acknowledgement does not
// create a second observation. A changed request needs a new request ID.
export function decideOnsiteAppend(command:OnsiteCommand, existing:readonly OnsiteInterval[],
    bounds:{anchor:Anchor;status:string;nowMs:number}):OnsiteInterval|null {
  if(command.assignmentEventId!==bounds.anchor.id)throw conflict('onsite_assignment_changed');
  const prior=existing.find(r=>r.requestId===command.requestId);
  if(prior){
    if(prior.phase!==command.phase||prior.startMs!==command.startMs||prior.endMs!==command.endMs||
       prior.assignmentEventId!==command.assignmentEventId)throw conflict('onsite_request_reused');
    return prior;
  }
  if(!['arrived','working'].includes(bounds.status))throw conflict('onsite_order_not_active');
  if(!validMs(bounds.nowMs)||command.startMs<bounds.anchor.arrivalMs||command.endMs>bounds.nowMs)
    throw bad('onsite_interval_outside_visit','Интервал должен быть после прибытия и не позднее текущего времени');
  if(existing.length>=maxPerAssignment)throw conflict('onsite_report_limit');
  if(existing.some(r=>r.startMs<command.endMs&&command.startMs<r.endMs))
    throw conflict('onsite_interval_overlap','Интервал пересекается с ранее сохранённой записью');
  return null;
}

async function currentScope(q:Queryable,actorId:string,orderId:string,lock:boolean){
  if(!uuid.test(orderId))throw bad('bad_onsite_order');
  const live=await q.one(`select id from users where id=$1::uuid and status='active'
    and deleted_at is null and 'master'=any(roles) ${lock?'for share':''}`,[actorId]);
  if(!live)throw forbidden();
  const order=await q.one<OrderRow>(`select status,
    floor(extract(epoch from accepted_at)*1000)::float8 as "acceptedMs",
    floor(extract(epoch from arrived_at)*1000)::float8 as "arrivalMs"
    from orders where id=$1::uuid and performer_id=$2::uuid
      and service in ('electric','diag','air','autonomy','tyre','hydraulics') ${lock?'for update':''}`,
    [orderId,actorId]);
  if(!order)throw forbidden();
  const events=await q.query<AnchorEvent>(`select e.id::text as id,e.type,e.actor_id as "actorId",
    case when e.type='accepted' then e.actor_id else b.performer_id end as "assignedId",
    floor(extract(epoch from e.created_at)*1000)::float8 as "atMs"
    from order_events e left join bids b on b.order_id=e.order_id
      and b.id::text=(e.data->>'offerId') and e.type in ('offer_chosen','offer_autopicked')
    where e.order_id=$1::uuid and e.type in ('accepted','offer_chosen','offer_autopicked',
      'arrive','performer_dropped','retry','no_performer','cancelled')
    order by e.id limit 501`,[orderId]);
  if(events.length>500)throw conflict('onsite_history_limit');
  const anchor=resolveOnsiteAnchor(actorId,order,events);
  if(!anchor)throw conflict('onsite_arrival_unconfirmed');
  return {order,anchor};
}
const fields=`id::text as id,request_id as "requestId",assignment_event_id::text as "assignmentEventId",phase,
    floor(extract(epoch from start_at)*1000)::float8 as "startMs",
    floor(extract(epoch from end_at)*1000)::float8 as "endMs"`;
async function existingReports(q:Queryable,actorId:string,orderId:string,anchorId:string){
  const rows=await q.query<OnsiteInterval>(`select ${fields} from master_onsite_reports
    where order_id=$1::uuid and performer_id=$2::uuid and assignment_event_id=$3::bigint
    order by start_at,id limit 201`,[orderId,actorId,anchorId]);
  if(rows.length>maxPerAssignment)throw conflict('onsite_report_limit');
  return rows;
}

// Only the authenticated actor's current assignment; never accepts actor ID
// from request JSON. All writes serialize with existing order-row updates.
export async function appendOnsiteReport(db:Db,actorId:string,orderId:string,raw:unknown){
  const command=parseOnsiteCommand(raw);
  if(db.driver!=='pg')throw new HttpError(503,'onsite_unavailable');
  return db.tx(async q=>{
    const {order,anchor}=await currentScope(q,actorId,orderId,true);
    const existing=await existingReports(q,actorId,orderId,anchor.id);
    const clock=await q.one<{nowMs:number}>('select floor(extract(epoch from clock_timestamp())*1000)::float8 as "nowMs"');
    if(!clock)throw new Error('database clock unavailable');
    const replay=decideOnsiteAppend(command,existing,{anchor,status:order.status,nowMs:clock.nowMs});
    if(replay)return {report:replay,replayed:true,evidence:'master_report' as const};
    const report=await q.one<OnsiteInterval>(`insert into master_onsite_reports
      (order_id,performer_id,assignment_event_id,request_id,phase,start_at,end_at)
      values ($1,$2,$3,$4,$5,$6,$7) returning ${fields}`,
      [orderId,actorId,anchor.id,command.requestId,command.phase,new Date(command.startMs),new Date(command.endMs)]);
    if(!report)throw new Error('onsite insert did not return receipt');
    return {report,replayed:false,evidence:'master_report' as const};
  });
}
export async function listOnsiteReports(db:Db,actorId:string,orderId:string){
  if(db.driver!=='pg')throw new HttpError(503,'onsite_unavailable');
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read read only');
    const {order,anchor}=await currentScope(q,actorId,orderId,false);
    return {assignmentEventId:anchor.id,arrivalMs:anchor.arrivalMs,
      canAppend:['arrived','working'].includes(order.status),
      evidence:'master_report' as const,reports:await existingReports(q,actorId,orderId,anchor.id)};
  });
}
