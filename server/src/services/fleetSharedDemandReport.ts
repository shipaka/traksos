import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {planFleetSharedDemand,type SharedDemandInput} from '../domain/fleetSharedDemandPlan.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id}).strict();
// A source must check aggregate access for the entire organization, not
// simply one vehicle or a client role. If only a subset is visible, mark
// completeness false and do not infer missing demand as zero. Priorities
// and deadlines come from the canonical defect registry, not the browser.
// All inputs must be from the SAME repeatable-read transaction.
export interface FleetSharedDemandSource{
  read(q:Queryable,actor:AuthUser,organizationId:string):Promise<SharedDemandInput>;
}
export class FleetSharedDemandReport{
  constructor(private readonly db:Db,private readonly source?:FleetSharedDemandSource,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.source||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input);if(!p.success)throw bad('invalid_shared_demand_request');
    const source=this.source,org=p.data.organizationId;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const snapshot=await source.read(q,actor,org);
      if(snapshot.organizationId!==org)throw forbidden();
      if(!Number.isSafeInteger(snapshot.asOfMs)||snapshot.asOfMs<0||snapshot.asOfMs>this.clock())
        throw conflict('invalid_shared_demand_snapshot');
      try{return planFleetSharedDemand(snapshot);}
      catch{throw conflict('invalid_shared_demand_snapshot');}
    });
  }
}
