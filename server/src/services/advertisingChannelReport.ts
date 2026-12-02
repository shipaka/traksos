import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {projectAdvertisingDisclosure} from '../domain/advertisingDisclosureProjection.ts';
import {calculateAdvertisingChannelMetrics} from '../domain/advertisingChannelMetrics.ts';

const day=86400000;
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
  const t=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
});
const policy=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/);
const requestSchema=z.object({week:date}).strict();
const sourceSchema=z.object({
  from:date,toExclusive:date,policyId:policy,currency:z.literal('RUB'),
  campaignIds:z.array(z.string().uuid()).max(10000),
  rows:z.array(z.unknown()).max(10002),
}).strict();
export type AdvertisingReportScope=Readonly<{
  from:string;toExclusive:string;policyId:string;currency:'RUB';
}>;
// A trusted composition adapter only. It must use this supplied transaction,
// reconcile canonical business/financial sources, and mark incomplete values
// null. Scope metadata validation is not proof of the source's correctness.
export type AdvertisingReportSource=(q:Queryable,scope:AdvertisingReportScope)=>Promise<unknown>;
export type AdvertisingCoverageSource=(q:Queryable,scope:AdvertisingReportScope)=>Promise<unknown>;
type ExactReport=AdvertisingReportScope & {timezone:'UTC';rows:ReturnType<typeof calculateAdvertisingChannelMetrics>};
type RestrictedConfig=Readonly<{evidence:AdvertisingCoverageSource;minDistinctSubjects:number}>;

/** Internal admin-only exact aggregates, not a public/export route. Small-cell
 * disclosure review, retention and approved attribution policy remain gates. */
export class AdvertisingChannelReport {
  private readonly policyId:string;
  private readonly restricted?:RestrictedConfig;
  constructor(private db:Db,private source:AdvertisingReportSource,policyId:unknown,
    private now:()=>Date=()=>new Date(),restricted?:RestrictedConfig){
    const parsed=policy.safeParse(policyId);
    if(!parsed.success)throw Error('Invalid advertising report policy');
    this.policyId=parsed.data;
    if(restricted!==undefined){
      if(!restricted||typeof restricted.evidence!=='function'||
        !Number.isSafeInteger(restricted.minDistinctSubjects)||restricted.minDistinctSubjects<2)
        throw Error('Invalid advertising disclosure configuration');
      this.restricted=Object.freeze({evidence:restricted.evidence,minDistinctSubjects:restricted.minDistinctSubjects});
    }
  }
  /** Internal exact read only; never bind directly to a presentation route. */
  async read(actor:AuthUser,input:unknown){
    return this.readSnapshot(actor,input,async(_q,_scope,report)=>report);
  }
  /** No exact fallback. The evidence source must independently count subjects
   * on the same supplied transaction and with the same approved definitions. */
  async readRestricted(actor:AuthUser,input:unknown){
    return this.readSnapshot(actor,input,async(q,scope,report)=>{
      const config=this.restricted;
      if(!config)throw Error('Advertising restricted report not configured');
      return projectAdvertisingDisclosure(report,await config.evidence(q,scope),
        {minDistinctSubjects:config.minDistinctSubjects});
    },true);
  }
  private async readSnapshot<T>(actor:AuthUser,input:unknown,
    project:(q:Queryable,scope:AdvertisingReportScope,report:ExactReport)=>Promise<T>,
    restricted=false):Promise<T>{
    if(!z.string().uuid().safeParse(actor.id).success||actor.status!=='active'||
      actor.owner_id||!actor.roles.includes('admin'))throw forbidden();
    const parsed=requestSchema.safeParse(input);
    if(!parsed.success)throw bad('validation','Укажите понедельник завершённой недели UTC');
    const from=Date.parse(parsed.data.week+'T00:00:00Z'),now=this.now().getTime();
    if(!Number.isFinite(now)||new Date(from).getUTCDay()!==1||from+7*day>now||from<now-90*day)
      throw bad('validation','Неделя должна быть завершённой и входить в последние 90 дней');
    const scope:AdvertisingReportScope=Object.freeze({
      from:parsed.data.week,toExclusive:new Date(from+7*day).toISOString().slice(0,10),
      policyId:this.policyId,currency:'RUB',
    });
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const admin=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
        and 'admin'=any(roles) and owner_id is null and deleted_at is null
        and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
      if(!admin)throw forbidden();
      if(restricted&&!this.restricted)throw Error('Advertising restricted report not configured');
      const raw=sourceSchema.safeParse(await this.source(q,scope));
      if(!raw.success||raw.data.from!==scope.from||raw.data.toExclusive!==scope.toExclusive||
        raw.data.policyId!==scope.policyId)throw Error('Invalid advertising report source');
      const rows=calculateAdvertisingChannelMetrics(raw.data.rows,raw.data.campaignIds);
      return project(q,scope,{...scope,timezone:'UTC',rows});
    });
  }
}
