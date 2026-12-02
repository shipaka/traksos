import type { Queryable } from '../db/index.ts';
import { forbidden, type AuthUser } from '../http/router.ts';
import { config } from '../config.ts';
import { sha256 } from '../util.ts';

export interface CounterpartyInvoiceGrantRequest {
  actorId: string;
  sessionHash: string;
  paymentId: string;
  orderId: string;
  scopeId: string;
  counterpartyId: string;
  snapshotDigest: string;
}
export interface CounterpartyInvoiceGrant extends CounterpartyInvoiceGrantRequest {
  // Durable, non-reused generation, independently advanced on any grant change.
  epoch: string;
}
export type CounterpartyInvoiceGrantReader = (q: Queryable, request: Readonly<CounterpartyInvoiceGrantRequest>) =>
  Promise<CounterpartyInvoiceGrant | null>;

/** Called under the same local transaction as the historical document read.
 * Existing user/session rows are locked in that order. No external I/O.
 * Permanent allowlisted staff only; no preview role or role-only fallback.
 */
export async function requireCounterpartyInvoiceSession(q: Queryable, actor: AuthUser, token: string): Promise<string> {
  if (actor.status !== 'active' || !actor.roles.includes('admin') ||
      typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw forbidden();
  const sessionHash = sha256(token);
  await requireCounterpartyInvoiceSessionHash(q, actor.id, sessionHash);
  return sessionHash;
}

/** Internal grant-recipient check. A hash is a lookup key, NOT authentication
 * of the command issuer. Independent approval is still mandatory. */
export async function requireCounterpartyInvoiceSessionHash(q: Queryable, actorId: string, sessionHash: string): Promise<void> {
  if (typeof sessionHash !== 'string' || !/^[a-f0-9]{64}$/.test(sessionHash)) throw forbidden();
  const user = await q.one<{phone:string; roles:string[]}>(
    "select phone,roles from users where id=$1 and status='active' and deleted_at is null"+
    " and 'admin'=any(roles) and admin_preview_until is null for share", [actorId]);
  if (!user || !Array.isArray(user.roles) || !user.roles.includes('admin') || user.roles.includes('moderator') ||
      config.adminPhones.length !== 1 || !config.adminPhones.includes(user.phone) ||
      (config.insurerPrimaryPhone && user.phone===config.insurerPrimaryPhone)) throw forbidden();
  const session = await q.one(
    'select 1 from sessions where user_id=$1 and token_hash=$2 and expires_at>clock_timestamp() for share',
    [actorId,sessionHash]);
  if (!session) throw forbidden();
}

/** The provider must read a canonical, locked exact document grant in q.
 * It must not infer authority from the request itself or do network I/O.
 * No raw grant or session hash may be returned in the review DTO.
 */
export async function requireCounterpartyInvoiceGrant(q: Queryable, reader: CounterpartyInvoiceGrantReader,
  request: CounterpartyInvoiceGrantRequest): Promise<string> {
  if (typeof reader !== 'function') throw forbidden();
  const expected = Object.freeze({...request});
  let grant: CounterpartyInvoiceGrant | null;
  try { grant=await reader(q,expected); } catch { throw forbidden(); }
  if (!grant || grant.actorId!==expected.actorId || grant.sessionHash!==expected.sessionHash ||
      grant.paymentId!==expected.paymentId || grant.orderId!==expected.orderId ||
      grant.scopeId!==expected.scopeId || grant.counterpartyId!==expected.counterpartyId ||
      grant.snapshotDigest!==expected.snapshotDigest || !/^[a-f0-9]{64}$/.test(expected.snapshotDigest) ||
      typeof grant.epoch!=='string' || !/^[1-9][0-9]{0,18}$/.test(grant.epoch) ||
      BigInt(grant.epoch)>9223372036854775807n) throw forbidden();
  return grant.epoch;
}
