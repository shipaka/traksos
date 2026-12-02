import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import type { PendingTermsAuthority } from './consultSpecialtyPending.ts';
import type { Settings } from '../domain/defaults.ts';
import { issueConsultSpecialtyQuote, validateConsultSpecialtyConsent,
  type ConsultScope, type ConsultTariff, type ConsultQuote, type ConsultConsent } from '../domain/consultSpecialtyQuote.ts';

type Policy = { pricing: Settings['pricing']; tariff: ConsultTariff };
/** Must check live session, fleet/vehicle ACL and approved specialty tariff
 * using q, locking canonical authority and revision until transaction commit.
 * No network side effects; Db.tx may retry the whole transaction. */
export type ConsultQuotePolicy = (q: Queryable, scope: ConsultScope, specialty: string) => Promise<Policy | null>;
/** Must INSERT exactly the supplied new order ID inside q using the existing
 * order creation rules, including idempotency, fleet gates and pricing.
 * No dispatch, bank calls, notifications or other external effects. */
export type InsertConsultOrder = (q: Queryable, orderId: string, quote: ConsultQuote) => Promise<void>;
type QuoteRow = {
  id: string; client_id: string; actor_id: string; vehicle_id: string | null;
  specialty: string; tariff_revision: string; total: number;
  issued_ms: string; expires_ms: string; order_id: string | null;
  pending_ms: string | null; pending_terms_revision: string | null;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SPECIALTY = /^[a-z][a-z0-9_-]{0,63}$/;
const MAX_TTL = 300_000; // provisional candidate limit, not approved policy
const MAX_AMOUNT = 2_147_483_647; // existing integer money columns

function valid(scope: ConsultScope, specialty: string): boolean {
  return UUID.test(scope.clientId) && UUID.test(scope.actorId) &&
    (scope.vehicleId === null || UUID.test(scope.vehicleId)) && SPECIALTY.test(specialty);
}
async function clock(q: Queryable): Promise<number> {
  const row = await q.one<{ ms: string }>("select floor(extract(epoch from clock_timestamp())*1000)::text as ms");
  const now = Number(row?.ms);
  if (!row || typeof row.ms !== 'string' || !/^\d+$/.test(row.ms) || !Number.isSafeInteger(now))
    throw new Error('consult_quote_clock_invalid');
  return now;
}
function decode(row: QuoteRow): ConsultQuote {
  const scope = { clientId: row.client_id, actorId: row.actor_id, vehicleId: row.vehicle_id };
  const issuedAt = Number(row.issued_ms), expiresAt = Number(row.expires_ms);
  if (!UUID.test(row.id) || !valid(scope, row.specialty) ||
      !row.tariff_revision.trim() || row.tariff_revision.length > 128 ||
      !Number.isInteger(row.total) || row.total <= 0 || row.total > MAX_AMOUNT ||
      !/^\d+$/.test(row.issued_ms) || !/^\d+$/.test(row.expires_ms) ||
      !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= issuedAt || expiresAt - issuedAt > MAX_TTL)
    throw new Error('consult_quote_record_invalid');
  return { id: row.id, scope, specialty: row.specialty, tariffRevision: row.tariff_revision,
    total: row.total, issuedAt, expiresAt };
}
/** Required server-owned integration gate. authorize must lock the exact
 * complete terms through commit; verifyOrder must independently compare the
 * persisted canonical description, vehicle, payment method, offer revision,
 * consent audit and idempotency binding to those same terms. Both are local
 * transaction operations, not network calls or a boolean from the browser. */
export type ReservedConsultConsume = Readonly<{
  termsRevision:string;
  authorize:PendingTermsAuthority;
  verifyOrder:(q:Queryable,orderId:string,scope:ConsultScope,consent:ConsultConsent,termsRevision:string)=>Promise<boolean>;
}>;
function pendingAt(row:QuoteRow,quote:ConsultQuote,revision:string):number|null{
  if(row.pending_terms_revision!==revision||typeof row.pending_ms!=='string'||!/^[0-9]+$/.test(row.pending_ms))return null;
  const n=Number(row.pending_ms);
  return Number.isSafeInteger(n)&&n>=quote.issuedAt&&n<quote.expiresAt?n:null;
}
export type ConsumeResult = { status: 'created'; orderId: string } | { status: 'requote' | 'already_used' };

export class ConsultSpecialtyQuoteStore {
  constructor(private db: Db, private policy: ConsultQuotePolicy, private enabled = false) {}
  async issue(scope: ConsultScope, specialty: string, ttlMs: number): Promise<ConsultQuote | null> {
    if (!this.enabled || this.db.driver !== 'pg' || !valid(scope, specialty) ||
        !Number.isSafeInteger(ttlMs) || ttlMs <= 0 || ttlMs > MAX_TTL) return null;
    const stableScope = { ...scope };
    return this.db.tx(async q => {
      const policy = await this.policy(q, stableScope, specialty);
      if (!policy) return null;
      const quote = issueConsultSpecialtyQuote({ id: randomUUID(), scope: stableScope,
        specialty, ...policy, now: await clock(q), ttlMs });
      if (!quote || quote.total > MAX_AMOUNT || quote.tariffRevision.length > 128) return null;
      const inserted = await q.one<{ id: string }>(
        'insert into consult_specialty_quotes(id,client_id,actor_id,vehicle_id,specialty,tariff_revision,total,issued_ms,expires_ms) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id',
        [quote.id, stableScope.clientId, stableScope.actorId, stableScope.vehicleId, specialty,
          quote.tariffRevision, quote.total, quote.issuedAt, quote.expiresAt]);
      if (inserted?.id !== quote.id) throw new Error('consult_quote_insert_failed');
      return quote;
    });
  }

  async consume(scope: ConsultScope, consent: ConsultConsent, insertOrder: InsertConsultOrder, reservation?:ReservedConsultConsume): Promise<ConsumeResult> {
    if (!this.enabled || this.db.driver !== 'pg' || !consent || consent.accepted !== true ||
        !UUID.test(consent.quoteId) || !valid(scope, consent.specialty) ||
        !reservation||typeof reservation.termsRevision!=='string'||!reservation.termsRevision.trim()||reservation.termsRevision.length>128||
        typeof reservation.authorize!=='function'||typeof reservation.verifyOrder!=='function') return { status: 'requote' };
    const {termsRevision,authorize,verifyOrder}=reservation;
    const stableScope = { ...scope }, stableConsent = { ...consent };
    return this.db.tx<ConsumeResult>(async q => {
      // Scope in SQL prevents foreign quote IDs from disclosing existence or state.
      const row = await q.one<QuoteRow>(
        'select * from consult_specialty_quotes where id=$1 and client_id=$2 and actor_id=$3 and vehicle_id is not distinct from $4::uuid for update',
        [stableConsent.quoteId, stableScope.clientId, stableScope.actorId, stableScope.vehicleId]);
      if (!row) return { status: 'requote' };
      const quote = decode(row);
      if (quote.id !== stableConsent.quoteId || quote.scope.clientId !== stableScope.clientId ||
          quote.scope.actorId !== stableScope.actorId || quote.scope.vehicleId !== stableScope.vehicleId ||
          quote.specialty !== stableConsent.specialty) return { status: 'requote' };
      const policy = await this.policy(q, stableScope, quote.specialty);
      if (!policy) return { status: 'requote' };
      if (stableConsent.total !== quote.total || stableConsent.tariffRevision !== quote.tariffRevision)
        return { status: 'requote' };
      if (row.order_id !== null) return { status: 'already_used' }; // no order ID disclosed or resend
      const reservedAt=pendingAt(row,quote,termsRevision);
      if(reservedAt===null||await authorize(q,{...stableScope},{...stableConsent},termsRevision)!==true)
        return { status:'requote' };
      const now = await clock(q);
      if(now<reservedAt)return { status:'requote' };
      if (validateConsultSpecialtyConsent({ quote, consent: stableConsent, scope: stableScope, ...policy, now }) !== 'accepted')
        return { status: 'requote' };
      const orderId = randomUUID();
      await insertOrder(q, orderId, structuredClone(quote));
      const order = await q.one<{ id: string }>(
        "select id from orders where id=$1 and client_id=$2 and created_by=$3 and vehicle_id is not distinct from $4::uuid and service='consult' and client_fee_pct=0 and estimate->'callOut'=to_jsonb($5::integer) and estimate->'consult'='true'::jsonb for update",
        [orderId, stableScope.clientId, stableScope.actorId, stableScope.vehicleId, quote.total]);
      if (order?.id !== orderId) throw new Error('consult_quote_order_mismatch');
      if(await verifyOrder(q,orderId,{...stableScope},{...stableConsent},termsRevision)!==true)
        throw new Error('consult_reserved_order_terms_mismatch');
      const finalPolicy = await this.policy(q, stableScope, quote.specialty);
      if(await authorize(q,{...stableScope},{...stableConsent},termsRevision)!==true)
        throw new Error('consult_reserved_terms_changed');
      const consumedAt = await clock(q);
      // Any failure AFTER the order INSERT must throw, rolling back both writes.
      if (consumedAt < now || consumedAt >= quote.expiresAt) throw new Error('consult_quote_expired_during_insert');
      if (!finalPolicy || validateConsultSpecialtyConsent({ quote, consent: stableConsent, scope: stableScope, ...finalPolicy, now: consumedAt }) !== 'accepted')
        throw new Error('consult_quote_authority_changed_during_insert');
      const consumed = await q.one<{ id: string }>(
        'update consult_specialty_quotes set order_id=$2,consumed_ms=$3 where id=$1 and order_id is null and pending_ms=$4 and pending_terms_revision=$5 returning id',
        [quote.id, orderId, consumedAt,reservedAt,termsRevision]);
      if (consumed?.id !== quote.id) throw new Error('consult_quote_consume_failed');
      return { status: 'created', orderId };
    });
  }
}
