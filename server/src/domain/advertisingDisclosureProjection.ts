import {z} from 'zod';
import {calculateAdvertisingChannelMetrics} from './advertisingChannelMetrics.ts';

const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
  const t=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
});
const policyId=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/);
const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const bucket=z.union([z.literal('direct'),z.literal('unknown'),id]);
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable();
const net=z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/).nullable();
const spend=z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/).nullable();
const scope={from:date,toExclusive:date,policyId,currency:z.literal('RUB'),timezone:z.literal('UTC')};
const row=z.object({bucket,visits:count,registrations:count,submittedOrders:count,paidOrders:count,
  netCommissionKopecks:net,adCostKopecks:spend,
  netCommissionToAdSpend:z.string().regex(/^-?(?:0|[1-9][0-9]*)\.[0-9]{4}$/).nullable()}).strict();
const reportSchema=z.object({...scope,rows:z.array(row).max(10002)}).strict();
const evidenceSchema=z.object({...scope,rows:z.array(z.object({
  bucket,visits:count,registrations:count,submittedOrders:count,paidOrders:count,
  netCommissionKopecks:count,adCostKopecks:count,
}).strict()).max(10002)}).strict();
const policySchema=z.object({minDistinctSubjects:z.number().int().min(2).max(Number.MAX_SAFE_INTEGER)}).strict();
const fields=['visits','registrations','submittedOrders','paidOrders','netCommissionKopecks','adCostKopecks'] as const;

/**
 * Optional conservative guard for internal presentation, not a privacy guarantee.
 * Evidence MUST be independently counted distinct eligible subjects per metric,
 * on the same canonical snapshot, NOT event counts, amounts or visit estimates.
 * A zero or unknown contributor count cannot establish adequate coverage.
 * All populated metrics must qualify, otherwise the whole bucket is omitted;
 * no totals, suppressed identifiers or counts are returned.
 * A separate approved disclosure policy, ACL, retention, cross-report
 * differencing review and real evidence adapter are required before exposure.
 */
export function projectAdvertisingDisclosure(report:unknown,evidence:unknown,policy:unknown){
  const r=reportSchema.safeParse(report),e=evidenceSchema.safeParse(evidence),p=policySchema.safeParse(policy);
  if(!r.success||!e.success||!p.success)throw Error('Invalid advertising disclosure input');
  const {rows,...s}=r.data;
  const from=Date.parse(s.from+'T00:00:00Z');
  if(new Date(from).getUTCDay()!==1||Date.parse(s.toExclusive+'T00:00:00Z')-from!==7*86400000||
    e.data.from!==s.from||e.data.toExclusive!==s.toExclusive||e.data.policyId!==s.policyId||
    e.data.currency!==s.currency||e.data.timezone!==s.timezone)
    throw Error('Invalid advertising disclosure scope');
  const buckets=new Set(rows.map(x=>x.bucket));
  if(buckets.size!==rows.length)throw Error('Duplicate advertising disclosure bucket');
  const verified=calculateAdvertisingChannelMetrics(rows.map(({netCommissionToAdSpend,...x})=>x),
    [...buckets].filter(x=>x!=='direct'&&x!=='unknown'));
  const ratios=new Map(verified.map(x=>[x.bucket,x.netCommissionToAdSpend]));
  if(rows.some(x=>ratios.get(x.bucket)!==x.netCommissionToAdSpend))
    throw Error('Invalid advertising disclosure ratio');
  const coverage=new Map<string,z.infer<typeof evidenceSchema>['rows'][number]>();
  for(const v of e.data.rows){
    if(!buckets.has(v.bucket)||coverage.has(v.bucket))throw Error('Invalid advertising disclosure evidence bucket');
    coverage.set(v.bucket,v);
  }
  for(const v of verified){
    const c=coverage.get(v.bucket);
    if(!c)continue;
    for(const k of ['visits','registrations','submittedOrders','paidOrders'] as const){
      const subjects=c[k],events=v[k];
      if(subjects!==null&&events!==null&&subjects>events)
        throw Error('Invalid advertising disclosure subject count');
    }
  }
  const visible=verified.filter(v=>{
    const c=coverage.get(v.bucket);
    return !!c&&fields.some(k=>v[k]!==null)&&fields.every(k=>
      v[k]===null||(c[k]!==null&&c[k]>=p.data.minDistinctSubjects));
  });
  return {...s,rows:visible,coverage:visible.length===rows.length?'eligible':'restricted'};
}
