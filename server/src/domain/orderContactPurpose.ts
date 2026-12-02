/**
 * Internal policy only. Never deserialize these authority snapshots from clients.
 * An order contact does not acquire order, document or payment privileges.
 */
export type ContactRole = 'driver' | 'mechanic' | 'payer';
export type ContactPurpose = 'arrival' | 'technical' | 'payment_notice';
const roleFor: Record<ContactPurpose, ContactRole> = {
  arrival: 'driver', technical: 'mechanic', payment_notice: 'payer',
};

export interface OrderContactScope {
  orderId: string;
  clientId: string;
  vehicleId: string;
  /** Canonical membership/ownership epoch, changes on transfer or revocation. */
  scopeEpoch: string;
}
export interface ContactAssignment extends OrderContactScope {
  assignmentId: string;
  revision: number;
  contactId: string;
  role: ContactRole;
  state: 'pending' | 'accepted' | 'revoked';
  expiresAt: number;
  consent: {
    contactId: string;
    assignmentId: string;
    revision: number;
    purpose: ContactPurpose;
    acceptedAt: number;
    revoked: boolean;
  } | null;
}
export interface ContactAuthority extends OrderContactScope {
  current: boolean;
  activeOrder: boolean;
  /** A locked, complete snapshot from the current canonical ACL provider. */
  complete: boolean;
  checkedAt: number;
  eligible: readonly { contactId: string; role: ContactRole }[];
}
export interface ContactIntent {
  orderId: string;
  recipientId: string;
  purpose: ContactPurpose;
  assignmentId: string;
  revision: number;
  scopeEpoch: string;
  /** No direct phone lookup, private order payload, payment or document grant. */
  channel: 'existing_masked_contact';
}

const id = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(v);
const time = (v: number) => Number.isSafeInteger(v) && v >= 0;
const scopeValid = (s: OrderContactScope) =>
  id(s.orderId) && id(s.clientId) && id(s.vehicleId) && id(s.scopeEpoch);
const sameScope = (a: OrderContactScope, b: OrderContactScope) =>
  a.orderId === b.orderId && a.clientId === b.clientId &&
  a.vehicleId === b.vehicleId && a.scopeEpoch === b.scopeEpoch;
const validRole = (r: unknown): r is ContactRole =>
  r === 'driver' || r === 'mechanic' || r === 'payer';
const validPurpose = (p: unknown): p is ContactPurpose =>
  p === 'arrival' || p === 'technical' || p === 'payment_notice';

/**
 * Resolve exactly one eligible, consenting contact. No fallback to other
 * contacts, historical members, phone numbers or the creator of the order.
 * Caller must re-evaluate under the canonical scope lock at actual delivery.
 */
export function resolveOrderContact(
  scope: OrderContactScope,
  purpose: ContactPurpose,
  assignments: readonly ContactAssignment[],
  authority: ContactAuthority,
  now: number,
): ContactIntent | null {
  if (!scopeValid(scope) || !validPurpose(purpose) || !time(now) ||
      !sameScope(scope, authority) || authority.current !== true ||
      authority.complete !== true || authority.activeOrder !== true ||
      authority.checkedAt !== now || assignments.length > 100 ||
      authority.eligible.length > 100) return null;

  // Provider must supply current per-assignment revisions, not a history.
  const seen = new Set<string>();
  for (const a of assignments) {
    if (!sameScope(a, scope) || !id(a.assignmentId) || !id(a.contactId) ||
        !validRole(a.role) || !Number.isSafeInteger(a.revision) || a.revision < 1 ||
        !time(a.expiresAt) || seen.has(a.assignmentId) ||
        !['pending', 'accepted', 'revoked'].includes(a.state)) return null;
    seen.add(a.assignmentId);
  }
  for (const e of authority.eligible) {
    if (!id(e.contactId) || !validRole(e.role)) return null;
  }

  const role = roleFor[purpose];
  const candidates = assignments.filter(a => a.role === role && a.state !== 'revoked');
  // A single current slot per purpose is deliberately conservative.
  if (candidates.length !== 1) return null;
  const a = candidates[0];
  const c = a.consent;
  if (a.state !== 'accepted' || a.expiresAt <= now || !c ||
      c.revoked !== false || c.contactId !== a.contactId ||
      c.assignmentId !== a.assignmentId || c.revision !== a.revision ||
      c.purpose !== purpose || !time(c.acceptedAt) || c.acceptedAt > now ||
      authority.eligible.filter(e => e.contactId === a.contactId && e.role === role).length !== 1)
    return null;
  return { orderId: scope.orderId, recipientId: a.contactId, purpose,
    assignmentId: a.assignmentId, revision: a.revision, scopeEpoch: scope.scopeEpoch,
    channel: 'existing_masked_contact' };
}
