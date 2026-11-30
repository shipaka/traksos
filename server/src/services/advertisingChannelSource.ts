import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import type {AdvertisingReportScope,AdvertisingReportSource} from './advertisingChannelReport.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const bucket=z.union([z.literal('direct'),z.literal('unknown'),id]);
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable();
const net=z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/).nullable();
const cost=z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/).nullable();
const scopeShape={from:z.string(),toExclusive:z.string(),policyId:z.string(),currency:z.literal('RUB')};
const registrySchema=z.object({...scopeShape,campaignIds:z.array(id).max(10000)}).strict();
const slice=<T extends z.ZodRawShape>(shape:T)=>z.object({
  ...scopeShape,rows:z.array(z.object({bucket,...shape}).strict()).max(10002),
}).strict();
const visitSchema=slice({visits:count});
const businessSchema=slice({registrations:count,submittedOrders:count,paidOrders:count});
const commissionSchema=slice({netCommissionKopecks:net});
const spendSchema=slice({adCostKopecks:cost});
type Reader=(q:Queryable,scope:AdvertisingReportScope)=>Promise<unknown>;
export type AdvertisingSourceReaders=Readonly<{
  registry:Reader;visits:Reader;business:Reader;commission:Reader;spend:Reader;
}>;
type Row={
  bucket:string;visits:number|null;registrations:number|null;submittedOrders:number|null;
  paidOrders:number|null;netCommissionKopecks:string|null;adCostKopecks:string|null;
};
function sameScope(v:{from:string;toExclusive:string;policyId:string;currency:string},s:AdvertisingReportScope){
  return v.from===s.from&&v.toExclusive===s.toExclusive&&v.policyId===s.policyId&&v.currency===s.currency;
}

/** Trusted composition only, not a source of attribution or financial truth.
 * Readers must use the caller's read-only snapshot, deduplicate canonical
 * evidence and return null/omit incomplete values. No empty slice implies zero.
 * Each source owns only its declared metrics; no raw IDs/URLs or arbitrary
 * metadata are forwarded. Fail the report on malformed or conflicting input. */
export function composeAdvertisingChannelSource(readers:AdvertisingSourceReaders):AdvertisingReportSource{
  const {registry,visits,business,commission,spend}=readers;
  return async(q,scope)=>{
    const parsed=registrySchema.safeParse(await registry(q,scope));
    if(!parsed.success||!sameScope(parsed.data,scope))throw Error('Invalid advertising registry slice');
    const ids=parsed.data.campaignIds,allowed=new Set<string>([...ids,'direct','unknown']);
    if(new Set(ids).size!==ids.length)throw Error('Duplicate advertising registry bucket');
    const rows=new Map<string,Row>();
    function merge<T extends {bucket:string}>(part:{from:string;toExclusive:string;policyId:string;currency:string;rows:T[]},
      apply:(target:Row,value:T)=>void){
      if(!sameScope(part,scope))throw Error('Invalid advertising slice scope');
      const seen=new Set<string>();
      for(const value of part.rows){
        if(!allowed.has(value.bucket)||seen.has(value.bucket))throw Error('Invalid advertising slice bucket');
        seen.add(value.bucket);
        let target=rows.get(value.bucket);
        if(!target){
          target={bucket:value.bucket,visits:null,registrations:null,submittedOrders:null,
            paidOrders:null,netCommissionKopecks:null,adCostKopecks:null};
          rows.set(value.bucket,target);
        }
        apply(target,value);
      }
    }
    // Sequential reads on the same transaction connection.
    const v=visitSchema.safeParse(await visits(q,scope));
    if(!v.success)throw Error('Invalid advertising visits slice');
    merge(v.data,(t,x)=>{t.visits=x.visits;});
    const b=businessSchema.safeParse(await business(q,scope));
    if(!b.success)throw Error('Invalid advertising business slice');
    merge(b.data,(t,x)=>{t.registrations=x.registrations;t.submittedOrders=x.submittedOrders;t.paidOrders=x.paidOrders;});
    const c=commissionSchema.safeParse(await commission(q,scope));
    if(!c.success)throw Error('Invalid advertising commission slice');
    merge(c.data,(t,x)=>{t.netCommissionKopecks=x.netCommissionKopecks;});
    const a=spendSchema.safeParse(await spend(q,scope));
    if(!a.success)throw Error('Invalid advertising spend slice');
    merge(a.data,(t,x)=>{t.adCostKopecks=x.adCostKopecks;});
    return {from:scope.from,toExclusive:scope.toExclusive,policyId:scope.policyId,currency:scope.currency,
      campaignIds:[...ids],rows:[...rows.values()]};
  };
}
