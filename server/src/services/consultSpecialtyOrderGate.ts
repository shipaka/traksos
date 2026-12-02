import type { Queryable } from '../db/index.ts';
import { estimate, type Estimate } from '../domain/pricing.ts';
import type { ConsultQuote, ConsultScope } from '../domain/consultSpecialtyQuote.ts';
import type { ConsultQuotePolicy, InsertConsultOrder } from './consultSpecialtyQuoteStore.ts';

type FrozenEstimate = Estimate & { consultSpecialty: string; consultQuoteId: string; consultTariffRevision: string };
export type ConsultOrderTerms = Readonly<{
  estimate: FrozenEstimate; clientFeePct: 0; status: 'awaiting_owner' | 'searching'; ownerNote: string | null;
}>;
/** Must be the extracted canonical OrdersService insert, including payment
 * method policy, request key/hash, commission snapshot, and creation audit.
 * No external side effects. Searching does NOT grant permission to dispatch. */
export type CanonicalConsultInsert = (q: Queryable, orderId: string, quote: ConsultQuote, terms: ConsultOrderTerms) => Promise<void>;
/** Must hold the SAME transaction-level spending fence used by all canonical
 * writers affecting this driver's monthly total until commit. A private
 * advisory lock used only by this module is NOT sufficient. */
export type SharedFleetSpendFence = (q: Queryable, scope: ConsultScope) => Promise<boolean>;
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const limit = (v: unknown): number | null => {
  if (v == null) return null;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Error('consult_fleet_settings_invalid');
  return v;
};
const rubles = (kopecks: number) => (kopecks / 100).toLocaleString('ru-RU');

async function fleetNote(q: Queryable, quote: ConsultQuote, fence: SharedFleetSpendFence): Promise<string | null> {
  const { scope, total } = quote;
  if (scope.actorId === scope.clientId) return null;
  // Authority/assignment is separately locked by the policy adapter C.
  const owner = await q.one<{ fleet: unknown }>(
    "select fleet from users where id=$1 and status='active' and owner_id is null for share", [scope.clientId]);
  if (!owner) throw new Error('consult_fleet_owner_missing');
  const f = owner.fleet ?? {};
  if (!record(f) || (f.mode != null && f.mode !== 'limit' && f.mode !== 'approve') ||
      (f.allow != null && !record(f.allow))) throw new Error('consult_fleet_settings_invalid');
  const allowed = record(f.allow) ? f.allow.consult : undefined;
  if (allowed === false) throw new Error('consult_fleet_forbidden');
  if (allowed !== undefined && allowed !== true) throw new Error('consult_fleet_settings_invalid');
  const perOrder = limit(f.perOrder), perMonth = limit(f.perMonth);
  if (f.mode === 'approve') return 'всё через владельца';
  if (perOrder !== null && total > perOrder) return 'дороже лимита на заказ ' + rubles(perOrder) + ' ₽';
  if (perMonth !== null) {
    // Match OrdersService.monthSpent: all orders by driver, same excluded
    // statuses and Moscow calendar month. Cast before addition to avoid overflow.
    if (!await fence(q, scope)) throw new Error('consult_shared_spend_fence_missing');
    const spent = await q.one<{ s: string }>(
      "select coalesce(sum(coalesce(call_out_amount::bigint,(estimate->>'callOut')::bigint,0)+coalesce(work_amount::bigint,0)),0)::text as s from orders where created_by=$1 and status not in ('cancelled','no_performer','awaiting_owner') and created_at >= date_trunc('month',now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'",
      [scope.actorId]);
    if (!spent || typeof spent.s !== 'string' || !/^\d+$/.test(spent.s)) throw new Error('consult_fleet_spend_unknown');
    if (BigInt(spent.s) + BigInt(total) > BigInt(perMonth)) return 'сверх лимита на месяц ' + rubles(perMonth) + ' ₽';
  }
  return null;
}

/** Compose as InsertConsultOrder in B. This is intentionally not a new order
 * service; the existing canonical INSERT remains an injected integration gate. */
export function guardedConsultOrderInsert(policy: ConsultQuotePolicy, fence: SharedFleetSpendFence, write: CanonicalConsultInsert): InsertConsultOrder {
  return async (q, orderId, quote) => {
    const current = await policy(q, quote.scope, quote.specialty);
    if (!current || !current.tariff.enabled || current.tariff.revision !== quote.tariffRevision ||
        !Object.hasOwn(current.tariff.specialties, quote.specialty) ||
        current.tariff.specialties[quote.specialty] !== quote.total ||
        !Number.isInteger(quote.total) || quote.total <= 0 || quote.total > 2_147_483_647)
      throw new Error('consult_order_tariff_changed');
    const ownerNote = await fleetNote(q, quote, fence);
    const frozen: FrozenEstimate = {
      ...estimate({ ...current.pricing, consult: { ...current.pricing.consult, price: quote.total } },
        { service:'consult', tier:'eco', zoneId:'phone', night:false, group:false }),
      consultSpecialty:quote.specialty, consultQuoteId:quote.id, consultTariffRevision:quote.tariffRevision,
    };
    const terms: ConsultOrderTerms = { estimate:frozen, clientFeePct:0, status:ownerNote?'awaiting_owner':'searching', ownerNote };
    // Give the writer a detached copy; it cannot change the comparison target.
    await write(q, orderId, structuredClone(quote), structuredClone(terms));
    const exact = await q.one<{ id: string }>(
      "select id from orders where id=$1 and client_id=$2 and created_by=$3 and vehicle_id is not distinct from $4::uuid and service='consult' and is_sos=false and zone_id='phone' and night=false and group_trip=false and address is null and lat is null and lng is null and site is null and client_fee_pct=0 and estimate=$5::jsonb and status=$6 and owner_note is not distinct from $7::text and performer_id is null and dispatch_started_at is null and call_out_amount is null and work_amount is null and not exists(select 1 from payments p where p.order_id=orders.id) for update",
      [orderId, quote.scope.clientId, quote.scope.actorId, quote.scope.vehicleId, JSON.stringify(frozen), terms.status, ownerNote]);
    if (exact?.id !== orderId) throw new Error('consult_order_terms_mismatch');
  };
}
