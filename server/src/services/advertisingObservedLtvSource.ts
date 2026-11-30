import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {sameObservedLtvScope,type ObservedLtvScope,type ObservedLtvSource} from './advertisingObservedLtvReport.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const bucket=z.union([z.literal('direct'),z.literal('unknown'),id]);
const coverage=z.enum(['complete','partial','unavailable']);
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable();
const net=z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/).nullable();
const cost=z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/).nullable();
const scope=z.object({cohortFrom:z.string(),cohortToExclusive:z.string(),observedToExclusive:z.string(),
  policyId:z.string(),currency:z.literal('RUB')}).strict();
const registrySchema=z.object({scope,campaignIds:z.array(id).max(10000)}).strict();
const slice=<T extends z.ZodRawShape>(shape:T)=>z.object({scope,
  rows:z.array(z.object({bucket,...shape}).strict()).max(10002)}).strict();
const acquisition=slice({acquiredCustomers:count,acquisitionCoverage:coverage});
const finance=slice({payingCustomers:count,netCommissionKopecks:net,financeCoverage:coverage});
const costs=slice({variableCostKopecks:cost,costCoverage:coverage});
type Reader=(q:Queryable,scope:ObservedLtvScope)=>Promise<unknown>;
export type ObservedLtvReaders=Readonly<{registry:Reader;acquisition:Reader;finance:Reader;costs?:Reader}>;
type Coverage=z.infer<typeof coverage>;
type Row={bucket:string;acquiredCustomers:number|null;payingCustomers:number|null;
  netCommissionKopecks:string|null;variableCostKopecks:string|null;
  acquisitionCoverage:Coverage;financeCoverage:Coverage;costCoverage:Coverage};

/** Composition boundary for canonical sources, not an attribution or ledger
 * implementation. Readers must use the supplied transaction; only the
 * acquisition reader establishes buckets. A financial row without a cohort
 * row is rejected, not assigned a guessed acquisition source. Missing slices
 * or rows are unavailable; only explicit complete evidence establishes zero. */
export function composeObservedLtvSource(readers:ObservedLtvReaders):ObservedLtvSource{
  const {registry,acquisition:readAcquisition,finance:readFinance,costs:readCosts}=readers;
  return async(q,s)=>{
    const reg=registrySchema.safeParse(await registry(q,s));
    if(!reg.success||!sameObservedLtvScope(reg.data.scope,s))throw Error('Invalid LTV registry slice');
    const ids=reg.data.campaignIds,allowed=new Set<string>([...ids,'direct','unknown']);
    if(new Set(ids).size!==ids.length)throw Error('Duplicate LTV registry bucket');
    const a=acquisition.safeParse(await readAcquisition(q,s));
    if(!a.success||!sameObservedLtvScope(a.data.scope,s))throw Error('Invalid LTV acquisition slice');
    const rows=new Map<string,Row>();
    for(const v of a.data.rows){
      if(!allowed.has(v.bucket)||rows.has(v.bucket))throw Error('Invalid LTV acquisition bucket');
      if((v.acquiredCustomers!==null)!==(v.acquisitionCoverage==='complete'))
        throw Error('Inconsistent LTV acquisition coverage');
      rows.set(v.bucket,{...v,payingCustomers:null,netCommissionKopecks:null,variableCostKopecks:null,
        financeCoverage:'unavailable',costCoverage:'unavailable'});
    }
    const f=finance.safeParse(await readFinance(q,s));
    if(!f.success||!sameObservedLtvScope(f.data.scope,s))throw Error('Invalid LTV finance slice');
    const financeSeen=new Set<string>();
    for(const v of f.data.rows){
      const target=rows.get(v.bucket);
      if(!target||financeSeen.has(v.bucket))throw Error('Invalid LTV finance bucket');
      financeSeen.add(v.bucket);
      const complete=v.financeCoverage==='complete';
      if((v.netCommissionKopecks!==null)!==complete||
        (v.payingCustomers!==null)!==(complete&&target.acquisitionCoverage==='complete'))
        throw Error('Inconsistent LTV finance coverage');
      target.payingCustomers=v.payingCustomers;
      target.netCommissionKopecks=v.netCommissionKopecks;
      target.financeCoverage=v.financeCoverage;
    }
    if(readCosts){
      const c=costs.safeParse(await readCosts(q,s));
      if(!c.success||!sameObservedLtvScope(c.data.scope,s))throw Error('Invalid LTV cost slice');
      const costSeen=new Set<string>();
      for(const v of c.data.rows){
        const target=rows.get(v.bucket);
        if(!target||costSeen.has(v.bucket))throw Error('Invalid LTV cost bucket');
        costSeen.add(v.bucket);
        if((v.variableCostKopecks!==null)!==(v.costCoverage==='complete'))
          throw Error('Inconsistent LTV cost coverage');
        target.variableCostKopecks=v.variableCostKopecks;
        target.costCoverage=v.costCoverage;
      }
    }
    return {scope:s,campaignIds:[...ids],rows:[...rows.values()]};
  };
}
