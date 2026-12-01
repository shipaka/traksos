import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { createDefectSheet, reviseDefectSheet, confirmDefectSheet, DefectSheetError,
  type DefectAccess, type DefectSheetRevision } from '../domain/fleetDefectSheet.ts';

import { parseDefectPhoto, encryptDefectPhoto, decryptDefectPhoto, DEFECT_PHOTO_MAX_PER_SHEET,
  DEFECT_PHOTO_MAX_PER_OWNER, type EncryptedPhoto } from './fleetDefectPhotoCrypto.ts';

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
      "select roles,owner_id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share",
      [ownerId]);
    if (!current || current.owner_id || !current.roles.includes('client') ||
        current.roles.includes('driver')) throw forbidden();
    return { actorId: ownerId, ownerId, vehicleId, canEdit: true, canConfirm: true };
  }

  private async latest(q: Queryable, a: DefectAccess, sheetId: string) {
    const row = await q.one<SnapshotRow>(
      `select r.snapshot from fleet_defect_sheet_revisions r join fleet_defect_sheets s on s.id=r.sheet_id
        where r.sheet_id=$1 and r.owner_id=$2 and r.vehicle_id=$3 and s.organization_id is null
        order by r.revision desc limit 1`,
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
        `select r.snapshot,r.request_hash from fleet_defect_sheet_revisions r join fleet_defect_sheets s on s.id=r.sheet_id
          where r.owner_id=$1 and r.vehicle_id=$2 and r.request_id=$3 and s.organization_id is null`,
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
      const photoIds = [...new Set(item.observation.defects.flatMap(d => d.photoIds))];
      if (photoIds.length > DEFECT_PHOTO_MAX_PER_SHEET ||
          photoIds.some(id => !uuid.safeParse(id).success || id !== id.toLowerCase()))
        throw bad('invalid_photo_refs', 'Проверьте фотографии ведомости');
      // Uploads require an existing draft. No cross-sheet, cross-fleet or
      // caller-supplied photo IDs may enter a saved revision.
      if (photoIds.length > 0) {
        if (cmd.kind === 'create') throw bad('photo_before_sheet', 'Сначала сохраните черновик');
        const found = await q.query<{ id: string }>(
          'select id from fleet_defect_photos where sheet_id=$1 and owner_id=$2 and vehicle_id=$3 and id=any($4::uuid[])',
          [item.sheetId, a.ownerId, a.vehicleId, photoIds]);
        if (found.length !== photoIds.length)
          throw bad('invalid_photo_refs', 'Фотография не принадлежит ведомости');
      }
      if (cmd.kind === 'create') {
        await q.query('insert into fleet_defect_sheets(id,owner_id,vehicle_id,created_at) values($1,$2,$3,$4)',
          [item.sheetId, a.ownerId, a.vehicleId, at]);
      }
      await q.query(
        'insert into fleet_defect_sheet_revisions(sheet_id,owner_id,vehicle_id,revision,request_id,request_hash,snapshot,changed_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [item.sheetId, a.ownerId, a.vehicleId, item.revision, requestId, hash, item, at]);
      for (const photoId of photoIds) {
        await q.query('insert into fleet_defect_revision_photos(sheet_id,revision,photo_id) values($1,$2,$3)',
          [item.sheetId, item.revision, photoId]);
      }
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [a.actorId, 'fleet.defect_sheet.' + cmd.kind, item.sheetId,
          { vehicleId, revision: item.revision }]);
      return { item, replayed: false };
    });
  }

  async uploadPhoto(user: AuthUser, rawVehicleId: string, rawSheetId: string,
                    expectedRevision: number, dataUrl: string) {
    const vehicleId = uuid.parse(rawVehicleId), sheetId = uuid.parse(rawSheetId);
    const expected = z.number().int().min(1).max(10000).parse(expectedRevision);
    return this.db.tx(async q => {
      const a = await this.scope(q, user, vehicleId, true);
      const current = await this.latest(q, a, sheetId);
      if (current.revision !== expected || current.status !== 'draft')
        throw conflict('revision_conflict', 'Откройте актуальный черновик');
      const parsed = parseDefectPhoto(dataUrl);
      const duplicate = await q.one<{ id: string; mime: string; size_bytes: number }>(
        'select id,mime,size_bytes from fleet_defect_photos where sheet_id=$1 and owner_id=$2 and vehicle_id=$3 and sha256=$4',
        [sheetId, a.ownerId, a.vehicleId, parsed.sha256]);
      if (duplicate) return { ...duplicate, duplicate: true };
      const count = await q.one<{ n: number }>(
        'select count(*)::int as n from fleet_defect_photos where sheet_id=$1', [sheetId]);
      if ((count?.n ?? 0) >= DEFECT_PHOTO_MAX_PER_SHEET)
        throw conflict('photos_limit', 'Достигнут лимит фотографий ведомости');
      // An owner-level advisory lock serializes quota checks across vehicles;
      // vehicle/user lock order remains the same as all other sheet operations.
      await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',
        ['fleet-defect-photo-quota:' + a.ownerId]);
      const total = await q.one<{ n: number }>(
        'select count(*)::int as n from fleet_defect_photos where owner_id=$1', [a.ownerId]);
      if ((total?.n ?? 0) >= DEFECT_PHOTO_MAX_PER_OWNER)
        throw conflict('fleet_photos_limit', 'Достигнут лимит фотографий автопарка');
      const encrypted = encryptDefectPhoto({ id: randomUUID(), sheet_id: sheetId,
        owner_id: a.ownerId, vehicle_id: a.vehicleId }, parsed);
      await q.query(`insert into fleet_defect_photos(id,sheet_id,owner_id,vehicle_id,uploader_id,
        uploaded_revision,mime,size_bytes,sha256,iv,tag,ciphertext,created_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [encrypted.id, sheetId, a.ownerId, a.vehicleId, a.actorId, expected,
          encrypted.mime, encrypted.size_bytes, encrypted.sha256,
          encrypted.iv, encrypted.tag, encrypted.ciphertext, this.now().toISOString()]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [a.actorId, 'fleet.defect_sheet.photo_uploaded', sheetId,
          { vehicleId, revision: expected, photoId: encrypted.id }]);
      return { id: encrypted.id, mime: encrypted.mime, size_bytes: encrypted.size_bytes, duplicate: false };
    });
  }

  async listPhotos(user: AuthUser, rawVehicleId: string, rawSheetId: string) {
    const vehicleId = uuid.parse(rawVehicleId), sheetId = uuid.parse(rawSheetId);
    return this.db.tx(async q => {
      const a = await this.scope(q, user, vehicleId, false);
      const current = await this.latest(q, a, sheetId);
      const items = await q.query(
        `select p.id,p.mime,p.size_bytes,p.uploaded_revision,p.created_at,
          exists(select 1 from fleet_defect_revision_photos r
            where r.sheet_id=p.sheet_id and r.photo_id=p.id and r.revision=$4) as in_current_revision
          from fleet_defect_photos p where p.sheet_id=$1 and p.owner_id=$2 and p.vehicle_id=$3
          order by p.created_at,p.id limit $5`,
        [sheetId, a.ownerId, a.vehicleId, current.revision, DEFECT_PHOTO_MAX_PER_SHEET]);
      return { items, latestRevision: current.revision };
    });
  }

  async photoFile(user: AuthUser, rawVehicleId: string, rawSheetId: string, rawPhotoId: string) {
    const vehicleId = uuid.parse(rawVehicleId), sheetId = uuid.parse(rawSheetId), photoId = uuid.parse(rawPhotoId);
    return this.db.tx(async q => {
      const a = await this.scope(q, user, vehicleId, false);
      await this.latest(q, a, sheetId);
      const photo = await q.one<EncryptedPhoto>(
        'select id,sheet_id,owner_id,vehicle_id,mime,size_bytes,sha256,iv,tag,ciphertext from fleet_defect_photos where id=$1 and sheet_id=$2 and owner_id=$3 and vehicle_id=$4',
        [photoId, sheetId, a.ownerId, a.vehicleId]);
      if (!photo) throw notFound('Фотография не найдена');
      return decryptDefectPhoto(photo);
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
          where s.owner_id=$1 and s.vehicle_id=$2 and s.organization_id is null
            and ($3::uuid is null or s.id>$3::uuid)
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
