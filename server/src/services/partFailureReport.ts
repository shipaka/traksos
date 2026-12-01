import type { AuthUser } from '../http/router.ts';
import { forbidden } from '../http/router.ts';
import { partFailureCohort, type FailureCohortPolicy } from '../domain/partFailureCohort.ts';
import { adaptPartHistory, type InstalledPartHistory } from '../domain/partFailureEvidence.ts';

export interface PartFailureSnapshot {
  scopeId:string;
  actorId:string;
  /** Opaque authorization/ownership version; must change on every relevant revocation. */
  accessRevision:string;
  asOf:string;
  coverage:'complete'|'partial'|'unavailable';
  histories:readonly InstalledPartHistory[];
}
/** Mandatory trusted implementation: authorize, resolve historical ownership and
 * read exactly the requested part/window in a consistent read-only snapshot.
 * Revalidate the exact historical and current scope before returning any result.
 * Never use user-supplied rows or caller-supplied authority. No implementation
 * is mounted until the canonical installation registry and ACL are available.
 */
export interface PartFailureSource {
  readAuthorized(actor:AuthUser, scopeId:string, policy:FailureCohortPolicy):Promise<PartFailureSnapshot|null>;
  stillAuthorized(actor:AuthUser, scopeId:string, accessRevision:string):Promise<boolean>;
}
export interface PartFailureReportConfig {
  /** Explicitly approved server policy, not query parameters. */
  minimumInstallations:number;
  minimumVehicles:number;
}
export class PartFailureReport {
  constructor(private readonly source:PartFailureSource, private readonly config:PartFailureReportConfig) {
    if(!Number.isSafeInteger(config.minimumInstallations)||config.minimumInstallations<2||
       !Number.isSafeInteger(config.minimumVehicles)||config.minimumVehicles<2)
      throw new Error('invalid_failure_report_privacy_policy');
    this.config={...config};
  }
  async read(actor:AuthUser,scopeId:string,policy:FailureCohortPolicy) {
    if(actor.status!=='active'||!actor.roles.includes('client')||actor.roles.includes('driver')||actor.owner_id)
      throw forbidden();
    if(typeof scopeId!=='string'||scopeId.length===0||scopeId.length>160||scopeId!==scopeId.trim())
      throw forbidden();
    // Validate before the source reads anything; isolate from mutation by a caller.
    const request={...policy,part:{...policy.part}};
    partFailureCohort(request,[]);
    const snap=await this.source.readAuthorized(actor,scopeId,request);
    if(!snap||snap.scopeId!==scopeId||snap.actorId!==actor.id||snap.asOf!==request.asOf||
      typeof snap.accessRevision!=='string'||!snap.accessRevision)throw forbidden();
    const authorizeAgain=async()=>{
      if(await this.source.stillAuthorized(actor,scopeId,snap.accessRevision)!==true)throw forbidden();
    };
    if(snap.coverage!=='complete'){
      await authorizeAgain();
      return {status:snap.coverage==='partial'?'partial':'unavailable',report:null} as const;
    }
    if(!Array.isArray(snap.histories)||snap.histories.length>100_000)throw new Error('invalid_failure_snapshot_size');
    const vehicles=new Set<string>();
    const rows=snap.histories.map(h=>{
      // A cross-scope or unrequested part/window must not be silently incorporated.
      // Scope/ownership proof is the source's mandatory responsibility for each row.
      if(h.part.manufacturerId!==request.part.manufacturerId||h.part.articleId!==request.part.articleId||
        h.part.variantId!==request.part.variantId||h.installedOn<request.installedFrom||
        h.installedOn>=request.installedBefore)throw new Error('invalid_failure_snapshot_row');
      const adapted=adaptPartHistory(h,request.asOf,request.metric);
      if(adapted.installationConfirmed)vehicles.add(h.vehicleId);
      return adapted;
    });
    const report=partFailureCohort(request,rows);
    await authorizeAgain();
    if(report.confirmedInstallations<this.config.minimumInstallations||vehicles.size<this.config.minimumVehicles)
      return {status:'insufficient_sample',report:null} as const;
    const {earlyFailureCauses,...aggregate}=report;
    // Do not publish small cause cells or enable subtraction of hidden cells.
    const causeVisible=Object.values(earlyFailureCauses).every(n=>n===0||n>=this.config.minimumInstallations);
    return {status:'available',report:{...aggregate,earlyFailureCauses:causeVisible?earlyFailureCauses:null}} as const;
  }
}
