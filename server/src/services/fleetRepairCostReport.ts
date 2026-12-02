import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, conflict, type AuthUser } from '../http/router.ts';
import { projectReconciledRepairCosts, type RepairCostContext } from '../domain/fleetRepairCostEvidence.ts';

const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().min(1).max(160).refine(v=>v.trim()===v);
const ms=z.number().int().safe().nonnegative();
const request=z.object({cohortKey:key,fromMs:ms,toMs:ms}).strict()
  .refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
export type RepairCostRequest=z.infer<typeof request>;
const grantSchema=z.object({
  organizationId:uuid, revision:key, vehicleIds:z.array(uuid).max(5000),
  workScopeId:key, vehicleClassId:key, minimumSample:z.number().int().min(1).max(5000)
}).strict().refine(g=>new Set(g.vehicleIds).size===g.vehicleIds.length);
type Grant=z.infer<typeof grantSchema>;

// The authorizer MUST derive the cohort, policy and permitted entire historical
// vehicle/repair scopes from canonical live records in q. It must not infer
// historical access from current ownership alone or trust HTTP fields as grants.
// Revision must bind authority, ownership epochs, cohort and policy versions.
export type RepairCostAuthority=(q:Queryable,actor:AuthUser,r:RepairCostRequest)=>Promise<unknown>;
// Read ONLY the granted scope inside the same snapshot. Completeness must
// represent actual reconciled evidence, not a successful SELECT or empty result.
export type RepairCostSource=(q:Queryable,c:Readonly<RepairCostContext>)=>Promise<unknown>;
const validActor=(a:AuthUser)=>uuid.safeParse(a.id).success&&a.status==='active'&&
  a.owner_id===null&&a.roles.includes('client')&&!a.roles.includes('driver');

export class FleetRepairCostReport {
  constructor(private readonly db:Db,private readonly authority:RepairCostAuthority,
    private readonly source:RepairCostSource,private readonly clock:()=>number=Date.now){}
  private async authorize(q:Queryable,actor:AuthUser,r:RepairCostRequest):Promise<Grant>{
    const owner=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
    if(owner?.id!==actor.id)throw forbidden();
    const g=grantSchema.safeParse(await this.authority(q,actor,r));
    if(!g.success||g.data.organizationId!==owner.id)throw forbidden();
    const ids=g.data.vehicleIds;
    const rows=ids.length?await q.query<{id:string}>(`select id from vehicles where owner_id=$1
      and id=any($2::uuid[])`,[owner.id,ids]):[];
    const returned=new Set(rows.map(v=>v.id));
    if(rows.length!==ids.length||returned.size!==ids.length||ids.some(v=>!returned.has(v)))throw forbidden();
    return g.data;
  }
  async read(actor:AuthUser,input:unknown){
    if(this.db.driver!=='pg'||!validActor(actor))throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_repair_cost_period','Проверьте период сравнения');
    const r=p.data;
    const initial=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const g=await this.authorize(q,actor,r);
      const c:RepairCostContext=Object.freeze({
        organizationId:g.organizationId,workScopeId:g.workScopeId,vehicleClassId:g.vehicleClassId,
        allowedVehicleIds:Object.freeze([...g.vehicleIds]),minimumSample:g.minimumSample,
        period:Object.freeze({fromMs:r.fromMs,toMs:r.toMs}),asOfMs:now
      });
      const raw=await this.source(q,c);
      const report=projectReconciledRepairCosts(c,raw);
      return {grant:g,report};
    });
    // Fresh authorization snapshot after the financial read. A changed scope
    // invalidates the response; no cached grant can authorize later requests.
    const current=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return this.authorize(q,actor,r);
    });
    const old=initial.grant;
    if(current.revision!==old.revision||current.workScopeId!==old.workScopeId||
       current.vehicleClassId!==old.vehicleClassId||current.minimumSample!==old.minimumSample||
       current.vehicleIds.length!==old.vehicleIds.length||
       [...current.vehicleIds].sort().join(',')!==[...old.vehicleIds].sort().join(','))
      throw conflict('repair_cost_scope_changed','Область доступа изменилась. Повторите запрос.');
    return {cohortKey:r.cohortKey,report:initial.report};
  }
}
