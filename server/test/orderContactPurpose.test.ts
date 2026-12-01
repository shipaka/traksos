import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveOrderContact, type ContactAssignment, type ContactAuthority, type ContactPurpose } from '../src/domain/orderContactPurpose.ts';

const now = 1000;
const scope = { orderId: 'order-1', clientId: 'owner-1', vehicleId: 'vehicle-1', scopeEpoch: 'epoch-1' };
function assignment(role: ContactAssignment['role'], purpose: ContactPurpose, contactId: string): ContactAssignment {
  return { ...scope, assignmentId: 'assignment-' + role, revision: 1, contactId, role,
    state: 'accepted', expiresAt: 2000, consent: { contactId, assignmentId: 'assignment-' + role,
      revision: 1, purpose, acceptedAt: 900, revoked: false } };
}
const driver = assignment('driver', 'arrival', 'driver-1');
const mechanic = assignment('mechanic', 'technical', 'mechanic-1');
const payer = assignment('payer', 'payment_notice', 'payer-1');
const authority: ContactAuthority = { ...scope, current: true, activeOrder: true, complete: true, checkedAt: now,
  eligible: [driver, mechanic, payer].map(({ contactId, role }) => ({ contactId, role })) };
const all = [driver, mechanic, payer];
const resolve = (purpose: ContactPurpose, rows: ContactAssignment[] = all, auth = authority) =>
  resolveOrderContact(scope, purpose, rows, auth, now);

test('route distinct purposes to exactly their accepted contacts without document or payment grants', () => {
  assert.equal(resolve('arrival')?.recipientId, driver.contactId);
  assert.equal(resolve('technical')?.recipientId, mechanic.contactId);
  assert.deepEqual(resolve('payment_notice'), { orderId: scope.orderId, recipientId: payer.contactId,
    purpose: 'payment_notice', assignmentId: payer.assignmentId, revision: 1,
    scopeEpoch: scope.scopeEpoch, channel: 'existing_masked_contact' });
});
test('never substitute another purpose when a contact is missing', () => {
  assert.equal(resolve('technical', [driver, payer]), null);
});
test('pending, expired, revoked or future consent cannot be used', () => {
  for (const row of [{ ...driver, state: 'pending' as const }, { ...driver, state: 'revoked' as const },
    { ...driver, expiresAt: now }, { ...driver, consent: null },
    { ...driver, consent: { ...driver.consent!, revoked: true } },
    { ...driver, consent: { ...driver.consent!, acceptedAt: now + 1 } }])
    assert.equal(resolve('arrival', [row]), null);
});
test('role consent cannot be repurposed or reused after revision changes', () => {
  assert.equal(resolve('arrival', [{ ...driver, revision: 2 }]), null);
  assert.equal(resolve('arrival', [{ ...driver, consent: { ...driver.consent!, purpose: 'technical' } }]), null);
  assert.equal(resolve('arrival', [{ ...driver, contactId: 'other' }]), null);
});
test('foreign order, vehicle, client or ownership epoch invalidates the snapshot', () => {
  for (const row of [{ ...driver, orderId: 'foreign' }, { ...driver, vehicleId: 'foreign' },
    { ...driver, clientId: 'foreign' }, { ...driver, scopeEpoch: 'epoch-0' }])
    assert.equal(resolve('arrival', [row]), null);
  assert.equal(resolve('arrival', all, { ...authority, scopeEpoch: 'epoch-2' }), null);
});
test('stale or incomplete canonical ACL and revoked membership fail closed', () => {
  for (const auth of [{ ...authority, current: false }, { ...authority, activeOrder: false },
    { ...authority, complete: false }, { ...authority, checkedAt: now - 1 },
    { ...authority, eligible: authority.eligible.filter(e => e.contactId !== driver.contactId) }])
    assert.equal(resolve('arrival', all, auth), null);
});
test('duplicate IDs, slots or eligibility are ambiguous, not fallback candidates', () => {
  assert.equal(resolve('arrival', [driver, driver]), null);
  assert.equal(resolve('arrival', [driver, { ...driver, assignmentId: 'other' }]), null);
  assert.equal(resolve('arrival', all, { ...authority, eligible: [...authority.eligible, authority.eligible[0]] }), null);
});
