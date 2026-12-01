import { z } from 'zod';
import type { DefectSheetRevision } from './fleetDefectSheet.js';

// Advisory projection only. The caller must supply a live, authoritative
// scope, the current canonical revision and independently verified reviews.
// Neither scope nor reviews may be decoded directly from an HTTP body.
const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const article = z.string().trim().min(1).max(160);
const selection = z.object({
  lineId: id, defectId: id, catalogPartId: id, article,
  quantity: z.number().int().min(1).max(10000),
}).strict();
const scope = z.object({
  actorId: id, ownerId: id, vehicleId: id, sheetId: id,
  revision: z.number().int().min(1).max(10000),
  canPlan: z.literal(true),
}).strict();
const review = selection.extend({
  ownerId: id, vehicleId: id, sheetId: id,
  revision: z.number().int().min(1).max(10000),
  compatibility: z.enum(['compatible', 'incompatible', 'unknown']),
  compatibilityEvidenceId: id,
  mechanicConfirmation: z.object({ actorId: id, evidenceId: id }).strict().nullable(),
}).strict();
export type DefectPartsScope = z.input<typeof scope>;
export type DefectPartSelection = z.output<typeof selection>;
export type DefectPartReview = z.output<typeof review>;
export type DefectPartState =
  'needs_compatibility' | 'incompatible' | 'needs_mechanic_confirmation' | 'confirmed_for_planning';
export type DefectPartLine = DefectPartSelection & {
  component: string; state: DefectPartState;
};

function fail(code: string): never { throw new Error(code); }
function unique<T>(items: readonly T[], key: (item: T) => string): Map<string, T> {
  const result = new Map<string, T>();
  for (const item of items) {
    const k = key(item);
    if (result.has(k)) fail('duplicate_line');
    result.set(k, item);
  }
  return result;
}

export function projectDefectParts(
  current: DefectSheetRevision,
  authorization: DefectPartsScope,
  rawSelections: unknown,
  authoritativeReviews: readonly DefectPartReview[],
): { sheetId: string; revision: number; lines: DefectPartLine[] } {
  const access = scope.parse(authorization);
  if (current.ownerId !== access.ownerId || current.vehicleId !== access.vehicleId ||
      current.sheetId !== access.sheetId) fail('forbidden');
  if (current.revision !== access.revision) fail('revision_conflict');
  if (current.status !== 'confirmed' || !current.confirmation ||
      current.observation.outcome === 'incomplete') fail('unconfirmed_sheet');
  const chosen = z.array(selection).max(200).parse(rawSelections);
  const byLine = unique(chosen, x => x.lineId);
  const defects = unique(current.observation.defects, x => x.id);
  const reviews = unique(z.array(review).max(200).parse(authoritativeReviews), x => x.lineId);
  for (const proof of reviews.values()) {
    if (proof.ownerId !== access.ownerId || proof.vehicleId !== access.vehicleId ||
        proof.sheetId !== access.sheetId || proof.revision !== access.revision)
      fail('review_scope_mismatch');
    const item = byLine.get(proof.lineId);
    if (!item || item.defectId !== proof.defectId ||
        item.catalogPartId !== proof.catalogPartId || item.article !== proof.article ||
        item.quantity !== proof.quantity) fail('review_selection_mismatch');
  }
  const lines = chosen.map((item): DefectPartLine => {
    const defect = defects.get(item.defectId);
    if (!defect) return fail('unknown_defect');
    const proof = reviews.get(item.lineId);
    let state: DefectPartState = 'needs_compatibility';
    if (proof?.compatibility === 'incompatible') state = 'incompatible';
    if (proof?.compatibility === 'compatible') {
      state = proof.mechanicConfirmation ? 'confirmed_for_planning' : 'needs_mechanic_confirmation';
    }
    return { ...item, component: defect.component, state };
  });
  return { sheetId: access.sheetId, revision: access.revision, lines };
}
