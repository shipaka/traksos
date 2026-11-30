import {z} from 'zod';
import type {calculateAdvertisingObservedLtv} from './advertisingObservedLtv.ts';

type Report=ReturnType<typeof calculateAdvertisingObservedLtv>;
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable();
const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const bucket=z.union([z.literal('direct'),z.literal('unknown'),id]);
const scope=z.object({cohortFrom:z.string(),cohortToExclusive:z.string(),observedToExclusive:z.string(),
  policyId:z.string(),currency:z.literal('RUB')}).strict();
const evidenceSchema=z.object({scope,rows:z.array(z.object({
  bucket,acquiredSubjects:count,payingSubjects:count,feeSubjects:count,costSubjects:count,
}).strict()).max(10002)}).strict();
export const ltvDisclosureThreshold=z.number().int().min(2).max(Number.MAX_SAFE_INTEGER);

/** Internal projection only, not a privacy guarantee. Evidence must count
 * independently verified distinct eligible customers in the same snapshot,
 * including customers contributing signed corrections. Do not use order
 * counts as contributor counts. No totals, hidden IDs or suppressed counts.
 * The caller must control scope/repeated releases; minimum cell size does
 * not prevent dominance, membership inference or cross-report differencing. */
export function projectAdvertisingLtvDisclosure(report:Report,evidence:unknown,threshold:unknown){
  const e=evidenceSchema.safeParse(evidence),p=ltvDisclosureThreshold.safeParse(threshold);
  if(!e.success||!p.success)throw Error('Invalid LTV disclosure evidence');
  const s=report.scope,es=e.data.scope;
  if(es.cohortFrom!==s.cohortFrom||es.cohortToExclusive!==s.cohortToExclusive||
    es.observedToExclusive!==s.observedToExclusive||es.policyId!==s.policyId||es.currency!==s.currency)
    throw Error('Invalid LTV disclosure scope');
  const rows=new Map(report.rows.map(r=>[r.bucket,r]));
  const proof=new Map<string,z.infer<typeof evidenceSchema>['rows'][number]>();
  for(const v of e.data.rows){
    const row=rows.get(v.bucket);
    if(!row||proof.has(v.bucket))throw Error('Invalid LTV disclosure bucket');
    proof.set(v.bucket,v);
    if(row.acquiredCustomers!==null&&v.acquiredSubjects!==null&&v.acquiredSubjects!==row.acquiredCustomers)
      throw Error('Invalid LTV disclosure acquired count');
    if(row.payingCustomers!==null&&v.payingSubjects!==null&&v.payingSubjects!==row.payingCustomers)
      throw Error('Invalid LTV disclosure paying count');
    if(v.acquiredSubjects!==null&&[v.payingSubjects,v.feeSubjects,v.costSubjects].some(
      n=>n!==null&&n>v.acquiredSubjects!))throw Error('Invalid LTV disclosure contributor count');
  }
  const min=p.data;
  const visible=report.rows.filter(row=>{
    const v=proof.get(row.bucket);
    const n=row.acquiredCustomers;
    if(!v||n===null||v.acquiredSubjects!==n||n<min)return false;
    // Publishing both counts reveals their difference. Suppress even a zero
    // subgroup; no inference that everybody (or nobody) has paid.
    if(row.payingCustomers!==null&&(v.payingSubjects!==row.payingCustomers||
      row.payingCustomers<min||n-row.payingCustomers<min))return false;
    // Apply the minimum to both contributing and noncontributing customers.
    // Conservative even for zero amounts; no assumption that zero is harmless.
    if(row.netCommissionKopecks!==null&&(v.feeSubjects===null||
      v.feeSubjects<min||n-v.feeSubjects<min))return false;
    if(row.variableCostKopecks!==null&&(v.costSubjects===null||
      v.costSubjects<min||n-v.costSubjects<min))return false;
    return true;
  });
  return {scope:{...report.scope},timezone:report.timezone,kind:report.kind,
    rows:visible,coverage:visible.length===report.rows.length?'eligible' as const:'restricted' as const};
}
