import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {calculateAdvertisingObservedLtv} from '../domain/advertisingObservedLtv.ts';
import {projectAdvertisingLtvDisclosure,ltvDisclosureThreshold} from '../domain/advertisingLtvDisclosure.ts';

const day=86400000;
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{
  const t=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
});
const policy=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/);
const request=z.object({cohortFrom:date,cohortToExclusive:date,observedToExclusive:date}).strict();
const scopeSchema=request.extend({policyId:policy,currency:z.literal('RUB')}).strict();
const envelope=z.object({scope:scopeSchema,campaignIds:z.array(z.unknown()).max(10000),
  rows:z.array(z.unknown()).max(10002)}).strict();
const limitsSchema=z.object({
  policyId:policy,earliestCohortDate:date,
  maxCohortDays:z.number().int().min(1).max(366),
  maxLookbackDays:z.number().int().min(1).max(3660),
}).strict();

export type ObservedLtvScope=Readonly<z.infer<typeof scopeSchema>>;
export type ObservedLtvSource=(q:Queryable,scope:ObservedLtvScope)=>Promise<unknown>;
type RestrictedConfig=Readonly<{period:z.infer<typeof request>;minDistinctSubjects:number;evidence:ObservedLtvSource}>;
type ExactReport=ReturnType<typeof calculateAdvertisingObservedLtv>;
const permanentAdminSql=`select id from users where id=$1 and status='active'
  and 'admin'=any(roles) and owner_id is null and deleted_at is null
  and delete_requested_at is null and admin_preview_until is null`;

export function sameObservedLtvScope(value:ObservedLtvScope,expected:ObservedLtvScope){
  return value.cohortFrom===expected.cohortFrom&&value.cohortToExclusive===expected.cohortToExclusive&&
    value.observedToExclusive===expected.observedToExclusive&&value.policyId===expected.policyId&&
    value.currency===expected.currency;
}

/** Internal exact calculation only. Do not mount as a presentation/export
 * endpoint. The caller must enforce session validity; disclosure review and
 * restricted projection are separate gates. The source must use the supplied
 * PostgreSQL snapshot and certify actual evidence completeness. */
export class AdvertisingObservedLtvReport {
  private readonly limits:Readonly<z.infer<typeof limitsSchema>>;
  private readonly restricted?:RestrictedConfig;
  constructor(private readonly db:Db,private readonly source:ObservedLtvSource,
    limits:unknown,private readonly now:()=>Date=()=>new Date(),restricted?:RestrictedConfig){
    const parsed=limitsSchema.safeParse(limits);
    if(!parsed.success||typeof source!=='function')throw Error('Invalid observed LTV configuration');
    this.limits=Object.freeze(parsed.data);
    if(restricted!==undefined){
      const period=request.safeParse(restricted?.period);
      if(!period.success||!ltvDisclosureThreshold.safeParse(restricted?.minDistinctSubjects).success||
        typeof restricted?.evidence!=='function')throw Error('Invalid LTV disclosure configuration');
      this.restricted=Object.freeze({period:Object.freeze(period.data),
        minDistinctSubjects:restricted.minDistinctSubjects,evidence:restricted.evidence});
    }
  }
  async read(actor:AuthUser,input:unknown){
    return this.readSnapshot(actor,input,async(_q,_scope,report)=>report);
  }
  /** Fixed approved period only; never accept request-supplied dates or threshold.
   * Still unmounted: release policy and session revocation checks required. */
  async readRestricted(actor:AuthUser){
    const config=this.restricted;
    if(!config||this.db.driver!=='pg')throw Error('Restricted LTV report not configured');
    const result=await this.readSnapshot(actor,config.period,async(q,scope,report)=>
      projectAdvertisingLtvDisclosure(report,await config.evidence(q,scope),config.minDistinctSubjects));
    // A new snapshot sees role/deletion changes committed during the read.
    // This is not a session-token or continuous authorization guarantee.
    if(!await this.db.one<{id:string}>(permanentAdminSql,[actor.id]))throw forbidden();
    return result;
  }
  private async readSnapshot<T>(actor:AuthUser,input:unknown,
    project:(q:Queryable,scope:ObservedLtvScope,report:ExactReport)=>Promise<T>):Promise<T>{
    if(!z.string().uuid().safeParse(actor.id).success||actor.status!=='active'||
      actor.owner_id||!actor.roles.includes('admin'))throw forbidden();
    const parsed=request.safeParse(input);
    if(!parsed.success)throw bad('validation','Укажите даты когорты и наблюдения UTC');
    const {cohortFrom,cohortToExclusive,observedToExclusive}=parsed.data;
    const start=Date.parse(cohortFrom+'T00:00:00Z');
    const end=Date.parse(cohortToExclusive+'T00:00:00Z');
    const observed=Date.parse(observedToExclusive+'T00:00:00Z');
    const now=this.now().getTime();
    if(!Number.isFinite(now)||start>=end||end>observed||observed>now||
      cohortFrom<this.limits.earliestCohortDate||end-start>this.limits.maxCohortDays*day||
      Math.floor(now/day)*day-start>this.limits.maxLookbackDays*day)
      throw bad('validation','Период LTV выходит за разрешённые границы');
    const scope:ObservedLtvScope=Object.freeze({...parsed.data,
      policyId:this.limits.policyId,currency:'RUB'});
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const admin=await q.one<{id:string}>(permanentAdminSql,[actor.id]);
      if(!admin)throw forbidden();
      const raw=envelope.safeParse(await this.source(q,scope));
      if(!raw.success||!sameObservedLtvScope(raw.data.scope,scope))
        throw Error('Invalid observed LTV source scope');
      return project(q,scope,calculateAdvertisingObservedLtv(raw.data));
    });
  }
}
