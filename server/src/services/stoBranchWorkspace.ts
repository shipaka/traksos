import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, HttpError } from '../http/router.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const operational = ['new', 'clarify', 'expected', 'arrived', 'diagnostics', 'in_work', 'waiting_part', 'agreeing', 'ready'] as const;
type OperationalStatus = typeof operational[number];

// Supplied only by server composition; not a new membership registry.
// The canonical authorizer must check active membership, branch-specific capability,
// verified legal identity and uninterrupted current legal/center ownership period,
// using this same transaction. An unknown period must return no grant.
export interface StoBranchGrant {
  actorId: string;
  organizationId: string;
  centerId: string;
  centerOwnerId: string;
  legalPeriodFrom: Date;
  validUntil: Date | null;
}
export interface StoBranchAuthority {
  grants(q: Queryable, actorId: string, organizationId: string, asOf: Date): Promise<readonly StoBranchGrant[]>;
}
const unavailable = () => new HttpError(503, 'sto_branch_unavailable', 'Данные филиалов недоступны');

export class StoBranchWorkspace {
  constructor(private readonly db: Db, private readonly authority: StoBranchAuthority) {}

  async read(actorId: string, organizationId: string, selectedCenterId?: string) {
    if (!UUID.test(actorId)) throw forbidden();
    if (!UUID.test(organizationId) || (selectedCenterId !== undefined && !UUID.test(selectedCenterId)))
      throw bad('validation', 'Выберите организацию и филиал');
    if (this.db.driver !== 'pg') throw unavailable();

    const snapshot = await this.db.tx(async q => {
      await q.query('set transaction isolation level repeatable read read only');
      const clock = await q.one<{ at: Date }>('select transaction_timestamp() as at');
      const asOf = clock?.at;
      if (!(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) throw unavailable();
      const actor = await q.one<{ status: string }>(`select status from users where id=$1\n        and deleted_at is null and delete_requested_at is null and admin_preview_until is null`, [actorId]);
      if (actor?.status !== 'active') throw forbidden();

      const grants = await this.authority.grants(q, actorId, organizationId, asOf);
      if (!Array.isArray(grants) || grants.length > 50) throw unavailable();
      const centers = new Set<string>();
      for (const grant of grants) {
        if (grant.actorId !== actorId || grant.organizationId !== organizationId ||
            !UUID.test(grant.centerId) || !UUID.test(grant.centerOwnerId) ||
            !(grant.legalPeriodFrom instanceof Date) || !Number.isFinite(grant.legalPeriodFrom.getTime()) ||
            grant.legalPeriodFrom > asOf || (grant.validUntil !== null &&
              (!(grant.validUntil instanceof Date) || !Number.isFinite(grant.validUntil.getTime()) || grant.validUntil <= asOf)) ||
            centers.has(grant.centerId)) throw unavailable();
        centers.add(grant.centerId);
      }
      if (!centers.size || (selectedCenterId !== undefined && !centers.has(selectedCenterId))) throw forbidden();

      // Recheck the authoritative binding against the canonical center; never infer
      // organizational membership from an INN, center name or matching owner alone.
      const grantFingerprint = this.fingerprint(grants);
      const branches: { centerId: string; name: string; address: string }[] = [];
      for (const grant of grants) {
        const center = await q.one<{ id: string; name: string; address: string }>(
          'select id,name,address from service_centers where id=$1 and owner_id=$2',
          [grant.centerId, grant.centerOwnerId]);
        if (!center || center.id !== grant.centerId) throw unavailable();
        branches.push({ centerId: center.id, name: center.name, address: center.address });
      }
      branches.sort((a,b) => a.centerId.localeCompare(b.centerId));
      if (selectedCenterId === undefined)
        return { grantFingerprint, result: { organizationId, asOf: asOf.toISOString(), branches, selected: null } };
      const grant = grants.find(g => g.centerId === selectedCenterId)!;
      const rows = await q.query<{ status: string; n: string }>(
        `select b.status,count(*)::text as n from service_bookings b
           join service_centers c on c.id=b.center_id
          where b.center_id=$1 and c.owner_id=$2
            and b.created_at >= $3 and b.created_at <= $4
            and b.status=any($5::text[])
          group by b.status`,
        [grant.centerId, grant.centerOwnerId, grant.legalPeriodFrom, asOf, [...operational]]);
      const counts = Object.fromEntries(operational.map(status => [status, 0])) as Record<OperationalStatus, number>;
      const seen = new Set<string>();
      for (const row of rows) {
        if (!Object.hasOwn(counts,row.status) || seen.has(row.status) || !/^\d+$/.test(row.n)) throw unavailable();
        const n = Number(row.n);
        if (!Number.isSafeInteger(n) || n < 0) throw unavailable();
        seen.add(row.status);
        counts[row.status as OperationalStatus] = n;
      }
      return { grantFingerprint, result: { organizationId, asOf: asOf.toISOString(), branches,
        selected: { centerId: grant.centerId, since: grant.legalPeriodFrom.toISOString(),
          coverage: 'current_legal_period_operational_only' as const, counts } } };
    });
    // Fresh transaction: the first snapshot cannot see a concurrent revocation.
    // Compare the entire authorized scope, not just the selected branch.
    await this.db.tx(async q => {
      await q.query('set transaction isolation level repeatable read read only');
      const clock = await q.one<{ at: Date }>('select transaction_timestamp() as at');
      const asOf = clock?.at;
      if (!(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) throw unavailable();
      const actor = await q.one<{status:string}>(`select status from users where id=$1
        and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actorId]);
      if (actor?.status !== 'active') throw forbidden();
      const current = await this.authority.grants(q,actorId,organizationId,asOf);
      if (!Array.isArray(current) || current.length > 50 ||
          current.some(g => g.validUntil !== null && (!(g.validUntil instanceof Date) || g.validUntil <= asOf)) ||
          this.fingerprint(current) !== snapshot.grantFingerprint) throw forbidden();
      for (const grant of current) {
        const binding = await q.one<{id:string}>('select id from service_centers where id=$1 and owner_id=$2',
          [grant.centerId,grant.centerOwnerId]);
        if (binding?.id !== grant.centerId) throw forbidden();
      }
    });
    return snapshot.result;
  }

  private fingerprint(grants:readonly StoBranchGrant[]) {
    return JSON.stringify(grants.map(g => [
      g.actorId,g.organizationId,g.centerId,g.centerOwnerId,
      g.legalPeriodFrom instanceof Date ? g.legalPeriodFrom.toISOString() : null,
      g.validUntil instanceof Date ? g.validUntil.toISOString() : g.validUntil,
    ]).sort((a,b)=>String(a[2]).localeCompare(String(b[2]))));
  }
}
