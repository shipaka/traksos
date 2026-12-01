import type { Queryable } from '../db/index.ts';
import { rankCandidates, type Candidate, type DispatchOrder, type RankOptions, type Ranked } from '../domain/dispatch.ts';

type Order = DispatchOrder & { estimate: unknown };
type Metadata = { specialty: string; quoteId: string; tariffRevision: string; total: number };
type Classification = { kind: 'ordinary' | 'legacy' | 'invalid' } | { kind: 'specialty'; value: Metadata };
const keys = ['consultSpecialty','consultQuoteId','consultTariffRevision'] as const;
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const specialtyId = /^[a-z][a-z0-9_-]{0,63}$/;

export function classifyConsultDispatch(order: Pick<Order,'service'|'estimate'>): Classification {
  const e = order.estimate;
  const marked = record(e) && keys.some(k => Object.hasOwn(e,k));
  if (order.service !== 'consult') return { kind: marked ? 'invalid' : 'ordinary' };
  if (!record(e)) return { kind:'invalid' };
  if (!marked) return { kind:'legacy' };
  const specialty=e.consultSpecialty, quoteId=e.consultQuoteId, tariffRevision=e.consultTariffRevision, total=e.callOut;
  if (typeof specialty!=='string' || !specialtyId.test(specialty) ||
      typeof quoteId!=='string' || !uuid.test(quoteId) ||
      typeof tariffRevision!=='string' || !tariffRevision.trim() || tariffRevision.length>128 ||
      typeof total!=='number' || !Number.isInteger(total) || total<=0 || total>2_147_483_647 ||
      e.consult!==true || e.zoneId!=='phone' || e.hour!==null || e.km!==0 || e.roadKm!==0 ||
      e.road!==0 || e.base!==total || e.night!==false || e.group!==false) return { kind:'invalid' };
  return { kind:'specialty', value:{ specialty,quoteId,tariffRevision,total } };
}

/** Internal snapshot filter only. Preserve existing ranking, brand, schedule,
 * debt, priority and verification rules. The locked guard below is mandatory
 * before exposure and every invitation/offer/accept/choose mutation. */
export function rankConsultDispatch(order: Order, candidates: Candidate[], options: RankOptions): Ranked[] {
  const c=classifyConsultDispatch(order);
  if (c.kind==='invalid') return [];
  const eligible=c.kind==='specialty'
    ? candidates.filter(p=>p.kind==='master' && Array.isArray(p.specialties) && p.specialties.includes(c.value.specialty))
    : candidates;
  return rankCandidates(order,eligible,options);
}

type LockedOrder = {
  id:string; service:string; status:string; client_id:string; created_by:string;
  vehicle_id:string|null; performer_id:string|null; estimate:unknown; client_fee_pct:string|number;
  is_sos:boolean;
};
type QuoteLink = {
  id:string; order_id:string; client_id:string; actor_id:string; vehicle_id:string|null;
  specialty:string; tariff_revision:string; total:number; consumed_ms:string|null;
};
type Profile = { user_id:string; kind:string; specialties:string[] };
export type ConsultDispatchGate = 'ordinary'|'legacy'|'specialty_allowed'|'denied';

/** Call inside the same canonical mutation transaction, never as a standalone
 * permission check. Caller must already hold the existing performer profile
 * UPDATE lock where applicable and retain all normal eligibility, session,
 * reservation, payment and order-state guards. No external effects. */
export async function lockedConsultDispatchGate(q: Queryable, orderId:string, performerId:string):Promise<ConsultDispatchGate> {
  if (!uuid.test(orderId) || !uuid.test(performerId)) return 'denied';
  const p=await q.one<Profile>(
    'select user_id,kind,specialties from performer_profiles where user_id=$1 for share',[performerId]);
  const o=await q.one<LockedOrder>(
    'select id,service,status,client_id,created_by,vehicle_id,performer_id,estimate,client_fee_pct,is_sos from orders where id=$1 for update',[orderId]);
  if (!o || o.id!==orderId) return 'denied';
  const c=classifyConsultDispatch(o);
  if (c.kind==='invalid') return 'denied';
  // This schema must be installed before mounting the guard. Check the
  // canonical consumed-quote link even if estimate metadata was removed.
  const link=await q.one<QuoteLink>(
    'select id,order_id,client_id,actor_id,vehicle_id,specialty,tariff_revision,total,consumed_ms::text from consult_specialty_quotes where order_id=$1 for share',[orderId]);
  if(c.kind==='ordinary'||c.kind==='legacy') return link?'denied':c.kind;
  if(c.kind!=='specialty')return 'denied';
  const m=c.value;
  if (!link || link.order_id!==o.id || link.id!==m.quoteId || link.client_id!==o.client_id ||
      link.actor_id!==o.created_by || link.vehicle_id!==o.vehicle_id ||
      link.specialty!==m.specialty || link.tariff_revision!==m.tariffRevision || link.total!==m.total ||
      typeof link.consumed_ms!=='string' || !/^\d+$/.test(link.consumed_ms) ||
      o.status!=='searching' || o.performer_id!==null || o.is_sos!==false ||
      !(o.client_fee_pct===0 || (typeof o.client_fee_pct==='string' && /^0(?:\.0+)?$/.test(o.client_fee_pct))) ||
      !p || p.user_id!==performerId || p.kind!=='master' ||
      !Array.isArray(p.specialties) || !p.specialties.includes(m.specialty)) return 'denied';
  const user=await q.one<{id:string}>(
    "select id from users where id=$1 and status='active' and 'master'=any(roles) and roles <@ array['master','service']::text[] and admin_preview_until is null and delete_requested_at is null and deleted_at is null for share",[performerId]);
  return user?.id===performerId?'specialty_allowed':'denied';
}
