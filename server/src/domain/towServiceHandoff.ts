import { z } from 'zod';

const id = z.string().uuid().transform(value => value.toLowerCase());
const revision = z.number().int().min(1).max(2147483647);
const timestamp = z.string().datetime({ offset: false });
const fault = z.enum(['mechanical', 'electrical', 'pneumatic', 'wheel', 'accident_damage', 'other', 'unknown']);
const vehicleKind = z.enum(['tractor', 'truck', 'trailer', 'semitrailer', 'other', 'unknown']);
const handoff = z.object({
  caseId: id, towOrderId: id, serviceOrderId: id, revision,
  vehicleId: id, vehicleKind, faultCategory: fault, deliveryPointId: id,
  updatedAt: timestamp,
  eta: z.object({ estimatedArrivalAt: timestamp, observedAt: timestamp }).strict().nullable(),
  receipt: z.object({ receivedAt: timestamp }).strict().nullable(),
}).strict();

// These facts must be resolved from canonical orders, authorization and consent/audit
// records in the same transaction. Never construct them from client request fields.
const contextSchema = z.object({
  actorId: id, recipientId: id, recipientConfirmed: z.literal(true),
  towCaseId: id, serviceCaseId: id, towOrderId: id, serviceOrderId: id,
  vehicleId: id, deliveryPointId: id, currentRevision: revision,
  disclosure: z.object({
    basisId: id, active: z.literal(true), recipientId: id, caseId: id,
    towOrderId: id, serviceOrderId: id,
  }).strict(),
  now: timestamp,
}).strict();

export type TowServiceHandoff = z.infer<typeof handoff>;
export type TowServiceHandoffContext = z.input<typeof contextSchema>;

/**
 * Minimal recipient-facing view, not an authorization service or an audit write.
 * No names, phones, prices, VIN, documents, GPS history or unreviewed free text.
 * The eventual service must resolve approved delivery/vehicle details separately
 * and verify access, revocation, provenance, revision and audit atomically.
 */
export function projectTowServiceHandoff(input: unknown, trustedContext: TowServiceHandoffContext) {
  const row = handoff.parse(input);
  const ctx = contextSchema.parse(trustedContext);
  if (ctx.actorId !== ctx.recipientId || ctx.disclosure.recipientId !== ctx.recipientId) {
    throw new Error('handoff_wrong_recipient');
  }
  if (row.towOrderId === row.serviceOrderId ||
      row.caseId !== ctx.towCaseId || row.caseId !== ctx.serviceCaseId ||
      row.caseId !== ctx.disclosure.caseId ||
      row.towOrderId !== ctx.towOrderId || row.serviceOrderId !== ctx.serviceOrderId ||
      row.towOrderId !== ctx.disclosure.towOrderId || row.serviceOrderId !== ctx.disclosure.serviceOrderId ||
      row.vehicleId !== ctx.vehicleId || row.deliveryPointId !== ctx.deliveryPointId) {
    throw new Error('handoff_scope_mismatch');
  }
  if (row.revision !== ctx.currentRevision) throw new Error('handoff_stale_revision');
  const now = Date.parse(ctx.now);
  const updated = Date.parse(row.updatedAt);
  if (!Number.isFinite(now) || !Number.isFinite(updated) || updated > now) {
    throw new Error('handoff_invalid_time');
  }
  if (row.eta) {
    const observed = Date.parse(row.eta.observedAt);
    const estimate = Date.parse(row.eta.estimatedArrivalAt);
    if (!Number.isFinite(observed) || !Number.isFinite(estimate) ||
        observed > updated || estimate < observed) throw new Error('handoff_invalid_eta');
  }
  if (row.receipt) {
    const received = Date.parse(row.receipt.receivedAt);
    if (!Number.isFinite(received) || received > updated) throw new Error('handoff_invalid_receipt');
  }
  return {
    caseId: row.caseId, towOrderId: row.towOrderId, serviceOrderId: row.serviceOrderId,
    revision: row.revision, vehicleId: row.vehicleId, vehicleKind: row.vehicleKind,
    faultCategory: row.faultCategory, deliveryPointId: row.deliveryPointId,
    updatedAt: row.updatedAt,
    // An estimate is never a receipt. Do not show a stale ETA after confirmed delivery.
    eta: row.receipt || !row.eta ? null : { ...row.eta, guaranteed: false as const },
    receipt: row.receipt ? { ...row.receipt } : null,
  };
}
