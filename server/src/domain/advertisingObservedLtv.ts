import {z} from 'zod';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const t = Date.parse(v+'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === v;
});
const policy = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/);
const campaign = z.string().uuid().refine(v => v === v.toLowerCase());
const bucket = z.union([z.literal('direct'),z.literal('unknown'),campaign]);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable();
const money = z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/).nullable();
const cost = z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/).nullable();
const scopeSchema = z.object({
  cohortFrom:date, cohortToExclusive:date, observedToExclusive:date,
  policyId:policy, currency:z.literal('RUB'),
}).strict().refine(s => s.cohortFrom < s.cohortToExclusive &&
  s.cohortToExclusive <= s.observedToExclusive);
const rowSchema = z.object({
  bucket, acquiredCustomers:count, payingCustomers:count,
  netCommissionKopecks:money, variableCostKopecks:cost,
  acquisitionCoverage:z.enum(['complete','partial','unavailable']),
  financeCoverage:z.enum(['complete','partial','unavailable']),
  costCoverage:z.enum(['complete','partial','unavailable']),
}).strict();
const inputSchema = z.object({
  scope:scopeSchema, campaignIds:z.array(campaign).max(10000),
  rows:z.array(rowSchema).max(10002),
}).strict();
type Row = z.infer<typeof rowSchema>;

/** Exact signed average, four decimal places in kopecks, rounded half away
 * from zero. Do not divide by paying customers (survivorship bias). */
function average(amount:bigint|null, customers:number|null):string|null {
  if(amount===null || customers===null || customers===0)return null;
  const n=BigInt(customers), magnitude=amount<0n?-amount:amount;
  const rounded=(magnitude*20000n+n)/(2n*n);
  return (amount<0n&&rounded!==0n?'-':'')+(rounded/10000n)+'.'+
    (rounded%10000n).toString().padStart(4,'0');
}

/** Internal aggregate extension of advertisingChannelMetrics. No ingestion,
 * attribution inference, authorization or public reporting. Trusted readers
 * must form disjoint acquisition cohorts of distinct eligible customers;
 * include customers without payments; assign each canonical commission event
 * and its signed adjustments once, using one approved attribution policy and
 * the same historical customer scope. Count only confirmed ledger evidence
 * through the exclusive UTC cutoff. Incomplete metrics must be null; never
 * substitute turnover, invoice amounts, or future estimates for net fees.
 * Costs are reconciled variable costs, not total business profit or ad spend.
 * Keep historical cutoff, coverage and cohort bounds on every result.
 */
export function calculateAdvertisingObservedLtv(input:unknown) {
  const parsed=inputSchema.safeParse(input);
  if(!parsed.success)throw Error('Invalid observed LTV aggregate');
  const {scope,campaignIds,rows}=parsed.data;
  const registered=new Set<string>(campaignIds);
  if(registered.size!==campaignIds.length)throw Error('Duplicate campaign registry entry');
  const seen=new Set<string>();
  const result=rows.map((row:Row)=>{
    if(row.bucket!=='direct'&&row.bucket!=='unknown'&&!registered.has(row.bucket))
      throw Error('Unregistered advertising campaign');
    if(seen.has(row.bucket))throw Error('Duplicate LTV cohort bucket');
    seen.add(row.bucket);
    const acq=row.acquisitionCoverage==='complete', fin=row.financeCoverage==='complete',
      costs=row.costCoverage==='complete';
    if((row.acquiredCustomers!==null)!==acq ||
      (row.netCommissionKopecks!==null)!==fin ||
      (row.variableCostKopecks!==null)!==costs ||
      (row.payingCustomers!==null)!==(acq&&fin))
      throw Error('Inconsistent LTV coverage');
    if(row.payingCustomers!==null&&row.acquiredCustomers!==null&&
      row.payingCustomers>row.acquiredCustomers)
      throw Error('Paying customers exceed cohort');
    if(row.acquiredCustomers===0&&
      ((row.netCommissionKopecks!==null&&row.netCommissionKopecks!=='0')||
       (row.variableCostKopecks!==null&&row.variableCostKopecks!=='0')))
      throw Error('Nonzero amount for empty cohort');
    const net=row.netCommissionKopecks===null?null:BigInt(row.netCommissionKopecks);
    const contribution=net===null||row.variableCostKopecks===null?null:
      net-BigInt(row.variableCostKopecks);
    return {...row, observedNetCommissionPerAcquiredCustomerKopecks:average(net,row.acquiredCustomers),
      observedContributionKopecks:contribution===null?null:contribution.toString(),
      observedContributionPerAcquiredCustomerKopecks:average(contribution,row.acquiredCustomers)};
  }).sort((a,b)=>a.bucket<b.bucket?-1:a.bucket>b.bucket?1:0);
  return {scope,timezone:'UTC' as const,kind:'observed_not_forecast' as const,rows:result};
}
