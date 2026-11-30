import type { Queryable } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { delayPhase, projectOrderDelay, type OrderDelayAdvisory } from '../domain/orderDelayEvidence.ts';
import { overdueOrderStage } from './orderSla.ts';
import { readWaveEvidence } from '../domain/dispatchDelayConstraint.ts';

export type CustomerDelayNotice = { trigger: 'performer_reported' | 'control_interval'; advisory: OrderDelayAdvisory } |
  { trigger: 'search_constraints'; advisory: OrderDelayAdvisory; validForMs: number };
type CurrentOrder = Parameters<typeof overdueOrderStage>[0] & { reported: boolean; wave: number; waveData: unknown; activeInvitations: boolean };
type ExpectedOrder = Pick<CurrentOrder, 'id' | 'status' | 'service' | 'performer_id' |
  'accepted_at' | 'en_route_at' | 'dispatch_started_at' | 'auction_until'> & { sos_dispatch_stage?: number };
const stamp = (value: string | Date | null) => value == null ? null : new Date(value).getTime();

// Same SQL snapshot for live customer ACL, active stage and current assignment's report.
// Called only for an already authorized order detail; never return any private row.
export async function readCustomerOrderDelay(db: Queryable, user: AuthUser,
  expected: ExpectedOrder, now: Date): Promise<CustomerDelayNotice | null> {
  const phase = delayPhase(expected.status, expected.service);
  if (!phase || !Number.isFinite(now.getTime())) return null;
  const row = await db.one<CurrentOrder>(
    `select o.id,o.number,o.service,o.status,o.is_sos,o.client_id,o.created_by,o.performer_id,
       o.created_at,o.dispatch_started_at,o.accepted_at,o.en_route_at,o.arrived_at,
       o.work_started_at,o.amount_proposed_at,o.auction_until,
       o.sos_dispatch_stage+1 as wave,
       (select e.data from order_events e where e.order_id=o.id and e.type='auction_started'
         and e.actor_id is null and e.id>coalesce((select max(b.id) from order_events b
           where b.order_id=o.id and b.type in ('retry','performer_dropped')),0)
         order by e.id desc limit 1) as "waveData",
       (exists(select 1 from order_dispatch d where d.order_id=o.id
         and d.status in ('queued','ringing','bidding')) or
        exists(select 1 from bids b where b.order_id=o.id and b.status='active')) as "activeInvitations",
       exists(select 1 from order_events e where e.order_id=o.id and e.type='late'
         and e.actor_id=o.performer_id and e.created_at>=o.accepted_at and e.created_at<=$3
         and e.id>coalesce((select max(b.id) from order_events b where b.order_id=o.id
           and b.type in ('accepted','offer_chosen','offer_autopicked','performer_dropped','retry')),0)
       ) as reported
     from orders o join users u on u.id=$2
     where o.id=$1 and u.status='active' and u.deleted_at is null and u.admin_preview_until is null
       and not ('admin'=any(u.roles) or 'moderator'=any(u.roles))
       and ((o.client_id=u.id and 'client'=any(u.roles) and not 'driver'=any(u.roles))
         or (o.created_by=u.id and 'driver'=any(u.roles) and not 'client'=any(u.roles)
           and u.owner_id=o.client_id and o.vehicle_id is not null
           and exists(select 1 from vehicles v where v.id=o.vehicle_id
             and v.owner_id=o.client_id and v.driver_id=u.id)))`,
    [expected.id,user.id,now]);
  if (!row || row.status !== expected.status || row.service !== expected.service ||
      row.performer_id !== expected.performer_id ||
      stamp(row.accepted_at) !== stamp(expected.accepted_at) ||
      stamp(row.en_route_at) !== stamp(expected.en_route_at) ||
      stamp(row.dispatch_started_at) !== stamp(expected.dispatch_started_at)) return null;
  // The latest current wave may explain an empty search before its deadline.
  // Never reuse earlier attempts, expired rounds or a round with live offers.
  const wave = phase === 'search' && row.is_sos && row.dispatch_started_at && row.auction_until &&
      stamp(row.auction_until) === stamp(expected.auction_until) && row.wave === Number(expected.sos_dispatch_stage ?? 0)+1
    ? readWaveEvidence(row.waveData, { orderId: row.id,
      attemptStartedAtMs: stamp(row.dispatch_started_at)!, nowMs: now.getTime(),
      untilMs: stamp(row.auction_until)!, wave: row.wave, activeInvitations: row.activeInvitations !== false })
    : null;
  if (wave) {
    const start = stamp(row.dispatch_started_at)!;
    const advisory = projectOrderDelay({ orderId: row.id, scope: row.id + ':search:' + start,
      status: row.status, service: row.service, scopeStartedAtMs: start, nowMs: now.getTime(),
      policy: { maxAgeMs: { dispatch_availability: wave.maxAgeMs, dispatch_distance: wave.maxAgeMs, verified_road_provider: 0 } },
      observations: wave.observations });
    if (advisory.state === 'confirmed') return { trigger: 'search_constraints', advisory, validForMs: wave.validForMs };
  }
  const reported = phase === 'arrival' && row.reported === true && !!row.performer_id;
  const overdue = overdueOrderStage(row, now);
  if (!reported && !overdue) return null;
  // The actual late event / existing SLA confirms waiting, not its cause.
  // Neither raw profile counts, a route ETA, nor free-text staff review is
  // a trusted causal observation. Keep all causes unknown until such a source exists.
  const scopeStart = phase === 'search' ? row.dispatch_started_at : row.accepted_at;
  const start = stamp(scopeStart);
  if (start === null || !Number.isFinite(start) || start > now.getTime()) return null;
  return { trigger: reported ? 'performer_reported' : 'control_interval',
    advisory: projectOrderDelay({ orderId: row.id, scope: row.id + ':' + phase + ':' + start,
      status: row.status, service: row.service, scopeStartedAtMs: start, nowMs: now.getTime(),
      policy: { maxAgeMs: { dispatch_availability: 0, dispatch_distance: 0, verified_road_provider: 0 } },
      observations: [] }) };
}
