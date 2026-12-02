import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, notFound, conflict } from '../http/router.ts';
import type { DefectSheetRevision } from '../domain/fleetDefectSheet.ts';
import { projectUnresolvedDefects } from '../domain/fleetUnresolvedDefectProjection.ts';
import type { DefectOrganizationAuthorizer, DefectOrganizationRequest, DefectOrganizationGrant } from './fleetOrganizationDefectRead.ts';

const uuid = z.string().uuid().transform(v => v.toLowerCase());
const revisionSchema = z.number().int().min(1).max(10000);
const stampSchema = z.string().regex(/^[A-Za-z0-9_:-]{1,160}$/);
type SheetRow = { snapshot: DefectSheetRevision; revision: number; latest_revision: number };
type BoundScope = Readonly<{
  actorId: string; organizationId: string; vehicleId: string; ownerId: string;
  membershipId: string; vehicleScopeId: string; sheetId: string; revision: number;
}>;
const sourceSchema = z.object({
  scope: z.object({ actorId: uuid, organizationId: uuid, vehicleId: uuid, ownerId: uuid,
    membershipId: uuid, vehicleScopeId: uuid, sheetId: uuid, revision: revisionSchema }).strict(),
  allowed: z.literal(true), historyAllowed: z.boolean(),
  authorityStamp: stampSchema, sourceStamp: stampSchema,
  complete: z.boolean(), events: z.array(z.unknown()).max(2000),
}).strict();
// Contract only: the canonical source must bind the live session, independent
// follow-up permission, historical actor authority, evidence and completeness
// to the same transaction. Stamps must change on relevant revocation/change.
// No default or synthetic production source is provided.
export interface DefectFollowupSource {
  read(q: Queryable, scope: BoundScope): Promise<unknown>;
}
function binding(request: DefectOrganizationRequest, grant: DefectOrganizationGrant,
                 sheetId: string, revision: number): BoundScope {
  if (grant.canReadDefectSheets !== true || grant.actorId !== request.actor.id ||
      grant.organizationId !== request.organizationId || grant.vehicleId !== request.vehicleId ||
      ![grant.legacyOwnerId, grant.membershipId, grant.vehicleScopeId].every(v => uuid.safeParse(v).success))
    throw forbidden();
  return { actorId: grant.actorId, organizationId: grant.organizationId,
    vehicleId: grant.vehicleId, ownerId: grant.legacyOwnerId, membershipId: grant.membershipId,
    vehicleScopeId: grant.vehicleScopeId, sheetId, revision };
}
function equalScope(a: BoundScope, b: BoundScope) {
  return (Object.keys(a) as (keyof BoundScope)[]).every(k => a[k] === b[k]);
}
async function sheetRead(q: Queryable, s: BoundScope): Promise<SheetRow> {
  const row = await q.one<SheetRow>(
    `select r.snapshot,r.revision,
       (select max(h.revision) from fleet_defect_sheet_revisions h where h.sheet_id=s.id) as latest_revision
       from fleet_defect_sheets s join fleet_defect_sheet_revisions r on r.sheet_id=s.id
       where s.id=$1 and s.organization_id=$2 and s.vehicle_id=$3 and s.owner_id=$4
         and r.revision=$5 and r.vehicle_id=s.vehicle_id and r.owner_id=s.owner_id`,
    [s.sheetId,s.organizationId,s.vehicleId,s.ownerId,s.revision]);
  if (!row) throw notFound('Ведомость не найдена');
  const v = row.snapshot;
  if (row.revision !== s.revision || !revisionSchema.safeParse(row.latest_revision).success ||
      row.latest_revision < row.revision || v.sheetId !== s.sheetId || v.revision !== s.revision ||
      v.ownerId !== s.ownerId || v.vehicleId !== s.vehicleId || v.status !== 'confirmed')
    throw conflict('defect_revision_unavailable');
  return row;
}
async function sourceRead(q: Queryable, provider: DefectFollowupSource, s: BoundScope) {
  const parsed = sourceSchema.safeParse(await provider.read(q,s));
  if (!parsed.success || !equalScope(s,parsed.data.scope)) throw forbidden();
  return parsed.data;
}
export class FleetUnresolvedDefectRead {
  constructor(private readonly authorizer: DefectOrganizationAuthorizer,
    private readonly source: DefectFollowupSource, private readonly clock = () => new Date()) {}
  async read(raw: DefectOrganizationRequest, rawSheetId: string, rawRevision: number) {
    if (raw.actor.status !== 'active') throw forbidden();
    const request = { ...raw, actor: { ...raw.actor, id: uuid.parse(raw.actor.id) },
      organizationId: uuid.parse(raw.organizationId), vehicleId: uuid.parse(raw.vehicleId) };
    const sheetId = uuid.parse(rawSheetId), revision = revisionSchema.parse(rawRevision);
    return this.authorizer.withAccess(request, async (q,grant) => {
      const s = binding(request,grant,sheetId,revision);
      const initial = await sheetRead(q,s), initialDigest = JSON.stringify(initial);
      const first = await sourceRead(q,this.source,s);
      if (initial.latest_revision !== revision && !first.historyAllowed) throw forbidden();
      const sourceDigest = JSON.stringify(first);
      const now = this.clock().toISOString();
      const rows = projectUnresolvedDefects({ access: { organizationId:s.organizationId,
        vehicleId:s.vehicleId, ownerId:s.ownerId, canRead:true }, sheet:initial.snapshot,
        history: { complete:first.complete, events:first.events }, now });
      // Re-read evidence/policy and the exact head; deny changed bindings
      // rather than return stale scope or silently pick another revision.
      const last = await sourceRead(q,this.source,s);
      const final = await sheetRead(q,s);
      if (!equalScope(s,binding(request,grant,sheetId,revision)) ||
          JSON.stringify(last) !== sourceDigest || JSON.stringify(final) !== initialDigest)
        throw conflict('defect_read_changed');
      // Technical DTO deliberately omits actor, assignee, reviewer and proof IDs,
      // free-text follow-up reasons, raw photos and internal source stamps.
      return { sheetId, revision, latestRevision:initial.latest_revision,
        historical:initial.latest_revision !== revision, scope:'single_confirmed_revision' as const,
        historyComplete:first.complete, asOf:now,
        items:rows.map(r=>({ defectId:r.defectId, component:r.component,
          description:r.description, status:r.status, dueAt:r.dueAt,
          responsibleAssigned:r.responsibleId !== null,
          closureEvidencePresent:r.closureEvidenceId !== null,
          eventCount:r.history.length })) };
    });
  }
}
