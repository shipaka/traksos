import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {FleetReportingUnitStore} from './fleetReportingUnitStore.ts';
import type {FleetReadinessEvidenceSource} from './fleetReadinessEvidence.ts';
import type {ReportingUnitProjection} from '../domain/fleetReportingUnits.ts';
import type {FleetMemberWindow} from '../domain/fleetTechnicalReadiness.ts';
import {summarizeReportingUnitReadiness} from '../domain/fleetReportingUnitReadiness.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,fromMs:z.number().int().safe().nonnegative(),toMs:z.number().int().safe().positive(),
  level:z.enum(['primary','branch','base','group'])}).strict().refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
export type UnitReadinessRequest=z.infer<typeof request>;
export interface UnitReadinessAuthorization{
  read(q:Queryable,actor:AuthUser,r:UnitReadinessRequest):Promise<void>;
  // Verify that every recorded assignment used within exposure is valid
  // for that ownership epoch, including vehicles leaving and rejoining.
  // A stale pre-transfer assignment is NOT evidence of a current unit.
  // Unknown/unassigned periods may remain; return false if continuity
  // cannot be established. No new access rights are granted here.
  verifyAttribution(q:Queryable,actor:AuthUser,r:UnitReadinessRequest,registry:ReportingUnitProjection,members:readonly FleetMemberWindow[]):Promise<boolean>;
}
export class FleetReportingUnitReadinessReport{
  constructor(private readonly db:Db,private readonly units?:FleetReportingUnitStore,
    private readonly evidence?:FleetReadinessEvidenceSource,private readonly acl?:UnitReadinessAuthorization,
    private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.units||!this.evidence||!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_unit_readiness_period');
    const r=p.data,units=this.units,evidence=this.evidence,acl=this.acl,period={fromMs:r.fromMs,toMs:r.toMs};
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,r);
      const snapshot=await evidence.read(q,actor,r.organizationId,period,now);
      const unavailable=(reason:'historical_source_unavailable'|'assignment_continuity_unavailable')=>({scope:r,status:'unavailable' as const,reason,report:null});
      if(!snapshot)return unavailable('historical_source_unavailable');
      if(snapshot.period.fromMs!==r.fromMs||snapshot.period.toMs!==r.toMs)throw conflict('invalid_unit_readiness_snapshot');
      const registry=await units.readInTransaction(q,actor,{organizationId:r.organizationId},now);
      if(registry.organizationId!==r.organizationId)throw forbidden();
      if(await acl.verifyAttribution(q,actor,r,registry,snapshot.members)!==true)return unavailable('assignment_continuity_unavailable');
      try{
        const report=summarizeReportingUnitReadiness({organizationId:r.organizationId,period,level:r.level,registry,members:snapshot.members,evidence:snapshot.evidence});
        return {scope:r,status:'available' as const,reason:null,report};
      }catch{throw conflict('invalid_unit_readiness_snapshot');}
    });
  }
}
