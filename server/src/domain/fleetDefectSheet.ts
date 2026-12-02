import { z } from 'zod';

// Internal domain contract. Scope and permissions MUST come from a live,
// server-side fleet authorization check, never from the HTTP request body.
const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const instant = z.string().datetime({ offset: true });
const description = z.string().trim().min(1).max(2000);
const defectSchema = z.object({
  id,
  component: z.string().trim().min(1).max(160),
  description,
  recommendedWork: description.optional(),
  photoIds: z.array(id).max(10).default([]),
}).strict().superRefine((item, ctx) => {
  if (new Set(item.photoIds).size !== item.photoIds.length)
    ctx.addIssue({ code: 'custom', message: 'duplicate_photo', path: ['photoIds'] });
});
const observationSchema = z.object({
  observedAt: instant,
  odometerKm: z.number().int().min(0).max(100_000_000).optional(),
  // An explicit no-defects observation is not the same as an incomplete inspection.
  outcome: z.enum(['defects_recorded', 'no_defects_observed', 'incomplete']),
  defects: z.array(defectSchema).max(100),
  note: description.optional(),
}).strict().superRefine((value, ctx) => {
  if ((value.outcome === 'defects_recorded' && value.defects.length === 0) ||
      (value.outcome === 'no_defects_observed' && value.defects.length !== 0))
    ctx.addIssue({ code: 'custom', message: 'outcome_mismatch', path: ['defects'] });
  if (new Set(value.defects.map(d => d.id)).size !== value.defects.length)
    ctx.addIssue({ code: 'custom', message: 'duplicate_defect', path: ['defects'] });
});
export type DefectObservation = z.output<typeof observationSchema>;
export type DefectAccess = Readonly<{
  actorId: string; ownerId: string; vehicleId: string;
  canEdit: boolean; canConfirm: boolean;
}>;
export type DefectSheetRevision = Readonly<{
  sheetId: string; ownerId: string; vehicleId: string;
  revision: number; previousRevision: number | null;
  status: 'draft' | 'confirmed';
  observation: DefectObservation;
  observedBy: string; changedBy: string; changedAt: string;
  confirmation: Readonly<{ by: string; at: string; note: string }> | null;
}>;
export type DefectSheetFailure =
  'forbidden' | 'revision_conflict' | 'invalid_transition' | 'invalid_time' | 'revision_limit';
export class DefectSheetError extends Error {
  constructor(public readonly code: DefectSheetFailure) { super(code); }
}
const LIMIT = 10_000;
function authorize(access: DefectAccess, capability: 'canEdit' | 'canConfirm',
                   existing?: DefectSheetRevision) {
  id.parse(access.actorId); id.parse(access.ownerId); id.parse(access.vehicleId);
  if (access[capability] !== true ||
      (existing && (existing.ownerId !== access.ownerId || existing.vehicleId !== access.vehicleId)))
    throw new DefectSheetError('forbidden');
}
function clock(at: string, previous?: DefectSheetRevision): string {
  const ms = Date.parse(instant.parse(at));
  if (!Number.isFinite(ms) || (previous && ms < Date.parse(previous.changedAt)))
    throw new DefectSheetError('invalid_time');
  return new Date(ms).toISOString();
}
function parseObservation(raw: unknown, at: string): DefectObservation {
  const observation = observationSchema.parse(raw);
  if (Date.parse(observation.observedAt) > Date.parse(at))
    throw new DefectSheetError('invalid_time');
  return { ...observation, observedAt: new Date(observation.observedAt).toISOString() };
}
function next(previous: DefectSheetRevision, expectedRevision: number): number {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== previous.revision)
    throw new DefectSheetError('revision_conflict');
  if (previous.revision >= LIMIT) throw new DefectSheetError('revision_limit');
  return previous.revision + 1;
}

// Each command returns a new snapshot; callers append it transactionally.
// No order creation, charging, notification, or fitness decision occurs here.
export function createDefectSheet(sheetId: string, raw: unknown, access: DefectAccess,
                                  now: string): DefectSheetRevision {
  authorize(access, 'canEdit');
  const at = clock(now);
  return { sheetId: id.parse(sheetId), ownerId: access.ownerId, vehicleId: access.vehicleId,
    revision: 1, previousRevision: null, status: 'draft',
    observation: parseObservation(raw, at), observedBy: access.actorId,
    changedBy: access.actorId, changedAt: at, confirmation: null };
}
export function reviseDefectSheet(previous: DefectSheetRevision, expectedRevision: number,
                                  raw: unknown, access: DefectAccess, now: string): DefectSheetRevision {
  authorize(access, 'canEdit', previous);
  const revision = next(previous, expectedRevision);
  const at = clock(now, previous);
  // An amendment of a confirmed record becomes a NEW draft. The old
  // confirmation remains in the historical revision, never carries over.
  return { ...previous, revision, previousRevision: previous.revision, status: 'draft',
    observation: parseObservation(raw, at), observedBy: access.actorId,
    changedBy: access.actorId, changedAt: at, confirmation: null };
}
export function confirmDefectSheet(previous: DefectSheetRevision, expectedRevision: number,
                                   rawNote: unknown, access: DefectAccess, now: string): DefectSheetRevision {
  authorize(access, 'canConfirm', previous);
  const revision = next(previous, expectedRevision);
  if (previous.status !== 'draft' || previous.observation.outcome === 'incomplete')
    throw new DefectSheetError('invalid_transition');
  const at = clock(now, previous);
  const note = z.string().trim().min(1).max(2000).parse(rawNote);
  return { ...previous, revision, previousRevision: previous.revision, status: 'confirmed',
    observation: parseObservation(previous.observation, at),
    changedBy: access.actorId, changedAt: at,
    confirmation: { by: access.actorId, at, note } };
}
