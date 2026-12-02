import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {FleetReadinessEvidenceSource,ConfirmedObservation} from './fleetReadinessEvidence.ts';
import {summarizeFleetDowntimeCauses,type VerifiedCause} from '../domain/fleetDowntimeCauses.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,fromMs:z.number().int().safe().nonnegative(),toMs:z.number().int().safe().positive()}).strict()
  .refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
export type DowntimeRequest=z.infer<typeof request>;
// Aggregate historical access plus independently verified cause classification.
// The source must verify the observation's exact scoped document, repair or
// evidence and approved taxonomy; not infer from fault codes or free text.
export interface FleetDowntimeAuthorization{
  read(q:Queryable,actor:AuthUser,r:DowntimeRequest):Promise<void>;
  causes(q:Queryable,actor:AuthUser,r:DowntimeRequest,observations:readonly ConfirmedObservation[]):Promise<{
    complete:boolean;items:readonly VerifiedCause[]}>;
}
export class FleetDowntimeCauseReport{
  constructor(private readonly db:Db,private readonly source?:FleetReadinessEvidenceSource,
    private readonly acl?:FleetDowntimeAuthorization,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.source||!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_downtime_period');
    const r=p.data,source=this.source,acl=this.acl,period={fromMs:r.fromMs,toMs:r.toMs};
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,r);
      const snapshot=await source.read(q,actor,r.organizationId,period,now);
      if(!snapshot)return {scope:r,status:'unavailable' as const,reason:'historical_source_unavailable' as const,report:null};
      if(snapshot.period.fromMs!==r.fromMs||snapshot.period.toMs!==r.toMs)throw conflict('invalid_downtime_snapshot');
      const observed=snapshot.evidence.filter(o=>o.confirmed&&o.state==='down');
      const result=await acl.causes(q,actor,r,observed);
      try{
        const report=summarizeFleetDowntimeCauses({organizationId:r.organizationId,period,members:snapshot.members,
          evidence:snapshot.evidence,causes:result.items,causeCoverageComplete:result.complete});
        return {scope:r,status:'available' as const,reason:null,report};
      }catch{throw conflict('invalid_downtime_snapshot');}
    });
  }
}
