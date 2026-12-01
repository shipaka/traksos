import {readManualInterventionMetrics,type AuthorizedInterventionReader,type SnapshotScope} from './manualInterventionSnapshot.ts';

// Internal capability. Only a trusted server policy may authorize a release.
// It must pin one approved, non-overlapping cohort/window and prevent differencing
// across all other report surfaces and historical releases.
export interface InterventionReleasePolicy {
  authorize(scope:SnapshotScope):Promise<ReleaseGrant|null>;
  stillAuthorized(grant:ReleaseGrant):Promise<boolean>;
}
export interface ReleaseGrant {
  scope:SnapshotScope;
  releaseId:string;
  minimumCell:number;
}
export type InterventionOwnerReport =
  | {status:'not_available'}
  | {status:'available';operations:number;interventionRateBps:number};
const unavailable=():InterventionOwnerReport=>({status:'not_available'});
const safeInt=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
const validToken=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=160&&s.trim()===s&&!/[\u0000-\u001f\u007f]/u.test(s);
const validScope=(s:SnapshotScope)=>!!s&&validToken(s.scopeId)&&safeInt(s.fromMs)&&safeInt(s.toMs)&&s.fromMs>=0&&s.toMs<=8_640_000_000_000_000&&s.fromMs<s.toMs;
const same=(a:SnapshotScope,b:SnapshotScope)=>!!a&&a.scopeId===b.scopeId&&a.fromMs===b.fromMs&&a.toMs===b.toMs;

export async function readInterventionOwnerReport(
  scope:SnapshotScope,reader:AuthorizedInterventionReader,policy:InterventionReleasePolicy
):Promise<InterventionOwnerReport>{
  if(!validScope(scope))return unavailable();
  const requested={...scope};
  try{
    const g=await policy.authorize({...requested});
    // A lower bound of two is merely a fail-closed sanity check, not an approved privacy threshold.
    if(!g||!same(g.scope,requested)||!validToken(g.releaseId)||!safeInt(g.minimumCell)||g.minimumCell<2)
      return unavailable();
    const grant:ReleaseGrant={scope:{...requested},releaseId:g.releaseId,minimumCell:g.minimumCell};
    const report=await readManualInterventionMetrics(requested,reader);
    const n=report.observedOperations,k=report.observedIntervenedOperations;
    if(report.coverage!=='complete'||!safeInt(n)||!safeInt(k)||k<grant.minimumCell||n-k<grant.minimumCell)
      return unavailable();
    const rate=Math.round(k*10_000/n);
    if(report.interventionRateBps!==rate)return unavailable();
    if(await policy.stillAuthorized({...grant,scope:{...grant.scope}})!==true)return unavailable();
    // Do not return breakdowns or exact intervention events/time: they can reveal small cells.
    return {status:'available',operations:n,interventionRateBps:rate};
  }catch{return unavailable();}
}
