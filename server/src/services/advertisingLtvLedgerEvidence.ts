import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {sameObservedLtvScope,type ObservedLtvScope} from './advertisingObservedLtvReport.ts';
import type {ObservedLtvReaders} from './advertisingObservedLtvSource.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const bucket=z.union([z.literal('direct'),z.literal('unknown'),id]);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{
  const n=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
});
const instant=z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).refine(v=>{
  const n=Date.parse(v);
  return Number.isFinite(n)&&new Date(n).toISOString()===v;
});
const scopeSchema=z.object({cohortFrom:date,cohortToExclusive:date,observedToExclusive:date,
  policyId:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/),currency:z.literal('RUB')}).strict();
const membersSchema=z.object({scope:scopeSchema,campaignIds:z.array(id).max(10000),
  members:z.array(z.object({payerId:id,bucket,acquiredAt:instant}).strict()).max(10000)}).strict();
const entrySchema=z.object({
  entryId:z.string().regex(/^[1-9][0-9]{0,18}$/),payerId:id,
  kind:z.string().max(100),amount:z.string().regex(/^(?:0|-?[1-9][0-9]{0,10})$/),
  paymentMethod:z.string().max(100),orderBeforeAcquisition:z.boolean(),
  paymentLinked:z.boolean(),paymentMatchesOrder:z.boolean(),provider:z.string().max(100).nullable(),
}).strict();
type Row={bucket:string;candidateFeeKopecks:string;candidateRefundKopecks:string;
  candidatePostings:number;unclassifiedPostings:number;knownMockPostings:number;
  bankReceiptConfirmed:false;coverage:'partial'};

type CohortReader=(q:Queryable,scope:ObservedLtvScope)=>Promise<unknown>;

/** Internal posting evidence, NOT confirmed revenue. The trusted cohort reader
 * must establish consent, historical payer identity and acquisition attribution.
 * Never derive that attribution from current users, promotion commission IDs,
 * or orders alone. No personal IDs or ledger IDs leave this calculation.
 * Caller must run within the same protected read-only report transaction. */
export async function readAdvertisingLtvLedgerEvidence(q:Queryable,scope:ObservedLtvScope,raw:unknown){
  const validScope=scopeSchema.safeParse(scope),parsed=membersSchema.safeParse(raw);
  if(!validScope.success||!parsed.success||!sameObservedLtvScope(parsed.data.scope,scope)||
    scope.cohortFrom>=scope.cohortToExclusive||scope.cohortToExclusive>scope.observedToExclusive)
    throw Error('Invalid LTV ledger cohort scope');
  const {campaignIds,members}=parsed.data;
  const registry=new Set<string>(campaignIds),byPayer=new Map<string,string>();
  if(registry.size!==campaignIds.length)throw Error('Duplicate LTV ledger campaign');
  const rows=new Map<string,Row>();
  const start=Date.parse(scope.cohortFrom+'T00:00:00Z'),end=Date.parse(scope.cohortToExclusive+'T00:00:00Z');
  for(const member of members){
    const t=Date.parse(member.acquiredAt);
    if(t<start||t>=end||byPayer.has(member.payerId)||
      (member.bucket!=='direct'&&member.bucket!=='unknown'&&!registry.has(member.bucket)))
      throw Error('Invalid LTV ledger cohort member');
    byPayer.set(member.payerId,member.bucket);
    if(!rows.has(member.bucket))rows.set(member.bucket,{bucket:member.bucket,
      candidateFeeKopecks:'0',candidateRefundKopecks:'0',candidatePostings:0,
      unclassifiedPostings:0,knownMockPostings:0,bankReceiptConfirmed:false,coverage:'partial'});
  }
  if(members.length===0)return {scope,rows:[] as Row[]};
  const entries=await q.query(`
    with cohort(payer_id,acquired_at) as (
      select * from unnest($1::uuid[],$2::timestamptz[])
    )
    select l.id::text as "entryId",o.client_id::text as "payerId",
      l.kind,l.amount::text as amount,o.payment_method as "paymentMethod",
      (o.created_at<c.acquired_at) as "orderBeforeAcquisition",
      (l.payment_id is not null) as "paymentLinked",
      coalesce(p.order_id=o.id,false) as "paymentMatchesOrder",p.provider
    from cohort c join orders o on o.client_id=c.payer_id
      join ledger_entries l on l.order_id=o.id
      left join payments p on p.id=l.payment_id
    where l.account='platform' and l.created_at>=c.acquired_at
      and l.created_at<($3::date::timestamp at time zone 'UTC')
    order by l.id limit 10001`,
    [members.map(m=>m.payerId),members.map(m=>m.acquiredAt),scope.observedToExclusive]);
  if(entries.length>10000)throw Error('LTV ledger evidence exceeds report limit');
  const seen=new Set<string>();
  for(const rawEntry of entries){
    const e=entrySchema.safeParse(rawEntry);
    if(!e.success||seen.has(e.data.entryId)||!byPayer.has(e.data.payerId))
      throw Error('Invalid LTV ledger evidence row');
    const v=e.data;
    seen.add(v.entryId);
    const target=rows.get(byPayer.get(v.payerId)!)!;
    // Provider labels are only hints. A different label does not prove a bank
    // settlement, and NULL-payment grouped postings cannot be assigned safely.
    if(v.provider==='mock'||v.provider==='sandbox'||v.provider==='persistentSandboxMock'){
      target.knownMockPostings++;
      continue;
    }
    const amount=BigInt(v.amount);
    if(v.orderBeforeAcquisition||!v.paymentLinked||!v.paymentMatchesOrder||!v.provider||
      (v.paymentMethod!=='online'&&v.paymentMethod!=='invoice')){
      target.unclassifiedPostings++;
      continue;
    }
    if(v.kind==='fee'){
      target.candidateFeeKopecks=(BigInt(target.candidateFeeKopecks)+amount).toString();
      target.candidatePostings++;
    }else if(v.kind==='refund'&&amount<0n){
      target.candidateRefundKopecks=(BigInt(target.candidateRefundKopecks)+amount).toString();
      target.candidatePostings++;
    }else target.unclassifiedPostings++;
  }
  return {scope,rows:[...rows.values()].sort((a,b)=>a.bucket<b.bucket?-1:a.bucket>b.bucket?1:0)};
}

/** Can be composed with the existing LTV report, but never upgrades postings
 * into confirmed net revenue. A reconciliation adapter must independently
 * verify complete coverage, settlement and signed adjustments before returning
 * non-null finance metrics. Do not expose the diagnostic amounts in UI. */
export function createPartialLtvLedgerFinanceReader(readCohort:CohortReader):ObservedLtvReaders['finance']{
  return async(q,scope)=>{
    const evidence=await readAdvertisingLtvLedgerEvidence(q,scope,await readCohort(q,scope));
    return {scope,rows:evidence.rows.map(({bucket})=>({
      bucket,payingCustomers:null,netCommissionKopecks:null,financeCoverage:'partial',
    }))};
  };
}
