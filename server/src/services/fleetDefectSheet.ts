import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { createDefectSheet, reviseDefectSheet, confirmDefectSheet, DefectSheetError,
  type DefectAccess, type DefectSheetRevision } from '../domain/fleetDefectSheet.ts';

const uuid = z.string().uuid().transform(v => v.toLowerCase());
const pageSize = 20;
type Command = { kind: 'create'; observation: unknown } |
  { kind: 'revise'; sheetId: string; expectedRevision: number; observation: unknown } |
  { kind: 'confirm'; sheetId: string; expectedRevision: number; note: unknown };
type SnapshotRow = { snapshot: DefectSheetRevision };
type ReplayRow = SnapshotRow & { request_hash: string };

function translate(error: unknown): never {
  if (error instanceof DefectSheetError) {
    if (error.code === 'forbidden') throw forbidden();
    if (error.code === 'invalid_time') throw bad(error.code, 'Проверьте время осмотра');
    throw conflict(error.code, 'Редакция или состояние ведомости изменились');
  }
  throw error;
}

// This is the legacy owner boundary only. It must not be used as organization
// membership authorization when #345 is enabled. No mechanic/driver/admin bypass.
export class FleetDefectSheetService {
  constructor(private readonly db: Db, private readonly now = () => new Date()) {}

  private async scope(q: Queryable, user: AuthUser, vehicleId: string,
                      write: boolean): Promise<DefectAccess> {
    if (user.owner_id || user.status !== 'active' || !user.roles.includes('client') ||
        user.roles.includes('driver')) throw forbidden();
    const ownerId = uuid.parse(user.id);
    // Match the fleet lock order (vehicle then user) and serialize all mutations
    // of this vehicle, including concurrent creation/retries.
    const car = await q.one<{ id: string }>(
      'select id from vehicles where id=$1 and owner_id=$2 for ' + (write ? 'update' : 'share'),
      [vehicleId, ownerId]);
    if (!car) throw notFound('ТС не найдено');
    const current = await q.one<{ roles: string[]; owner_id: string | null }>(
      "select roles,owner_id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null for share",
      [ownerId]);
    if (!current || current.owner_id || !current.roles.includes('client') ||
        current.roles.includes('driver')) throw forbidden();
    return { actorId: ownerId, ownerId, vehicleId, canEdit: true, canConfirm: true };
  }

  private async latest(q: Queryable, a: DefectAccess, sheetId: string) {
    const row = await q.one<SnapshotRow>(
      'select snapshot from fleet_defect_sheet_revisions where sheet_id=$1 and owner_id=$2 and vehicle_id=$3 order by revision desc limit 1',
      [sheetId, a.ownerId, a.vehicleId]);
    if (!row) throw notFound('Ведомость не найдена');
    return row.snapshot;
  }

  async mutate(user: AuthUser, rawVehicleId: string, rawRequestId: string, command: Command) {
    const vehicleId = uuid.parse(rawVehicleId);
    const requestId = uuid.parse(rawRequestId);
    const cmd = command.kind === 'create' ? command : { ...command, sheetId: uuid.parse(command.sheetId) };
    // Request keys are scoped to owner and vehicle, with exact serialized command
    // replay only. The client must retain its original request body until ACK.
    const hash = createHash('sha256').update(JSON.stringify(cmd)).digest('hex');
    return this.db.tx(async q => {
      const a = await this.scope(q, user, vehicleId, true);
      const replay = await q.one<ReplayRow>(
        'select snapshot,request_hash from fleet_defect_sheet_revisions where owner_id=$1 and vehicle_id=$2 and request_id=$3',
        [a.ownerId, a.vehicleId, requestId]);
      if (replay) {
        if (replay.request_hash !== hash) throw conflict('request_reused', 'Ключ запроса уже использован');
        return { item: replay.snapshot, replayed: true };
      }
      const at = this.now().toISOString();
      let item: DefectSheetRevision;
      try {
        if (cmd.kind === 'create') {
          item = createDefectSheet(randomUUID(), cmd.observation, a, at);
        } else {
          const previous = await this.latest(q, a, cmd.sheetId);
          item = cmd.kind === 'revise'
            ? reviseDefectSheet(previous, cmd.expectedRevision, cmd.observation, a, at)
            : confirmDefectSheet(previous, cmd.expectedRevision, cmd.note, a, at);
        }
      } catch (error) { translate(error); }
      // Order photo ACL is not a fleet photo ACL. Reject references until
      // the approved private inspection-photo storage/read policy exists.
      if (item.observation.defects.some(d => d.photoIds.length > 0))
        throw bad('defect_photos_unavailable', 'Прикрепление фото пока недоступно');
      if (cmd.kind === 'create') {
        await q.query('insert into fleet_defect_sheets(id,owner_id,vehicle_id,created_at) values($1,$2,$3,$4)',
          [item.sheetId, a.ownerId, a.vehicleId, at]);
      }
      await q.query(
        'insert into fleet_defect_sheet_revisions(sheet_id,owner_id,vehicle_id,revision,request_id,request_hash,snapshot,changed_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [item.sheetId, a.ownerId, a.vehicleId, item.revision, requestId, hash, item, at]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [a.actorId, 'fleet.defect_sheet.' + cmd.kind, item.sheetId,
          { vehicleId, revision: item.revision }]);
      return { item, replayed: false };
    });
  }

  async list(user: AuthUser, rawVehicleId: string, rawAfter?: string) {
    const vehicleId = uuid.parse(rawVehicleId);
    const after = rawAfter === undefined ? null : uuid.parse(rawAfter);
    return this.db.tx(async q => {
      const a = await this.scope(q, user, vehicleId, false);
      const rows = await q.query<{ id: string; revision: number; status: string; observed_at: string; changed_at: Date }>(
        `select s.id,r.revision,r.snapshot->>'status' as status,
                  r.snapshot->'observation'->>'observedAt' as observed_at,r.changed_at
           from fleet_defect_sheets s
           join lateral (select revision,snapshot,changed_at from fleet_defect_sheet_revisions
                         where sheet_id=s.id order by revision desc limit 1) r on true
          where s.owner_id=$1 and s.vehicle_id=$2 and ($3::uuid is null or s.id>$3::uuid)
          order by s.id limit $4`, [a.ownerId, a.vehicleId, after, pageSize + 1]);
      const items = rows.slice(0, pageSize);
      return { items, nextAfter: rows.length > pageSize ? items[items.length - 1].id : null };
    });
  }

  async history(user: AuthUser, rawVehicleId: string, rawSheetId: string, rawBefore?: number) {
    const vehicleId = uuid.parse(rawVehicleId);
    const sheetId = uuid.parse(rawSheetId);
    const before = rawBefore === undefined ? 10001 : z.number().int().min(1).max(10001).parse(rawBefore);
    return this.db.tx(async q => {
      const a = await this.scope(q, user, vehicleId, false);
      const latest = await this.latest(q, a, sheetId);
      const rows = await q.query<SnapshotRow>(
        'select snapshot from fleet_defect_sheet_revisions where sheet_id=$1 and owner_id=$2 and vehicle_id=$3 and revision<$4 order by revision desc limit $5',
        [sheetId, a.ownerId, a.vehicleId, before, pageSize + 1]);
      const items = rows.slice(0, pageSize).map(r => r.snapshot);
      return { latestRevision: latest.revision, items,
        nextBefore: rows.length > pageSize ? items[items.length - 1].revision : null };
    });
  }
}
