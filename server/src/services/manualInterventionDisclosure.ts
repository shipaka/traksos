import {createHash} from 'node:crypto';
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
  snapshotRevision:string;
  sources:readonly string[];
  aggregateDigest:string;
}
export type InterventionOwnerReport =
  | {status:'not_available'}
  | {status:'available';operations:number;interventionRateBps:number};
const unavailable=():InterventionOwnerReport=>({status:'not_available'});
const safeInt=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
const validToken=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=160&&s.trim()===s&&!/[\u0000-\u001f\u007f]/u.test(s);
const validScope=(s:SnapshotScope)=>!!s&&validToken(s.scopeId)&&safeInt(s.fromMs)&&safeInt(s.toMs)&&s.fromMs>=0&&s.toMs<=8_640_000_000_000_000&&s.fromMs<s.toMs;
const same=(a:SnapshotScope,b:SnapshotScope)=>!!a&&a.scopeId===b.scopeId&&a.fromMs===b.fromMs&&a.toMs===b.toMs;

// Versioned commitment to the exact approved aggregate, not a signature or raw-row digest.
// Approval must come from an independent, trusted release process.
export function interventionReleaseDigest(g:Omit<ReleaseGrant,'aggregateDigest'>,operations:number,intervened:number):string{
  return createHash('sha256').update(JSON.stringify([
    'manual-intervention-release/v1',g.releaseId,g.scope.scopeId,g.scope.fromMs,g.scope.toMs,
    g.snapshotRevision,[...g.sources].sort(),g.minimumCell,operations,intervened
  ]),'utf8').digest('hex');
}
const validSources=(s:unknown):s is readonly string[]=>Array.isArray(s)&&s.length>0&&s.length<=16&&s.every(validToken)&&new Set(s).size===s.length;
const sameSources=(a:unknown,b:readonly string[])=>validSources(a)&&a.length===b.length&&[...a].sort().every((v,i)=>v===b[i]);
const copyGrant=(g:ReleaseGrant):ReleaseGrant=>({...g,scope:{...g.scope},sources:[...g.sources]});

export async function readInterventionOwnerReport(
  scope:SnapshotScope,reader:AuthorizedInterventionReader,policy:InterventionReleasePolicy
):Promise<InterventionOwnerReport>{
  if(!validScope(scope))return unavailable();
  const requested={...scope};
  try{
    const g=await policy.authorize({...requested});
    // A lower bound of two is merely a fail-closed sanity check, not an approved privacy threshold.
    if(!g||!same(g.scope,requested)||!validToken(g.releaseId)||!safeInt(g.minimumCell)||g.minimumCell<2||
      !validToken(g.snapshotRevision)||!validSources(g.sources)||typeof g.aggregateDigest!=='string'||!/^[a-f0-9]{64}$/.test(g.aggregateDigest))
      return unavailable();
    const grant:ReleaseGrant={scope:{...requested},releaseId:g.releaseId,minimumCell:g.minimumCell,
      snapshotRevision:g.snapshotRevision,sources:[...g.sources].sort(),aggregateDigest:g.aggregateDigest};
    const pinned:AuthorizedInterventionReader={
      open:async(s)=>{
        const m=await reader.open(s);
        if(!m||!same(m.scope,requested)||m.revision!==grant.snapshotRevision||!sameSources(m.sources,grant.sources))return null;
        return {scope:{...requested},revision:grant.snapshotRevision,sources:[...grant.sources]};
      },
      page:input=>reader.page(input),
      stillAuthorized:input=>reader.stillAuthorized(input)
    };
    const report=await readManualInterventionMetrics(requested,pinned);
    const n=report.observedOperations,k=report.observedIntervenedOperations;
    if(report.coverage!=='complete'||!safeInt(n)||!safeInt(k)||k<grant.minimumCell||n-k<grant.minimumCell)
      return unavailable();
    const rate=Math.round(k*10_000/n);
    if(report.interventionRateBps!==rate||interventionReleaseDigest(grant,n,k)!==grant.aggregateDigest)return unavailable();
    if(await policy.stillAuthorized(copyGrant(grant))!==true)return unavailable();
    if(await reader.stillAuthorized({scope:{...requested},revision:grant.snapshotRevision})!==true)return unavailable();
    // Do not return breakdowns or exact intervention events/time: they can reveal small cells.
    return {status:'available',operations:n,interventionRateBps:rate};
  }catch{return unavailable();}
}
