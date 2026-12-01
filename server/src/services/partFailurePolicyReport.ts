import type { AuthUser } from '../http/router.ts';
import { forbidden } from '../http/router.ts';
import { partFailureCohort, type FailureCohortPolicy } from '../domain/partFailureCohort.ts';
import type { PartFailureReport } from './partFailureReport.ts';

export interface ApprovedFailureReport {
  id: string;
  policy: FailureCohortPolicy;
}
export type FailureReportResult = Awaited<ReturnType<PartFailureReport['read']>>;
/** Trusted discovery checks live owner/session, scope and approved policy rights.
 * Never compute, reserve or reveal the existence of unauthorized reports. */
export interface FailureCatalogAuthority {
  visibleReportIds(actor:AuthUser,scopeId:string,reports:readonly ApprovedFailureReport[]):Promise<readonly string[]|null>;
}
export interface FailurePublication {
  publish(actor:AuthUser, scopeId:string, report:ApprovedFailureReport,
    compute:()=>Promise<FailureReportResult>):Promise<FailureReportResult>;
}
export interface FailureDisclosureBudget {
  /**
   * Trusted, durable, atomic reservation; check current owner and historical
   * scope authorization, approved disclosure policy and linked scopes/actors,
   * not just an IP or a per-account counter. No local-memory fallback.
   * For this initial contract a reservation is consumed even if the source
   * subsequently fails. Repeated publication of revised cohorts is forbidden.
   * The adapter must account for prior publications across deployments and
   * policy revisions, and deny when privacy cannot be established.
   */
  reserve(actor: AuthUser, scopeId: string, report: ApprovedFailureReport): Promise<boolean>;
}

const identifier = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 160 &&
  v === v.trim() && !/[\x00-\x1f\x7f]/.test(v);
function copyReport(report: ApprovedFailureReport): ApprovedFailureReport {
  return {id: report.id, policy: {...report.policy, part: {...report.policy.part}}};
}
const samePart = (a: FailureCohortPolicy, b: FailureCohortPolicy) =>
  a.part.manufacturerId === b.part.manufacturerId &&
  a.part.articleId === b.part.articleId && a.part.variantId === b.part.variantId;

/** A static publication catalog, not a user-configurable analytics query. */
export class PartFailurePolicyReport {
  private readonly catalog = new Map<string, ApprovedFailureReport>();

  constructor(
    reports: readonly ApprovedFailureReport[],
    private readonly reportReader: Pick<PartFailureReport, 'read'>,
    private readonly budget: FailureDisclosureBudget | FailurePublication,
  ) {
    if (!Array.isArray(reports) || reports.length === 0 || reports.length > 500)
      throw new Error('invalid_failure_report_catalog');
    for (const supplied of reports) {
      if (!supplied || !identifier(supplied.id) || this.catalog.has(supplied.id))
        throw new Error('invalid_failure_report_id');
      const report = copyReport(supplied);
      partFailureCohort(report.policy, []);
      for (const prior of this.catalog.values()) {
        const a = prior.policy, b = report.policy;
        if (samePart(a, b) && a.installedFrom < b.installedBefore &&
          b.installedFrom < a.installedBefore)
          throw new Error('overlapping_failure_report_windows');
      }
      this.catalog.set(report.id, report);
    }
  }

  async discover(actor:AuthUser,scopeId:string,authority:FailureCatalogAuthority) {
    if(actor.status!=='active'||actor.owner_id!==null||actor.roles.length!==1||
      actor.roles[0]!=='client'||!identifier(scopeId))throw forbidden();
    const ids=await authority.visibleReportIds(actor,scopeId,[...this.catalog.values()].map(copyReport));
    if(!Array.isArray(ids)||ids.length>this.catalog.size||new Set(ids).size!==ids.length||
      ids.some(id=>!identifier(id)||!this.catalog.has(id)))throw forbidden();
    const allowed=new Set(ids);
    return {scopeId,reports:[...this.catalog.values()].filter(r=>allowed.has(r.id)).map(copyReport)};
  }

  async read(actor: AuthUser, scopeId: string, reportId: string) {
    if (actor.status !== 'active' || !actor.roles.includes('client') ||
      actor.roles.includes('driver') || actor.owner_id ||
      !identifier(scopeId) || !identifier(reportId)) throw forbidden();
    const report = this.catalog.get(reportId);
    if (!report) throw forbidden();
    // Independent copy prevents the budget adapter from mutating the policy
    // later used by the report reader.
    if ('publish' in this.budget) {
      const result = await this.budget.publish(actor, scopeId, copyReport(report),
        () => this.reportReader.read(actor, scopeId, copyReport(report).policy));
      return {reportId, ...result};
    }
    if (await this.budget.reserve(actor, scopeId, copyReport(report)) !== true)
      throw forbidden();
    const result = await this.reportReader.read(actor, scopeId, copyReport(report).policy);
    return {reportId, ...result};
  }
}
