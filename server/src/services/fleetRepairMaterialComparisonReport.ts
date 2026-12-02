import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import {FleetRepairMaterialCohortSnapshot,type MaterialCohortProviders} from './fleetRepairMaterialCohortSnapshot.ts';
import {projectReconciledRepairCosts} from '../domain/fleetRepairCostEvidence.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const ownerActor=(a:AuthUser)=>id.safeParse(a.id).success&&a.status==='active'&&
  a.owner_id===null&&a.roles.includes('client')&&!a.roles.includes('driver');
const ownerGrant=z.object({allowedVehicleIds:z.array(id).max(5000),
  minimumSample:z.number().int().min(1).max(5000)}).passthrough();

// Internal integration, not an HTTP endpoint. The cohort selection and
// session digest must be resolved by a trusted server caller. The provider
// independently authorizes the complete historical cohort and cost policy.
export class FleetRepairMaterialComparisonReport{
  private readonly snapshots:FleetRepairMaterialCohortSnapshot;
  constructor(db:Db,providers:MaterialCohortProviders,clock:()=>number=Date.now){
    const wrapped:MaterialCohortProviders={
      admit:request=>providers.admit(request),
      base:(q,request,pin)=>providers.base(q,request,pin),
      authorizeRepair:(q,actor,request,scope,pin)=>providers.authorizeRepair(q,actor,request,scope,pin),
      finance:(q,request,scope,version,pin)=>providers.finance(q,request,scope,version,pin),
      authorize:async(q,actor,request)=>{
        if(!ownerActor(actor)||actor.id!==request.selection.organizationId)throw forbidden();
        const owner=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
          and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
          and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
        if(owner?.id!==actor.id)throw forbidden();
        const raw=await providers.authorize(q,actor,request),parsed=ownerGrant.safeParse(raw);
        if(!parsed.success)throw forbidden();
        const ids=parsed.data.allowedVehicleIds;
        if(new Set(ids).size!==ids.length)throw forbidden();
        const rows=ids.length?await q.query<{id:string}>(`select id from vehicles where owner_id=$1
          and id=any($2::uuid[])`,[actor.id,ids]):[];
        const returned=new Set(rows.map(v=>v.id));
        if(rows.length!==ids.length||returned.size!==ids.length||ids.some(v=>!returned.has(v)))throw forbidden();
        return raw;
      }
    };
    this.snapshots=new FleetRepairMaterialCohortSnapshot(db,wrapped,clock);
  }
  async read(actor:AuthUser,sessionDigest:string,selection:unknown){
    if(!ownerActor(actor))throw forbidden();
    return this.snapshots.readProjected(actor,sessionDigest,selection,(context,evidence)=>{
      if(context.minimumSample===undefined)throw forbidden();
      return projectReconciledRepairCosts({...context,minimumSample:context.minimumSample},evidence);
    });
  }
}
