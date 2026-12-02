import type { Queryable } from '../db/index.ts';
import type { ExpenseFact, ExpenseCoverage } from '../domain/externalCostEvidence.ts';
import type { ExternalCostQuery, ExternalCostSnapshot, ExternalCostSource } from './externalCostAdminRead.ts';

const MAX_FACTS = 100000;
const MAX_DAYS = 366;
type SnapshotRow = {
  accountingKey: string; serviceKey: string; currency: string;
  minimumIncreaseMinor: number | null; increaseBps: number | null;
  baselineFacts: ExpenseFact[]; currentFacts: ExpenseFact[];
  baselineCoverage: ExpenseCoverage[]; currentCoverage: ExpenseCoverage[];
};

// Fixed SQL fragments; parameter numbers supplied only by the static query below.
// Aggregation is bounded before JSON construction; excess is detected, not truncated.
function facts(from: number, until: number) {
  return `(select coalesce(jsonb_agg(to_jsonb(f) order by f.day,f."operationKey"),'[]'::jsonb)
    from (select s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency,
      x.operation_key as "operationKey",x.source_ref as "sourceRef",
      to_char(x.accounting_day,'YYYY-MM-DD') as day,x.state,x.category,x.kind,
      x.amount_minor as "amountMinor"
      from external_expense_facts x
      where x.scope_id=s.id and x.accounting_day >= $${from}::date and x.accounting_day < $${until}::date
      order by x.accounting_day,x.operation_key limit ${MAX_FACTS + 1}) f)`;
}
function coverage(from: number, until: number) {
  return `(select coalesce(jsonb_agg(to_jsonb(c) order by c.day),'[]'::jsonb)
    from (select s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency,
      to_char(x.accounting_day,'YYYY-MM-DD') as day,x.complete,
      case when x.usage_unit is null then null else jsonb_build_object('unit',x.usage_unit,'count',x.usage_count) end as usage
      from external_expense_day_coverage x
      where x.scope_id=s.id and x.accounting_day >= $${from}::date and x.accounting_day < $${until}::date
      order by x.accounting_day limit ${MAX_DAYS + 1}) c)`;
}
const sql = `select s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency,
    s.minimum_increase_minor::float8 as "minimumIncreaseMinor",s.increase_bps::float8 as "increaseBps",
    ${facts(5,6)} as "baselineFacts",${coverage(5,6)} as "baselineCoverage",
    ${facts(7,8)} as "currentFacts",${coverage(7,8)} as "currentCoverage"
  from external_expense_scopes s
  join external_expense_read_grants g on g.scope_id=s.id and g.user_id=$1 and g.revoked_at is null
  join users u on u.id=g.user_id and u.status='active' and u.deleted_at is null
    and 'admin'=any(u.roles) and u.admin_preview_until is null
  where s.accounting_key=$2 and s.service_key=$3 and s.currency=$4 and s.enabled`;

/** The caller runs live admin validation and this query in the same transaction.
 * All financial data, scope grants and policy are read in one SQL snapshot.
 * This source never imports, writes, calls a provider, or claims empty coverage.
 */
export class ExternalCostPgSource implements ExternalCostSource {
  async readAuthorizedSnapshot(q: Queryable, actorId: string, input: ExternalCostQuery): Promise<ExternalCostSnapshot> {
    const row = await q.one<SnapshotRow>(sql, [
      actorId,input.accountingKey,input.serviceKey,input.currency,
      input.baselineStartDay,input.baselineEndDay,input.currentStartDay,input.currentEndDay,
    ]);
    if (!row) return {status:'denied'};
    if (!Array.isArray(row.baselineFacts) || !Array.isArray(row.currentFacts) ||
        !Array.isArray(row.baselineCoverage) || !Array.isArray(row.currentCoverage) ||
        row.baselineFacts.length > MAX_FACTS || row.currentFacts.length > MAX_FACTS ||
        row.baselineCoverage.length > MAX_DAYS || row.currentCoverage.length > MAX_DAYS) {
      return {status:'unavailable'};
    }
    const policy = row.minimumIncreaseMinor === null || row.increaseBps === null ? null : {
      minimumIncreaseMinor:row.minimumIncreaseMinor, increaseBps:row.increaseBps,
    };
    return {
      status:'ready',scope:{accountingKey:row.accountingKey,serviceKey:row.serviceKey,currency:row.currency},
      baseline:{facts:row.baselineFacts,coverage:row.baselineCoverage},
      current:{facts:row.currentFacts,coverage:row.currentCoverage},policy,
    };
  }
}
