import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden } from '../http/router.ts';
import type { StoTimeActor } from './stoEmployeeWorkTimeStore.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const ms=z.number().int().min(0).max(8_640_000_000_000_000);
const scope={stationId:id,employeeId:id,proposalId:id,bookingId:id.nullable()};
const schema=z.discriminatedUnion('action',[
  z.object({...scope,action:z.literal('propose'),fromMs:ms,toMs:ms}).strict(),
  z.object({...scope,action:z.literal('accept')}).strict(),
  z.object({...scope,action:z.literal('revoke')}).strict(),
]);
export type GrantCommand=z.infer<typeof schema>;
export function parseGrantCommand(raw:unknown):GrantCommand {
  const r=schema.safeParse(raw);
  if(!r.success)throw bad('sto_grant_invalid');
  if(r.data.action==='propose' && r.data.fromMs>=r.data.toMs)throw bad('sto_grant_window');
  return r.data;
}
export interface StoGrantTargetAuthority {
  /** Canonical, consent-aware discovery/assignment proof. Must validate and
   * lock the exact actor, station, employee, booking and proposal window in
   * this transaction. No arbitrary account search, no unconditional grant.
   * Replays also require current authorization. */
  allowProposal(q:Queryable,actor:StoTimeActor,command:Extract<GrantCommand,{action:'propose'}>):Promise<boolean>;
}
type Proposal={
  id:string; station_id:string; employee_id:string; booking_id:string|null; owner_id:string;
  from_ms:string;to_ms:string;state:'pending'|'accepted'|'revoked';accepted_at_ms:string|null;
};
type Member={owner_id:string;from_ms:string;to_ms:string;accepted_at_ms:string;revoked_at_ms:string|null};
const maxWindowMs=366*86_400_000; // provisional resource/policy bound
const exact=(p:Proposal,c:GrantCommand,owner:string)=>p.station_id===c.stationId &&
  p.employee_id===c.employeeId && p.booking_id===c.bookingId && p.owner_id===owner;
const reply=(p:Proposal)=>({proposalId:p.id,state:p.state});
const nowSql=`select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms`;
async function dbNow(q:Queryable) {
  const row=await q.one<{ms:string}>(nowSql);
  const n=Number(row?.ms);
  if(!ms.safeParse(n).success)throw Error('invalid grant clock');
  return n;
}
async function membership(q:Queryable,c:GrantCommand,owner:string,at:number,from:number,to:number){
  const m=await q.one<Member>(`select owner_id,from_ms::text,to_ms::text,accepted_at_ms::text,
    revoked_at_ms::text from sto_employee_time_membership_grants
    where station_id=$1 and employee_id=$2 for share`,[c.stationId,c.employeeId]);
  if(!m || m.owner_id!==owner || m.revoked_at_ms!==null ||
     ![m.from_ms,m.to_ms,m.accepted_at_ms].every(v=>ms.safeParse(Number(v)).success) ||
     Math.max(Number(m.from_ms),Number(m.accepted_at_ms))>at || at>=Number(m.to_ms) ||
     from<Math.max(Number(m.from_ms),Number(m.accepted_at_ms)) || to>Number(m.to_ms))
    throw forbidden();
}
/** Server-only staged workflow. Target UUID selection must be provided by a
 * verified, consent-aware existing directory; no account search in this class.
 * The deployment must install the inactive ownership invalidation/immutability
 * constraints and review lock ordering and privileges before enabling it.
 */
export class StoEmployeeTimeGrantLifecycle {
  constructor(private db:Db,private target:StoGrantTargetAuthority){
    if(db.driver!=='pg' || typeof target?.allowProposal!=='function')throw Error('STO grants require PostgreSQL and verified target authority');
  }
  async execute(actor:StoTimeActor,raw:unknown){
    const c=parseGrantCommand(raw);
    if(!id.safeParse(actor?.user?.id).success || actor.user.status!=='active' ||
      !/^[0-9a-f]{64}$/.test(actor.sessionId))throw forbidden();
    return this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',
        ['sto-time:'+c.stationId+':'+c.employeeId]);
      const live=await q.one<{owner_id:string;owner_roles:string[];actor_roles:string[]}>(`select sc.owner_id,
        o.roles as owner_roles,a.roles as actor_roles from service_centers sc
        join users o on o.id=sc.owner_id join users a on a.id=$2
        join users e on e.id=$3 join sessions s on s.user_id=a.id and s.token_hash=$4
        where sc.id=$1 and s.expires_at>clock_timestamp()
        and o.status='active' and o.deleted_at is null and o.delete_requested_at is null and o.admin_preview_until is null
        and a.status='active' and a.deleted_at is null and a.delete_requested_at is null and a.admin_preview_until is null
        and ($5::boolean or (e.status='active' and e.deleted_at is null and e.delete_requested_at is null and e.admin_preview_until is null))
        for share of sc,o,a,e,s`,[c.stationId,actor.user.id,c.employeeId,actor.sessionId,c.action==='revoke']);
      if(!live || live.owner_id===c.employeeId)throw forbidden();
      const owner=live.owner_id;
      const isOwner=actor.user.id===owner && live.owner_roles.includes('service') &&
        live.actor_roles.includes('service') && actor.user.roles.includes('service');
      const isEmployee=actor.user.id===c.employeeId;
      if(c.action==='propose'?!isOwner:c.action==='accept'?!isEmployee||!live.owner_roles.includes('service'):!isOwner&&!isEmployee)
        throw forbidden();
      if(c.action==='propose' && await this.target.allowProposal(q,actor,c)!==true)throw forbidden();
      if(c.bookingId!==null && c.action!=='revoke'){
        const b=await q.one<{id:string}>(`select id from service_bookings where id=$1 and center_id=$2
          and status not in ('closed','cancelled','declined','invoiced','disputed','ready') for share`,[c.bookingId,c.stationId]);
        if(!b)throw forbidden();
      }
      const p=await q.one<Proposal>(`select id,station_id,employee_id,booking_id,owner_id,
        from_ms::text,to_ms::text,state,accepted_at_ms::text
        from sto_employee_time_grant_proposals where id=$1 for update`,[c.proposalId]);
      if(p && !exact(p,c,owner))throw forbidden();
      const at=await dbNow(q);
      const session=await q.one<{ok:boolean}>(`select exists(select 1 from sessions where token_hash=$1
        and user_id=$2 and expires_at>clock_timestamp()) as ok`,[actor.sessionId,actor.user.id]);
      if(session?.ok!==true)throw forbidden();
      if(c.action==='propose'){
        if(p){
          if(Number(p.from_ms)!==c.fromMs || Number(p.to_ms)!==c.toMs)throw conflict('sto_grant_retry_mismatch');
          return reply(p);
        }
        if(c.toMs<=at || c.toMs-c.fromMs>maxWindowMs || c.fromMs<at-300_000)
          throw bad('sto_grant_window');
        if(c.bookingId!==null)await membership(q,c,owner,at,c.fromMs,c.toMs);
        const row=await q.one<Proposal>(`insert into sto_employee_time_grant_proposals
          (id,station_id,employee_id,booking_id,owner_id,from_ms,to_ms,proposed_at_ms)
          values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning id,state`,
          [c.proposalId,c.stationId,c.employeeId,c.bookingId,owner,c.fromMs,c.toMs,at]);
        if(!row)throw conflict('sto_grant_already_proposed');
        return reply(row);
      }
      if(!p)throw forbidden();
      if(c.action==='accept'){
        if(p.state==='accepted')return reply(p);
        if(p.state!=='pending')throw conflict('sto_grant_terminal');
        const from=Number(p.from_ms),to=Number(p.to_ms);
        if(!ms.safeParse(from).success || !ms.safeParse(to).success || from>=to || at>=to)
          throw conflict('sto_grant_expired');
        if(c.bookingId!==null)await membership(q,c,owner,at,from,to);
        const params=[c.stationId,c.employeeId,owner,at,from,to];
        const inserted=c.bookingId===null
          ?await q.one(`insert into sto_employee_time_membership_grants
            (station_id,employee_id,owner_id,accepted_at_ms,from_ms,to_ms)
            values($1,$2,$3,$4,$5,$6) on conflict do nothing returning station_id`,params)
          :await q.one(`insert into sto_employee_time_booking_grants
            (station_id,employee_id,owner_id,accepted_at_ms,from_ms,to_ms,booking_id)
            values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning station_id`,[...params,c.bookingId]);
        if(!inserted)throw conflict('sto_grant_already_exists');
        const updated=await q.one<Proposal>(`update sto_employee_time_grant_proposals
          set state='accepted',accepted_at_ms=$2 where id=$1 and state='pending' returning id,state`,[p.id,at]);
        if(!updated)throw Error('grant decision lost');
        return reply(updated);
      }
      if(p.state==='revoked')return reply(p);
      if(c.bookingId===null){
        await q.query(`update sto_employee_time_membership_grants set revoked_at_ms=$3
          where station_id=$1 and employee_id=$2 and revoked_at_ms is null`,[c.stationId,c.employeeId,at]);
        await q.query(`update sto_employee_time_booking_grants set revoked_at_ms=$3
          where station_id=$1 and employee_id=$2 and revoked_at_ms is null`,[c.stationId,c.employeeId,at]);
        await q.query(`update sto_employee_time_grant_proposals set state='revoked',revoked_at_ms=$3,revoked_by=$4
          where station_id=$1 and employee_id=$2 and booking_id is not null and state<>'revoked'`,
          [c.stationId,c.employeeId,at,actor.user.id]);
      }else{
        await q.query(`update sto_employee_time_booking_grants set revoked_at_ms=$4
          where station_id=$1 and employee_id=$2 and booking_id=$3 and revoked_at_ms is null`,
          [c.stationId,c.employeeId,c.bookingId,at]);
      }
      const updated=await q.one<Proposal>(`update sto_employee_time_grant_proposals
        set state='revoked',revoked_at_ms=$2,revoked_by=$3 where id=$1 and state<>'revoked' returning id,state`,
        [p.id,at,actor.user.id]);
      if(!updated)throw Error('grant revocation lost');
      return reply(updated);
    });
  }
}
