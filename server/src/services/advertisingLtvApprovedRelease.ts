import {z} from 'zod';
import {calculateAdvertisingObservedLtv} from '../domain/advertisingObservedLtv.ts';

const instant=z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).refine(v=>{
  const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v;
});
const bucket=z.union([z.literal('direct'),z.literal('unknown'),z.string().uuid().refine(v=>v===v.toLowerCase())]);
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable();
const coverage=z.enum(['complete','partial','unavailable']);
const amount=z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/).nullable();
const average=z.string().regex(/^-?(?:0|[1-9][0-9]{0,18})\.[0-9]{4}$/).nullable();
const row=z.object({bucket,acquiredCustomers:count,payingCustomers:count,
  netCommissionKopecks:amount,variableCostKopecks:amount,
  acquisitionCoverage:coverage,financeCoverage:coverage,costCoverage:coverage,
  observedNetCommissionPerAcquiredCustomerKopecks:average,
  observedContributionKopecks:amount,
  observedContributionPerAcquiredCustomerKopecks:average}).strict();
const releaseSchema=z.object({
  releaseId:z.string().uuid(),approvedAt:instant,expiresAt:instant,
  report:z.object({
    scope:z.object({cohortFrom:z.string(),cohortToExclusive:z.string(),observedToExclusive:z.string(),
      policyId:z.string(),currency:z.literal('RUB')}).strict(),
    timezone:z.literal('UTC'),kind:z.literal('observed_not_forecast'),
    coverage:z.enum(['eligible','restricted']),rows:z.array(row).max(10002),
  }).strict(),
}).strict();
export type ApprovedLtvRelease=z.infer<typeof releaseSchema>;
export type ApprovedLtvReleaseReader=()=>ApprovedLtvRelease|null;

/** Deployment-owned reviewed artifact, not an approval engine. The caller must
 * independently review the restricted projection, dominance, provenance,
 * cross-release differencing, consent and retention before supplying it.
 * Never populate this from the internal exact report or a request body.
 * Freeze one release per process configuration; HTTP reads cannot recompute
 * or change it when ledger records change. Replacing it across processes or
 * deploys still requires coordinated release review and revocation. */
export function createApprovedLtvReleaseReader(raw:unknown,now:()=>Date=()=>new Date()):ApprovedLtvReleaseReader{
  if(raw===undefined||raw===null)return ()=>null;
  const parsed=releaseSchema.safeParse(raw);
  if(!parsed.success)throw Error('Invalid approved LTV release');
  const release=parsed.data;
  const {report,approvedAt,expiresAt}=release;
  const approved=Date.parse(approvedAt),expires=Date.parse(expiresAt);
  if(approved>=expires||Date.parse(report.scope.observedToExclusive+'T00:00:00Z')>approved)
    throw Error('Invalid LTV release dates');
  const calculated=calculateAdvertisingObservedLtv({
    scope:report.scope,campaignIds:report.rows.filter(r=>r.bucket!=='direct'&&r.bucket!=='unknown').map(r=>r.bucket),
    rows:report.rows.map(({observedNetCommissionPerAcquiredCustomerKopecks,
      observedContributionKopecks,observedContributionPerAcquiredCustomerKopecks,...r})=>r),
  });
  const known=new Map(calculated.rows.map(r=>[r.bucket,r]));
  for(const r of report.rows){
    const c=known.get(r.bucket);
    if(!c||r.acquiredCustomers===null||r.acquiredCustomers<2||
      (r.payingCustomers!==null&&(r.payingCustomers<2||r.acquiredCustomers-r.payingCustomers<2))||
      c.observedNetCommissionPerAcquiredCustomerKopecks!==r.observedNetCommissionPerAcquiredCustomerKopecks||
      c.observedContributionKopecks!==r.observedContributionKopecks||
      c.observedContributionPerAcquiredCustomerKopecks!==r.observedContributionPerAcquiredCustomerKopecks)
      throw Error('Invalid LTV release metrics');
  }
  // Serialize once after validation. Each caller gets a fresh copy; no later
  // modification of deployment input or prior response can alter the release.
  const snapshot=JSON.stringify({...release,report:{...report,rows:calculated.rows}});
  return ()=>{
    const t=now().getTime();
    if(!Number.isFinite(t)||t<approved||t>=expires)return null;
    return JSON.parse(snapshot) as ApprovedLtvRelease;
  };
}
