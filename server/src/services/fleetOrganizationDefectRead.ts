import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, notFound, type AuthUser } from '../http/router.ts';
import type { DefectSheetRevision } from '../domain/fleetDefectSheet.ts';

const uuid = z.string().uuid().transform(v => v.toLowerCase());
const PAGE = 20;
export type DefectOrganizationRequest = Readonly<{
  actor: AuthUser; organizationId: string; vehicleId: string;
}>;
export type DefectOrganizationGrant = Readonly<{
  actorId: string; organizationId: string; vehicleId: string;
  // Canonical owner bridge from a live organization/vehicle relationship.
  // Never the organization selected by the user or a legacy owner alone.
  legacyOwnerId: string; membershipId: string; vehicleScopeId: string;
  canReadDefectSheets: boolean;
}>;

// The future #345 adapter must hold the organization, current vehicle,
// accounts, membership and assignment locks throughout callback execution.
// The technical-vehicle read grant alone is NOT permission to read defects.
// No production adapter or implicit permission is provided in this module.
export interface DefectOrganizationAuthorizer {
  withAccess<T>(request: DefectOrganizationRequest,
    read: (q: Queryable, grant: DefectOrganizationGrant) => Promise<T>): Promise<T>;
}
function scope(request: DefectOrganizationRequest) {
  if (request.actor.status !== 'active') throw forbidden();
  return { ...request, actor: { ...request.actor, id: uuid.parse(request.actor.id) },
    organizationId: uuid.parse(request.organizationId), vehicleId: uuid.parse(request.vehicleId) };
}
function validate(request: DefectOrganizationRequest, grant: DefectOrganizationGrant) {
  if (grant.canReadDefectSheets !== true || grant.actorId !== request.actor.id ||
      grant.organizationId !== request.organizationId || grant.vehicleId !== request.vehicleId ||
      !uuid.safeParse(grant.legacyOwnerId).success || !uuid.safeParse(grant.membershipId).success ||
      !uuid.safeParse(grant.vehicleScopeId).success) throw forbidden();
}
type Summary = { id: string; revision: number; status: string; observed_at: string };
type Row = { snapshot: DefectSheetRevision };

// Candidate technical read projection. No file access, financial information,
// identity directory, write, confirmation, permission grant or legacy fallback.
export class FleetOrganizationDefectRead {
  constructor(private readonly authorizer: DefectOrganizationAuthorizer) {}

  async list(raw: DefectOrganizationRequest, rawAfter?: string) {
    const request = scope(raw);
    const after = rawAfter === undefined ? null : uuid.parse(rawAfter);
    return this.authorizer.withAccess(request, async (q, grant) => {
      validate(request, grant);
      const rows = await q.query<Summary>(
        `select s.id,r.revision,r.snapshot->>'status' as status,
                  r.snapshot->'observation'->>'observedAt' as observed_at
           from fleet_defect_sheets s
           join lateral (select revision,snapshot from fleet_defect_sheet_revisions
             where sheet_id=s.id order by revision desc limit 1) r on true
          where s.organization_id=$1 and s.vehicle_id=$2 and s.owner_id=$3
            and ($4::uuid is null or s.id>$4::uuid)
          order by s.id limit $5`,
        [grant.organizationId, grant.vehicleId, grant.legacyOwnerId, after, PAGE+1]);
      const items = rows.slice(0,PAGE);
      return { items, nextAfter: rows.length>PAGE ? items[items.length-1].id : null };
    });
  }

  // Recent observations, NOT a list of active or unresolved mechanical faults.
  // Choose the latest revision per sheet before ordering by inspection date.
  async recent(raw: DefectOrganizationRequest) {
    const request = scope(raw);
    return this.authorizer.withAccess(request, async (q, grant) => {
      validate(request, grant);
      const rows = await q.query<Row>(
        `select r.snapshot from fleet_defect_sheets s
          join lateral (select snapshot from fleet_defect_sheet_revisions
            where sheet_id=s.id order by revision desc limit 1) r on true
          where s.organization_id=$1 and s.vehicle_id=$2 and s.owner_id=$3
          order by (r.snapshot->'observation'->>'observedAt')::timestamptz desc,s.id
          limit 6`, [grant.organizationId, grant.vehicleId, grant.legacyOwnerId]);
      return { items:rows.slice(0,5).map(({snapshot:r})=>({
        sheetId:r.sheetId,revision:r.revision,status:r.status,
        observedAt:r.observation.observedAt,changedAt:r.changedAt,
        outcome:r.observation.outcome,defectCount:r.observation.defects.length,
      })), hasMore:rows.length>5 };
    });
  }

  async history(raw: DefectOrganizationRequest, rawSheetId: string, rawBefore?: number) {
    const request = scope(raw), sheetId = uuid.parse(rawSheetId);
    const before = rawBefore === undefined ? 10001 : z.number().int().min(1).max(10001).parse(rawBefore);
    return this.authorizer.withAccess(request, async (q, grant) => {
      validate(request, grant);
      const params = [sheetId, grant.organizationId, grant.vehicleId, grant.legacyOwnerId];
      const latest = await q.one<{ revision: number }>(
        `select r.revision from fleet_defect_sheets s join fleet_defect_sheet_revisions r on r.sheet_id=s.id
          where s.id=$1 and s.organization_id=$2 and s.vehicle_id=$3 and s.owner_id=$4
          order by r.revision desc limit 1`, params);
      if (!latest) throw notFound('Ведомость не найдена');
      const rows = await q.query<Row>(
        `select r.snapshot from fleet_defect_sheets s join fleet_defect_sheet_revisions r on r.sheet_id=s.id
          where s.id=$1 and s.organization_id=$2 and s.vehicle_id=$3 and s.owner_id=$4
            and r.revision<$5 order by r.revision desc limit $6`, [...params,before,PAGE+1]);
      const items = rows.slice(0,PAGE).map(({snapshot:r})=>({
        sheetId:r.sheetId, revision:r.revision, previousRevision:r.previousRevision,
        status:r.status, changedAt:r.changedAt, observedAt:r.observation.observedAt,
        odometerKm:r.observation.odometerKm, outcome:r.observation.outcome,
        defects:r.observation.defects.map(d=>({
          id:d.id, component:d.component, description:d.description,
          recommendedWork:d.recommendedWork, photoCount:d.photoIds.length,
        })),
        // Identity, raw image IDs, confirmation note and free observation
        // note require separate, approved disclosure rules.
        confirmedAt:r.confirmation?.at??null,
      }));
      return { latestRevision:latest.revision, items,
        nextBefore:rows.length>PAGE ? items[items.length-1].revision : null };
    });
  }
}
