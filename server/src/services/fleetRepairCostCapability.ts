import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().min(1).max(160).refine(v=>v.trim()===v);
const option=z.object({cohortKey:key,label:key,workScopeId:key,vehicleClassId:key,
  minimumSample:z.number().int().min(1).max(5000)}).strict();
const capability=z.object({organizationId:id,accessRevision:key,options:z.array(option).max(100)}).strict()
  .refine(v=>new Set(v.options.map(o=>o.cohortKey)).size===v.options.length);
type Capability=z.infer<typeof capability>;
// Must come from the same authoritative policy/ACL source used for report
// grants. Listing a cohort does not authorize a particular historical period.
export type RepairCostCapabilitySource=(q:Queryable,actor:AuthUser)=>Promise<unknown>;
// Deployment supplies a real shared, per-owner request budget. Denial must
// throw; no default allow and no local process-only counter.
export type RepairCostBudget=(actor:AuthUser,operation:'capability'|'report')=>Promise<void>;
export class FleetRepairCostCapability {
  constructor(private readonly db:Db,private readonly source:RepairCostCapabilitySource){}
  private async snapshot(actor:AuthUser):Promise<Capability>{
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read only');
      const owner=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
        and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
        and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
      if(owner?.id!==actor.id)throw forbidden();
      const p=capability.safeParse(await this.source(q,actor));
      if(!p.success||p.data.organizationId!==owner.id)throw forbidden();
      return {...p.data,options:[...p.data.options].sort((a,b)=>a.cohortKey.localeCompare(b.cohortKey))};
    });
  }
  async read(actor:AuthUser){
    if(this.db.driver!=='pg'||!id.safeParse(actor.id).success||actor.status!=='active'||
      actor.owner_id!==null||!actor.roles.includes('client')||actor.roles.includes('driver'))throw forbidden();
    const first=await this.snapshot(actor),second=await this.snapshot(actor);
    if(JSON.stringify(first)!==JSON.stringify(second))throw conflict('repair_cost_capability_changed');
    return {enabled:second.options.length>0,...second};
  }
}
