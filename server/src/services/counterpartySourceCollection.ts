import { z } from 'zod';
import { COUNTERPARTY_REVIEW_MAX_OBSERVATIONS, type AuthorityObservation, type CounterpartyReviewPolicy } from '../domain/counterpartyEvidence.ts';
import type { LocalEvidenceResult, TochkaCounterpartyReviewDeps } from './tochkaCounterpartyReview.ts';

type Lookup = Parameters<TochkaCounterpartyReviewDeps['readEvidence']>[0];
type Policy = TochkaCounterpartyReviewDeps['policy'];
export interface CounterpartyLocalSource {
  sourceId: string;
  // Must read authenticated, already-collected observations and bind the
  // response to this lookup. Never accept user-supplied source identities.
  read(lookup: Readonly<Lookup>, signal: AbortSignal): Promise<unknown>;
}
const opaque = z.string().min(1).max(160).refine(s=>s.trim()===s && !/[\x00-\x1f\x7f]/.test(s));
const inn = z.string().regex(/^(?:\d{10}|\d{12})$/);
const lookupSchema = z.object({scopeId:opaque,counterpartyId:opaque,buyerInn:inn}).strict();
const values = z.object({
  inn: inn.nullish(),
  kpp: z.string().regex(/^\d{9}$/).nullish(),
  legalName: z.string().min(1).max(500).refine(s=>s.trim()===s && !/[\x00-\x1f\x7f]/.test(s)).nullish(),
  bankDetails:z.object({bik:z.string().regex(/^\d{9}$/),account:z.string().regex(/^\d{20}$/)}).strict().nullish(),
}).strict();
export const counterpartySourceObservationSchema = z.object({evidenceId:opaque,observedAt:z.string().datetime({precision:3}),values}).strict();
const response = z.object({
  lookup:lookupSchema, coverage:z.enum(['complete','partial','unavailable']),
  observations:z.array(counterpartySourceObservationSchema).max(COUNTERPARTY_REVIEW_MAX_OBSERVATIONS),
}).strict();
export const COUNTERPARTY_MAX_SOURCES=8;
const unavailable=():LocalEvidenceResult=>({coverage:'unavailable',observations:[]});

function project(rule: CounterpartyReviewPolicy['sources'][number], lookup: Lookup,
  rows: z.infer<typeof counterpartySourceObservationSchema>[]): AuthorityObservation[] {
  return rows.map(row=>{
    const v=row.values;
    return {scopeId:lookup.scopeId,counterpartyId:lookup.counterpartyId,
      sourceId:rule.sourceId,evidenceId:row.evidenceId,observedAt:row.observedAt,values:{
        ...(rule.fields.includes('inn')?{inn:v.inn}:{}),
        ...(rule.fields.includes('kpp')?{kpp:v.kpp}:{}),
        ...(rule.fields.includes('legalName')?{legalName:v.legalName}:{}),
        ...(rule.fields.includes('bankDetails')?{bankDetails:v.bankDetails}:{}),
      }};
  });
}

/** Factory for one server composition. No network, persistence or finance
 * mutation. A missing configured source prevents complete coverage.
 * Slots remain occupied until the actual reader settles, even if the caller
 * aborts: a non-cooperative source cannot create unlimited pending work.
 */
export function createCounterpartySourceCollection(policy: Policy, readers: readonly CounterpartyLocalSource[],
  maxConcurrentReads: number): TochkaCounterpartyReviewDeps['readEvidence'] {
  if (!Number.isInteger(maxConcurrentReads)||maxConcurrentReads<1||maxConcurrentReads>32 ||
      policy.sources.length>COUNTERPARTY_MAX_SOURCES||readers.length>COUNTERPARTY_MAX_SOURCES)
    throw new Error('Invalid counterparty source limits');
  const rules=policy.sources.map(s=>({...s,fields:[...s.fields]}));
  const ids=new Set(rules.map(s=>s.sourceId));
  if(ids.size!==rules.length||rules.some(s=>!opaque.safeParse(s.sourceId).success))
    throw new Error('Invalid counterparty source policy');
  const byId=new Map<string,CounterpartyLocalSource['read']>();
  for(const reader of readers){
    if(!ids.has(reader.sourceId)||byId.has(reader.sourceId)||typeof reader.read!=='function')
      throw new Error('Unconfigured or duplicate counterparty source');
    byId.set(reader.sourceId,reader.read.bind(reader));
  }
  let active=0;
  async function readOne(rule:typeof rules[number],lookup:Lookup,signal:AbortSignal){
    const reader=byId.get(rule.sourceId);
    if(!reader||signal.aborted||active>=maxConcurrentReads)return unavailable();
    active++;
    try{
      const data=response.safeParse(await reader(Object.freeze({...lookup}),signal));
      if(signal.aborted||!data.success)return unavailable();
      const p=data.data;
      if(p.lookup.scopeId!==lookup.scopeId||p.lookup.counterpartyId!==lookup.counterpartyId||
          p.lookup.buyerInn!==lookup.buyerInn||p.coverage==='unavailable')return unavailable();
      const seen=new Set(p.observations.map(r=>r.evidenceId));
      if(seen.size!==p.observations.length)return unavailable();
      return {coverage:p.coverage,observations:project(rule,lookup,p.observations)};
    }catch{return unavailable();}
    finally{active--;}
  }
  return async(input,signal)=>{
    const parsed=lookupSchema.safeParse(input);
    if(!parsed.success||signal.aborted||!rules.length)return unavailable();
    const lookup=parsed.data;
    const all:AuthorityObservation[]=[];
    let complete=0,available=0;
    // Sequential per request; the closure also bounds cross-request reads.
    for(const rule of rules){
      if(signal.aborted)return unavailable();
      const part=await readOne(rule,lookup,signal);
      if(signal.aborted)return unavailable();
      if(part.coverage!=='unavailable')available++;
      if(part.coverage==='complete')complete++;
      if(all.length+part.observations.length>COUNTERPARTY_REVIEW_MAX_OBSERVATIONS)
        return unavailable(); // never silently truncate conflicting evidence
      all.push(...part.observations);
    }
    return {coverage:complete===rules.length?'complete':available?'partial':'unavailable',observations:all};
  };
}
