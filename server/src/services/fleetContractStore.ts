import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import type { FleetContractRevision } from '../domain/fleetContractPolicy.ts';
import type { FleetContractSource, ContractSourceResult } from './fleetContractRead.ts';

const id = z.string().uuid().transform(v => v.toLowerCase());
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const ms = Date.parse(v + 'T00:00:00Z');
  return !v.startsWith('0000') && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v;
});
const responsibility = z.enum(['lessor', 'lessee', 'shared', 'unknown']);
const payloadSchema = z.object({
  kind: z.enum(['rental', 'leasing']),
  state: z.enum(['confirmed', 'pending', 'withdrawn']),
  evidenceId: id.nullable(),
  lessorId: id,
  lesseeId: id,
  startsOn: date,
  endsBefore: date.nullable(),
  repair: responsibility,
  maintenance: responsibility,
}).strict().refine(p => p.lessorId !== p.lesseeId &&
  (p.endsBefore === null || p.endsBefore > p.startsOn) &&
  (p.state === 'pending' || p.evidenceId !== null));
export type FleetContractPayload = z.infer<typeof payloadSchema>;
const scopeSchema = z.object({ organizationId: id, vehicleId: id, contractId: id }).strict();
export type FleetContractKey = z.infer<typeof scopeSchema>;
const commandSchema = z.object({
  requestId: id, expectedVersion: z.number().int().min(0).max(1000),
  effectiveOn: date, payload: payloadSchema,
}).strict();
type Command = z.infer<typeof commandSchema>;

export interface FleetContractAuthorization {
  // Implement with verified current legal-entity epoch, vehicle membership and
  // document permission. Lock the relevant authorization rows in the provided
  // transaction. No implicit grant from legacy owner ID or supplied scope.
  authorizeAppend(q: Queryable, actor: AuthUser, key: FleetContractKey, command: Command): Promise<void>;
  // Complete is an explicit attestation of the canonical source's coverage,
  // not inferred from absence of rows. Return null if authorization uncertain.
  resolveRead(q: Queryable, input: { ownerId: string; vehicleId: string; asOf: string }):
    Promise<{ organizationId: string; complete: boolean } | null>;
}
type Stored = { contract_id: string; revision: number; request_id: string;
  actor_id: string; effective_on: string; payload: unknown };
type Decoded = Omit<Stored, 'payload'> & { payload: FleetContractPayload };
const matchesParty = (p: FleetContractPayload, org: string) => p.lessorId === org || p.lesseeId === org;

function decode(rows: Stored[], org: string, limit: number): Decoded[] {
  if (rows.length > limit) throw conflict('contract_history_limit');
  const latest = new Map<string, { revision: number; effective: string }>();
  return rows.map(row => {
    const p = payloadSchema.safeParse(row.payload);
    const prev = latest.get(row.contract_id);
    if (!id.safeParse(row.contract_id).success || !id.safeParse(row.request_id).success ||
        !id.safeParse(row.actor_id).success || !date.safeParse(row.effective_on).success ||
        !Number.isInteger(row.revision) || row.revision !== (prev?.revision ?? 0) + 1 ||
        row.revision > 1000 || (prev && row.effective_on < prev.effective) ||
        !p.success || !matchesParty(p.data, org)) throw conflict('contract_history_invalid');
    latest.set(row.contract_id, { revision: row.revision, effective: row.effective_on });
    return { ...row, payload: p.data };
  });
}
const columns = "contract_id,revision,request_id,actor_id,to_char(effective_on,'YYYY-MM-DD') as effective_on,payload";

export class FleetContractStore implements FleetContractSource {
  constructor(private readonly db: Db, private readonly acl?: FleetContractAuthorization) {}

  async append(actor: AuthUser, rawKey: unknown, rawCommand: unknown) {
    if (!this.acl || actor.status !== 'active' || !id.safeParse(actor.id).success ||
        this.db.driver !== 'pg') throw forbidden();
    const acl = this.acl;
    const k = scopeSchema.safeParse(rawKey), c = commandSchema.safeParse(rawCommand);
    if (!k.success || !c.success || !matchesParty(c.data.payload, k.data.organizationId))
      throw bad('invalid_contract_command');
    const key = k.data, cmd = c.data, args = [key.organizationId, key.vehicleId, key.contractId];
    return this.db.tx(async q => {
      // ACL/evidence revalidated even on exact retries. No approval is implied
      // by the client supplying state=confirmed or an evidence identifier.
      await acl.authorizeAppend(q, actor, key, cmd);
      if (cmd.expectedVersion === 0)
        await q.query(`insert into fleet_contract_streams(organization_id,vehicle_id,contract_id)
          values($1,$2,$3) on conflict do nothing`, args);
      const stream = await q.one('select contract_id from fleet_contract_streams where organization_id=$1 and vehicle_id=$2 and contract_id=$3 for update', args);
      if (!stream) throw notFound();
      const rows = decode(await q.query<Stored>(`select ${columns} from fleet_contract_revisions
        where organization_id=$1 and vehicle_id=$2 and contract_id=$3 order by revision limit 1001`, args),
        key.organizationId, 1000);
      if (rows.some(row => row.contract_id !== key.contractId)) throw conflict('contract_history_invalid');
      const existing = rows.find(row => row.request_id === cmd.requestId);
      if (existing) {
        if (existing.actor_id !== actor.id.toLowerCase() || existing.revision !== cmd.expectedVersion + 1 ||
            existing.effective_on !== cmd.effectiveOn ||
            JSON.stringify(existing.payload) !== JSON.stringify(cmd.payload))
          throw conflict('contract_request_id_reused');
        return { revision: existing.revision, replayed: true };
      }
      if (rows.length !== cmd.expectedVersion) throw conflict('contract_version_changed');
      if (rows.length >= 1000) throw conflict('contract_history_limit');
      const previous = rows[rows.length - 1];
      if (previous && cmd.effectiveOn < previous.effective_on) throw conflict('contract_effective_order');
      const revision = rows.length + 1;
      await q.query(`insert into fleet_contract_revisions
        (organization_id,vehicle_id,contract_id,revision,request_id,actor_id,effective_on,payload)
        values($1,$2,$3,$4,$5,$6,$7::date,$8::jsonb)`,
        [...args, revision, cmd.requestId, actor.id.toLowerCase(), cmd.effectiveOn, JSON.stringify(cmd.payload)]);
      return { revision, replayed: false };
    });
  }

  // Invoked only inside FleetContractRead's repeatable-read transaction.
  async read(q: Queryable, input: { ownerId: string; vehicleId: string; asOf: string }): Promise<ContractSourceResult> {
    if (!this.acl || this.db.driver !== 'pg' || !id.safeParse(input.ownerId).success ||
        !id.safeParse(input.vehicleId).success || !date.safeParse(input.asOf).success) return { kind: 'unavailable' };
    const grant = await this.acl.resolveRead(q, input);
    if (!grant || grant.complete !== true || !id.safeParse(grant.organizationId).success)
      return { kind: 'unavailable' };
    const organizationId = grant.organizationId.toLowerCase();
    // LEFT JOIN retains empty/corrupt streams, which cannot establish complete
    // history. A future amendment does not replace today's operative revision.
    const rows = await q.query<Stored>(`select s.contract_id,r.revision,r.request_id,r.actor_id,
      to_char(r.effective_on,'YYYY-MM-DD') as effective_on,r.payload
      from fleet_contract_streams s left join fleet_contract_revisions r
      on r.organization_id=s.organization_id and r.vehicle_id=s.vehicle_id and r.contract_id=s.contract_id
      where s.organization_id=$1 and s.vehicle_id=$2 order by s.contract_id,r.revision limit 10001`,
      [organizationId, input.vehicleId]);
    let history: Decoded[];
    try { history = decode(rows, organizationId, 10000); }
    catch (e) {
      // Only our local validation failures are translated. DB errors remain errors.
      if (e instanceof Error && 'status' in e && e.status === 409) return { kind: 'unavailable' };
      throw e;
    }
    const revisions: FleetContractRevision[] = history.filter(r => r.effective_on <= input.asOf).map(r => ({
      ...r.payload, organizationId, vehicleId: input.vehicleId, contractId: r.contract_id, revision: r.revision,
    }));
    return { kind: 'authorized', ownerId: input.ownerId, organizationId, vehicleId: input.vehicleId,
      complete: true, revisions };
  }
}
