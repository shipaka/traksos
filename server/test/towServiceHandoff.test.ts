import assert from 'node:assert/strict';
import test from 'node:test';
import { projectTowServiceHandoff, type TowServiceHandoffContext } from '../src/domain/towServiceHandoff.js';

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const time = (minute: string) => '2026-11-30T08:' + minute + ':00Z';
const row = {
  caseId: uuid(1), towOrderId: uuid(2), serviceOrderId: uuid(3), revision: 2,
  vehicleId: uuid(4), vehicleKind: 'semitrailer', faultCategory: 'pneumatic',
  deliveryPointId: uuid(5), updatedAt: time('05'),
  eta: { estimatedArrivalAt: time('30'), observedAt: time('04') }, receipt: null,
};
const ctx: TowServiceHandoffContext = {
  actorId: uuid(6), recipientId: uuid(6), recipientConfirmed: true,
  towCaseId: uuid(1), serviceCaseId: uuid(1), towOrderId: uuid(2), serviceOrderId: uuid(3),
  vehicleId: uuid(4), deliveryPointId: uuid(5), currentRevision: 2, now: time('10'),
  disclosure: { basisId: uuid(7), active: true, recipientId: uuid(6), caseId: uuid(1),
    towOrderId: uuid(2), serviceOrderId: uuid(3) },
};

test('tow handoff exposes only minimal structured data, ETA explicitly not guaranteed', () => {
  const result = projectTowServiceHandoff(row, ctx);
  assert.deepEqual(result, { ...row, eta: { ...row.eta, guaranteed: false } });
  assert.equal(result.receipt, null);
  assert.equal('basisId' in result, false);
  assert.equal('recipientId' in result, false);
});

test('tow handoff denies unknown recipient, inactive basis and unconfirmed recipient', () => {
  assert.throws(() => projectTowServiceHandoff(row, { ...ctx, actorId: uuid(9) }), /wrong_recipient/);
  assert.throws(() => projectTowServiceHandoff(row, { ...ctx, disclosure: { ...ctx.disclosure, recipientId: uuid(9) } }), /wrong_recipient/);
  assert.throws(() => projectTowServiceHandoff(row, { ...ctx, recipientConfirmed: false } as unknown as TowServiceHandoffContext));
  assert.throws(() => projectTowServiceHandoff(row, { ...ctx, disclosure: { ...ctx.disclosure, active: false } } as unknown as TowServiceHandoffContext));
});

test('tow handoff denies cross-case, vehicle, delivery and disclosure-scope substitution', () => {
  for (const input of [
    { ...row, caseId: uuid(9) }, { ...row, vehicleId: uuid(9) },
    { ...row, deliveryPointId: uuid(9) }, { ...row, serviceOrderId: row.towOrderId },
  ]) assert.throws(() => projectTowServiceHandoff(input, ctx), /scope_mismatch/);
  assert.throws(() => projectTowServiceHandoff(row, { ...ctx, serviceCaseId: uuid(9) }), /scope_mismatch/);
  assert.throws(() => projectTowServiceHandoff(row, { ...ctx, disclosure: { ...ctx.disclosure, towOrderId: uuid(9) } }), /scope_mismatch/);
});

test('tow handoff rejects old revisions and unexpected sensitive or action fields', () => {
  assert.throws(() => projectTowServiceHandoff({ ...row, revision: 1 }, ctx), /stale_revision/);
  for (const extra of [{ phone: 'example' }, { price: 1 }, { vin: 'example' },
    { documents: [] }, { repairCompleted: true }, { faultDescription: 'unreviewed' }]) {
    assert.throws(() => projectTowServiceHandoff({ ...row, ...extra }, ctx));
  }
  assert.throws(() => projectTowServiceHandoff({ ...row, eta: { ...row.eta, guaranteed: true } }, ctx));
});

test('tow handoff distinguishes actual receipt from ETA and does not mark repair completed', () => {
  const result = projectTowServiceHandoff({ ...row, receipt: { receivedAt: time('05') } }, ctx);
  assert.equal(result.eta, null);
  assert.deepEqual(result.receipt, { receivedAt: time('05') });
  assert.equal('repairCompleted' in result, false);
  assert.equal(projectTowServiceHandoff({ ...row, eta: null }, ctx).eta, null);
});

test('tow handoff rejects invalid time ordering and future observations or receipts', () => {
  assert.throws(() => projectTowServiceHandoff({ ...row, updatedAt: time('11') }, ctx), /invalid_time/);
  assert.throws(() => projectTowServiceHandoff({ ...row, eta: { ...row.eta, observedAt: time('06') } }, ctx), /invalid_eta/);
  assert.throws(() => projectTowServiceHandoff({ ...row, eta: { ...row.eta, estimatedArrivalAt: time('03') } }, ctx), /invalid_eta/);
  assert.throws(() => projectTowServiceHandoff({ ...row, receipt: { receivedAt: time('06') } }, ctx), /invalid_receipt/);
  assert.throws(() => projectTowServiceHandoff({ ...row, updatedAt: 'not-a-date' }, ctx));
});
