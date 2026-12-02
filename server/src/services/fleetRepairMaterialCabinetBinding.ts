import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,conflict,type AuthUser} from '../http/router.ts';
import {FleetRepairMaterialComparisonReport} from './fleetRepairMaterialComparisonReport.ts';
import type {MaterialCohortProviders} from './fleetRepairMaterialCohortSnapshot.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().min(1).max(160).refine(v=>v===v.trim());
const ms=z.number().int().safe().nonnegative();
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const request=z.object({cohortKey:key,fromMs:ms,toMs:ms}).strict()
  .refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
type Request=z.infer<typeof request>;
type Context=Readonly<{actorId:string;sessionDigest:string;request:Readonly<Request>}>;
const mapping=z.object({actorId:id,sessionDigest:digest,organizationId:id,cohortKey:key,fromMs:ms,toMs:ms,
  workScopeId:key,vehicleClassId:key,minimumSample:z.number().int().min(1).max(5000),
  mappingRevision:key,policyRevision:key,expiresAtMs:ms}).strict();
type Mapping=z.infer<typeof mapping>;
const reportGrant=z.object({minimumSample:z.number().int().min(1).max(5000),policyRevision:key}).passthrough();
const fingerprint=(m:Mapping)=>JSON.stringify([m.actorId,m.sessionDigest,m.organizationId,m.cohortKey,m.fromMs,m.toMs,
  m.workScopeId,m.vehicleClassId,m.minimumSample,m.mappingRevision,m.policyRevision,m.expiresAtMs]);
const owner=(a:AuthUser)=>id.safeParse(a.id).success&&a.status==='active'&&a.owner_id===null&&
  a.roles.includes('client')&&!a.roles.includes('driver');
const changed=():never=>{throw conflict('repair_cost_scope_changed','Область доступа изменилась. Повторите запрос.');};

export interface MaterialCabinetResolution{
  // Resolve only the authenticated, historical cohort. Must check live
  // session, approved mapping and disclosure policy; no cached UI grants.
  resolve(q:Queryable,actor:AuthUser,context:Context):Promise<unknown>;
  // Distributed admission BEFORE resolution, independent of cohort work budget.
  admit(context:Context):Promise<boolean>;
}
export class FleetRepairMaterialCabinetBinding{
  constructor(private readonly db:Db,private readonly resolution:MaterialCabinetResolution,
    private readonly providers:MaterialCohortProviders,private readonly clock:()=>number=Date.now){}
  // Server-only: sessionDigest comes from the authenticated bearer, never body.
  // This is the existing P12-08 POST contract, not a second route.
  async read(actor:AuthUser,sessionDigest:string,raw:unknown){
    const p=this.providers,r=this.resolution;
    if(this.db.driver!=='pg'||!owner(actor)||!digest.safeParse(sessionDigest).success||
      !r||typeof r.resolve!=='function'||typeof r.admit!=='function'||!p||
      !['authorize','admit','base','authorizeRepair','finance'].every(k=>typeof p[k as keyof MaterialCohortProviders]==='function'))throw forbidden();
    let last=-1;
    const now=()=>{const n=this.clock();if(!Number.isSafeInteger(n)||n<0||n<last)return changed();last=n;return n;};
    const parsed=request.safeParse(raw);
    if(!parsed.success||parsed.data.toMs>now())throw bad('invalid_repair_cost_period','Проверьте период сравнения');
    const context:Context=Object.freeze({actorId:actor.id,sessionDigest,request:Object.freeze({...parsed.data})});
    if(await r.admit(context)!==true)throw forbidden();
    const resolve=async(q:Queryable)=>{
      const result=mapping.safeParse(await r.resolve(q,actor,context));
      if(!result.success)throw forbidden();
      const m=result.data;
      if(!owner(actor)||actor.id!==context.actorId||m.actorId!==context.actorId||
        m.organizationId!==context.actorId||m.sessionDigest!==context.sessionDigest||
        m.cohortKey!==context.request.cohortKey||m.fromMs!==context.request.fromMs||
        m.toMs!==context.request.toMs||m.expiresAtMs<=now())throw forbidden();
      return m;
    };
    const initial=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      if((await q.one<{standby:boolean}>('select pg_is_in_recovery() as standby'))?.standby!==false)throw forbidden();
      return resolve(q);
    });
    const selection=Object.freeze({organizationId:initial.organizationId,workScopeId:initial.workScopeId,
      vehicleClassId:initial.vehicleClassId,period:Object.freeze({fromMs:initial.fromMs,toMs:initial.toMs})});
    const pin=async(q:Queryable)=>{
      if(fingerprint(await resolve(q))!==fingerprint(initial))return changed();
    };
    const wrapped:MaterialCohortProviders={
      admit:request=>p.admit(request),
      base:(q,request,pin)=>p.base(q,request,pin),
      authorizeRepair:(q,a,request,scope,pin)=>p.authorizeRepair(q,a,request,scope,pin),
      finance:(q,request,scope,version,pin)=>p.finance(q,request,scope,version,pin),
      authorize:async(q,a,request)=>{
        await pin(q);
        const rawGrant=await p.authorize(q,a,request),g=reportGrant.safeParse(rawGrant);
        if(!g.success||g.data.minimumSample!==initial.minimumSample||g.data.policyRevision!==initial.policyRevision)return changed();
        await pin(q);
        return rawGrant;
      }
    };
    const report=await new FleetRepairMaterialComparisonReport(this.db,wrapped,now).read(actor,sessionDigest,selection);
    if(!owner(actor)||actor.id!==context.actorId||initial.expiresAtMs<=now()||
      report.organizationId!==initial.organizationId||report.workScopeId!==initial.workScopeId||
      report.vehicleClassId!==initial.vehicleClassId||report.period.fromMs!==initial.fromMs||
      report.period.toMs!==initial.toMs||report.minimumSample!==initial.minimumSample)return changed();
    return {cohortKey:context.request.cohortKey,report};
  }
}
