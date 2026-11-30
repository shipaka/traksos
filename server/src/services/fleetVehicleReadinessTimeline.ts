import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {fleetVehicleReadinessTimeline,type TimeWindow} from '../domain/fleetTechnicalReadiness.ts';
import type {FleetReadinessEvidenceSource} from './fleetReadinessEvidence.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,vehicleId:id,fromMs:z.number().int().safe().nonnegative(),
  toMs:z.number().int().safe().positive()}).strict().refine(p=>p.toMs>p.fromMs&&p.toMs-p.fromMs<=31*86400000);
// Historical vehicle permission is separate from present-day assignment.
// Source also requires aggregate historical membership/evidence access.
// Initial timeline restricted to an explicitly authorized owner audience.
export interface FleetTimelineAuthorization{
  read(q:Queryable,actor:AuthUser,organizationId:string,vehicleId:string,period:TimeWindow):Promise<void>;
}
export class FleetVehicleReadinessTimelineReport{
  constructor(private readonly db:Db,private readonly source?:FleetReadinessEvidenceSource,
    private readonly acl?:FleetTimelineAuthorization,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.source||!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_timeline_period');
    const {organizationId,vehicleId,fromMs,toMs}=p.data,period={fromMs,toMs},acl=this.acl,source=this.source;
    const scope={organizationId,vehicleId,period};
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,organizationId,vehicleId,period);
      const snapshot=await source.read(q,actor,organizationId,period,now);
      if(!snapshot)return {scope,status:'unavailable' as const,reason:'historical_source_unavailable' as const,timeline:null};
      if(snapshot.period.fromMs!==fromMs||snapshot.period.toMs!==toMs)throw conflict('invalid_timeline_snapshot');
      const members=snapshot.members.filter(m=>m.vehicleId===vehicleId&&m.fromMs<toMs&&m.toMs>fromMs);
      // Do not expose a foreign vehicle or label absence of exposure as ready.
      if(!members.length)throw notFound('ТС не входит в подтверждённый состав за период');
      const evidence=snapshot.evidence.filter(e=>e.vehicleId===vehicleId);
      let timeline;
      try{timeline=fleetVehicleReadinessTimeline(vehicleId,period,members,evidence);}
      catch{throw conflict('invalid_timeline_snapshot');}
      if(timeline.spans.length>2000)return {scope,status:'unavailable' as const,reason:'timeline_limit' as const,timeline:null};
      return {scope,status:'available' as const,reason:null,timeline};
    });
  }
}
