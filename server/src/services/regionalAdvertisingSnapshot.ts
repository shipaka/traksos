import {z} from 'zod';
import type {Db, Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import {forbidden, type AuthUser} from '../http/router.ts';
import {reviewRegionalAdvertising, type ReviewScope, type RegionalReviewPolicy, type ReviewResult} from '../domain/regionalAdvertisingReview.ts';

const marker=z.string().regex(/^[a-z0-9][a-z0-9:_-]{0,63}$/);
const instant=z.string().refine(v=>{
  const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v;
});
const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positive=count.min(1);
const scopeSchema=z.object({regionId:marker,service:marker,from:instant,to:instant}).strict()
  .refine(s=>s.regionId!=='unknown'&&s.service!=='unknown'&&Date.parse(s.to)>Date.parse(s.from)&&
    Date.parse(s.to)-Date.parse(s.from)<=30*86400000);
const policySchema=z.object({minOrders:positive,minFailed:positive,minSlots:positive,minSpendKopecks:positive,
  minFailureBps:positive.max(10000),minUncoveredBps:positive.max(10000)}).strict();
const money=z.string().regex(/^(0|[1-9][0-9]{0,17})$/);
const contextSchema=z.object({scope:scopeSchema,policyId:marker,asOf:instant,currency:z.literal('RUB')}).strict();
type Context=Readonly<{scope:Readonly<ReviewScope>;policyId:string;asOf:string;currency:'RUB'}>;
const meta={context:contextSchema,revision:marker};
const missingSchema=z.object({...meta,coverage:z.enum(['partial','unavailable']),
  kind:z.enum(['regional_spend','regional_demand','regional_eligible_slots','campaign_only','retained_creation_cohort','fixed_point_supply'])}).strict();
const spendSchema=z.object({...meta,coverage:z.literal('complete'),kind:z.literal('regional_spend'),
  value:z.object({confirmedKopecks:money,unattributedKopecks:money}).strict()}).strict();
const demandSchema=z.object({...meta,coverage:z.literal('complete'),kind:z.literal('regional_demand'),
  value:z.object({orders:count,failedNoProvider:count,attributedConversions:count,unknownAttribution:count}).strict()}).strict();
const supplySchema=z.object({...meta,coverage:z.literal('complete'),kind:z.literal('regional_eligible_slots'),
  value:z.object({observedSlots:count,slotsWithoutEligibleProvider:count}).strict()}).strict();
type Reader=(q:Queryable,context:Context)=>Promise<unknown>;
export type RegionalAdvertisingReaders=Readonly<{spend:Reader;demand:Reader;supply:Reader}>;
type Settings={enabled:boolean;scope:ReviewScope;policyId:string;policy:RegionalReviewPolicy;readers:RegionalAdvertisingReaders};
const same=(a:Context,b:Context)=>a.policyId===b.policyId&&a.asOf===b.asOf&&a.currency===b.currency&&
  a.scope.regionId===b.scope.regionId&&a.scope.service===b.scope.service&&a.scope.from===b.scope.from&&a.scope.to===b.scope.to;
const safeMoney=(v:string)=>{
  const n=BigInt(v);
  if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Regional spend exceeds exact supported range');
  return Number(n);
};
const unavailable=(reasons:string[]):ReviewResult=>({status:'insufficient_evidence',reasons});

/** Exact internal result, not a presentation DTO. No request-selected scope,
 * client-provided source, public route or default policy. All readers must use
 * the supplied snapshot and independently establish complete canonical evidence. */
export async function readRegionalAdvertisingSnapshot(db:Db,actor:AuthUser,settings?:Settings):Promise<ReviewResult>{
  if(!settings||settings.enabled!==true||config.sandboxInstance||db.driver!=='pg'||
    !z.string().uuid().safeParse(actor.id).success||actor.status!=='active'||actor.owner_id||
    !actor.roles.includes('admin'))throw forbidden();
  const scope=Object.freeze(scopeSchema.parse(settings.scope));
  const policy=Object.freeze(policySchema.parse(settings.policy));
  const policyId=marker.parse(settings.policyId);
  const readers={...settings.readers};
  if([readers.spend,readers.demand,readers.supply].some(r=>typeof r!=='function'))throw Error('Missing regional evidence reader');
  const live=async(q:Queryable)=>Boolean(await q.one<{id:string}>(`select id from users where id=$1 and status='active'
    and 'admin'=any(roles) and owner_id is null and deleted_at is null and delete_requested_at is null
    and admin_preview_until is null`,[actor.id]));
  const result=await db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read read only');
    if(!await live(q))throw forbidden();
    const clock=await q.one<{as_of:Date|string}>('select transaction_timestamp() as as_of');
    const ms=clock?+new Date(clock.as_of):NaN;
    if(!Number.isFinite(ms)||Date.parse(scope.to)>ms)throw Error('Invalid regional snapshot period');
    const context:Context=Object.freeze({scope,policyId,asOf:new Date(ms).toISOString(),currency:'RUB'});
    const reasons:string[]=[];
    const parse=<T>(raw:unknown,schema:z.ZodType<T>,label:string,allowedMissing:readonly string[]):T|undefined=>{
      const incomplete=missingSchema.safeParse(raw);
      if(incomplete.success){
        if(!same(incomplete.data.context,context)||!allowedMissing.includes(incomplete.data.kind))
          throw Error('Mismatched regional evidence');
        reasons.push(label+'_'+incomplete.data.kind+'_'+incomplete.data.coverage);
        return undefined;
      }
      const parsed=schema.safeParse(raw);
      if(!parsed.success)throw Error('Invalid regional evidence: '+label);
      const envelope=parsed.data as {context:Context};
      if(!same(envelope.context,context))throw Error('Mismatched regional evidence');
      return parsed.data;
    };
    const s=parse(await readers.spend(q,context),spendSchema,'spend',['regional_spend','campaign_only']);
    const d=parse(await readers.demand(q,context),demandSchema,'demand',['regional_demand','retained_creation_cohort']);
    const a=parse(await readers.supply(q,context),supplySchema,'supply',['regional_eligible_slots','fixed_point_supply']);
    if(!s||!d||!a)return unavailable(reasons);
    return reviewRegionalAdvertising(scope,policy,
      {scope,complete:true,value:{confirmedKopecks:safeMoney(s.value.confirmedKopecks),unattributedKopecks:safeMoney(s.value.unattributedKopecks)}},
      {scope,complete:true,value:d.value},{scope,complete:true,value:a.value});
  });
  // Fresh statement after snapshot; still not a substitute for the final
  // request/session authorization and disclosure gate at a future API boundary.
  if(!await live(db))throw forbidden();
  return result;
}
