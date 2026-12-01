import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, notFound, conflict } from '../http/router.ts';
import type { DefectOrganizationAuthorizer, DefectOrganizationGrant,
  DefectOrganizationRequest } from './fleetOrganizationDefectRead.ts';
import type { DefectSheetRevision } from '../domain/fleetDefectSheet.ts';
import { projectDefectParts, type DefectPartSelection,
  type DefectPartReview, type DefectPartsScope } from '../domain/fleetDefectPartsProjection.ts';

const uuid = z.string().uuid().transform(v => v.toLowerCase());
const revision = z.number().int().min(1).max(10000);
const version = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
type Context = Readonly<DefectPartsScope & {
  organizationId: string; membershipId: string; vehicleScopeId: string;
}>;
type ReviewSnapshot = Readonly<{ version: string; reviews: readonly DefectPartReview[] }>;

// All providers MUST be transaction-local and follow the existing #345 lock
// order. authorize requires independent current planning authority and live
// session validation, not just the organizational defect read grant.
// reviews must verify immutable evidence, catalog applicability and current
// mechanic authority. No provider is implemented or enabled by default.
export interface DefectPartsReadPolicy {
  authorize(q: Queryable, scope: Context): Promise<boolean>;
  reviews(q: Queryable, scope: Context,
    selections: readonly DefectPartSelection[]): Promise<ReviewSnapshot>;
}
type Row = { revision: number; snapshot: DefectSheetRevision };

function requireGrant(request: DefectOrganizationRequest, grant: DefectOrganizationGrant) {
  if (grant.canReadDefectSheets !== true || grant.actorId !== request.actor.id ||
      grant.organizationId !== request.organizationId || grant.vehicleId !== request.vehicleId ||
      ![grant.legacyOwnerId, grant.membershipId, grant.vehicleScopeId].every(v =>
        uuid.safeParse(v).success && v === v.toLowerCase())) throw forbidden();
}
async function latest(q: Queryable, ctx: Context): Promise<DefectSheetRevision> {
  const row = await q.one<Row>(
    `select r.revision,r.snapshot from fleet_defect_sheets s
       join fleet_defect_sheet_revisions r on r.sheet_id=s.id
          and r.owner_id=s.owner_id and r.vehicle_id=s.vehicle_id
       where s.id=$1 and s.organization_id=$2 and s.vehicle_id=$3 and s.owner_id=$4
       order by r.revision desc limit 1`,
    [ctx.sheetId, ctx.organizationId, ctx.vehicleId, ctx.ownerId]);
  if (!row) throw notFound('Ведомость не найдена');
  if (row.revision !== ctx.revision || row.snapshot?.revision !== ctx.revision)
    throw conflict('revision_conflict', 'Откройте актуальную ведомость');
  if (row.snapshot.sheetId !== ctx.sheetId || row.snapshot.ownerId !== ctx.ownerId ||
      row.snapshot.vehicleId !== ctx.vehicleId) throw forbidden();
  return structuredClone(row.snapshot);
}
function exactReviewFingerprint(snapshot: ReviewSnapshot): string {
  const v = version.parse(snapshot.version);
  if (!Array.isArray(snapshot.reviews) || snapshot.reviews.length > 200)
    throw forbidden();
  // Sort by line ID, preserving exact evidence fields; false negatives are
  // preferable to releasing an inconsistent projection.
  const sorted = [...snapshot.reviews].sort((a,b) => a.lineId.localeCompare(b.lineId));
  return JSON.stringify([v, sorted]);
}

export class FleetDefectPartsRead {
  constructor(private readonly authorizer: DefectOrganizationAuthorizer,
    private readonly policy: DefectPartsReadPolicy) {}

  async read(raw: DefectOrganizationRequest, rawSheetId: string,
    expectedRevision: number, rawSelections: unknown) {
    if (raw.actor.status !== 'active') throw forbidden();
    const request = { ...raw, actor: { ...raw.actor, id: uuid.parse(raw.actor.id) },
      organizationId: uuid.parse(raw.organizationId), vehicleId: uuid.parse(raw.vehicleId) };
    const sheetId = uuid.parse(rawSheetId), expected = revision.parse(expectedRevision);
    return this.authorizer.withAccess(request, async (q, grant) => {
      requireGrant(request, grant);
      const ctx: Context = Object.freeze({ actorId: grant.actorId, ownerId: grant.legacyOwnerId,
        vehicleId: grant.vehicleId, organizationId: grant.organizationId,
        membershipId: grant.membershipId, vehicleScopeId: grant.vehicleScopeId,
        sheetId, revision: expected, canPlan: true });
      if (await this.policy.authorize(q, ctx) !== true) throw forbidden();
      const current = await latest(q, ctx);
      // Validate choices before any catalog/evidence provider sees them.
      const provisional = projectDefectParts(current, ctxScope(ctx), rawSelections, []);
      const selections = provisional.lines.map(({ component: _component, state: _state, ...item }) => item);
      const first = structuredClone(await this.policy.reviews(q, ctx, structuredClone(selections)));
      const result = projectDefectParts(current, ctxScope(ctx), selections, first.reviews);
      const fingerprint = exactReviewFingerprint(first);
      const second = structuredClone(await this.policy.reviews(q, ctx, structuredClone(selections)));
      projectDefectParts(current, ctxScope(ctx), selections, second.reviews);
      if (exactReviewFingerprint(second) !== fingerprint)
        throw conflict('review_changed', 'Подтверждения изменились');
      const final = await latest(q, ctx);
      if (JSON.stringify(final) !== JSON.stringify(current))
        throw conflict('revision_conflict', 'Откройте актуальную ведомость');
      requireGrant(request, grant);
      if (grant.membershipId !== ctx.membershipId || grant.vehicleScopeId !== ctx.vehicleScopeId ||
          grant.legacyOwnerId !== ctx.ownerId || await this.policy.authorize(q, ctx) !== true)
        throw forbidden();
      return result;
    });
  }
}
function ctxScope(c: Context): DefectPartsScope {
  return { actorId: c.actorId, ownerId: c.ownerId, vehicleId: c.vehicleId,
    sheetId: c.sheetId, revision: c.revision, canPlan: true };
}
