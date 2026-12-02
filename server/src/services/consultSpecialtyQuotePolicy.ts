import type { Queryable } from '../db/index.ts';
import { defaultSettings, type Settings } from '../domain/defaults.ts';
import type { ConsultTariff, ConsultScope } from '../domain/consultSpecialtyQuote.ts';
import type { ConsultQuotePolicy } from './consultSpecialtyQuoteStore.ts';
import { config } from '../config.ts';

type UserRow = { id: string; roles: string[]; owner_id: string | null; fleet: unknown; phone: string };
type VehicleRow = { id: string; owner_id: string; driver_id: string | null };
type JsonRecord = Record<string, unknown>;
const record = (v: unknown): v is JsonRecord => v !== null && typeof v === 'object' && !Array.isArray(v);
const role = (u: UserRow, name: string) => Array.isArray(u.roles) && u.roles.length === 1 && u.roles[0] === name;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Historical receipt access deliberately ignores current purchasing permission.
 * Scope, session, role, owner and exact assigned vehicle remain mandatory. */
export async function lockedConsultScope(q:Queryable, sessionHash:string, scope:ConsultScope, forPurchase:boolean):Promise<boolean>{
    if (!/^[0-9a-f]{64}$/.test(sessionHash) || !uuid.test(scope.actorId) ||
        !uuid.test(scope.clientId) || (scope.vehicleId !== null && !uuid.test(scope.vehicleId))) return false;

    // Canonical identity rows locked in deterministic order.
    const ids = [...new Set([scope.actorId, scope.clientId])].sort();
    const users = await q.query<UserRow>(
      "select id,roles,owner_id,fleet,phone from users where id=any($1::uuid[]) and status='active' and admin_preview_until is null and delete_requested_at is null and deleted_at is null order by id for share",
      [ids]);
    const actor = users.find(u => u.id === scope.actorId);
    const owner = users.find(u => u.id === scope.clientId);
    if (!actor || !owner || users.length !== ids.length || !role(owner, 'client') || owner.owner_id !== null) return false;
    if (config.insurerPrimaryPhone && users.some(u => u.phone === config.insurerPrimaryPhone)) return false;

    const driver = actor.id !== owner.id;
    if (driver) {
      // Deliberately narrower candidate: require exact assigned vehicle, never
      // infer membership from a different vehicle in the fleet.
      if (!role(actor, 'driver') || actor.owner_id !== owner.id || !scope.vehicleId) return false;
      const fleet = owner.fleet;
      if (forPurchase && fleet != null && !record(fleet)) return false;
      const allow = record(fleet) ? fleet.allow : undefined;
      if (forPurchase && allow != null && (!record(allow) || (allow.consult !== undefined && allow.consult !== true))) return false;
    }
    const session = await q.one<{ ok: number }>(
      'select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',
      [sessionHash, actor.id]);
    if (session?.ok !== 1) return false;

    if (scope.vehicleId) {
      const vehicle = await q.one<VehicleRow>(
        'select id,owner_id,driver_id from vehicles where id=$1 and owner_id=$2 for share',
        [scope.vehicleId, owner.id]);
      if (!vehicle || vehicle.id !== scope.vehicleId || vehicle.owner_id !== owner.id ||
          (driver && vehicle.driver_id !== actor.id)) return false;
    }

    return true;
}

/** Must independently verify an approved, immutable specialty tariff revision,
 * using the SAME transaction and canonical pricing snapshot. Lock its authority
 * until commit. Never infer approval from a settings row or a client request. */
export type ApprovedConsultTariff = (q: Queryable, pricingSnapshot: Readonly<JsonRecord>, specialty: string) => Promise<ConsultTariff | null>;

/** Internal per-request policy; sessionHash comes from canonical authenticated
 * bearer handling, never from a public DTO. No spending authorization here. */
export function lockedConsultQuotePolicy(sessionHash: string, resolveApproved: ApprovedConsultTariff): ConsultQuotePolicy {
  return async (q, scope, specialty) => {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(specialty) || !await lockedConsultScope(q,sessionHash,scope,true)) return null;

    // Same lock key as SettingsService.set; also covers a missing settings row.
    await q.query('select pg_advisory_xact_lock(hashtext($1))', ['traksos-settings:pricing']);
    const stored = await q.one<{ value: unknown }>("select value from settings where key='pricing' for share");
    const raw = stored ? stored.value : {};
    if (!record(raw) || (raw.consult !== undefined && !record(raw.consult))) return null;
    const tariff = await resolveApproved(q, structuredClone(raw), specialty);
    if (!tariff || !tariff.enabled || !Object.hasOwn(tariff.specialties, specialty)) return null;
    const price = tariff.specialties[specialty];
    if (!Number.isInteger(price) || price <= 0 || price > 2_147_483_647) return null;
    // The existing consultation estimate replaces price; no invented default
    // specialty tariff. Same top-level merge semantics as SettingsService.
    const pricing = { ...structuredClone(defaultSettings.pricing), ...raw } as Settings['pricing'];
    const currentSession = await q.one<{ ok: number }>(
      'select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',
      [sessionHash, scope.actorId]);
    return currentSession?.ok === 1 ? { pricing, tariff: structuredClone(tariff) } : null;
  };
}
