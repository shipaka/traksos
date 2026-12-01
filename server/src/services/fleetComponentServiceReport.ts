import type {VerifiedServiceCycle} from '../domain/fleetComponentServiceCycles.ts';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {ComponentScope,ComponentEvent} from '../domain/fleetComponentLifecycle.ts';
import {projectComponentServicePlan,type ComponentServicePolicy,type VerifiedComponentOdometer} from '../domain/fleetComponentServicePlan.ts';
import {decodeFleetComponentEvents} from './fleetComponentStore.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,vehicleId:id}).strict();
type Row=Parameters<typeof decodeFleetComponentEvents>[0][number];
export interface ComponentServiceEvidence {
  scope:ComponentScope;
  /** Complete policy inventory, not inferred from absence of records. */
  coverage:'complete'|'partial'|'unavailable';
  policies:readonly ComponentServicePolicy[];
  odometer:VerifiedComponentOdometer|null;
  /** Omitted only for legacy mount-only source. Enabled sources must supply complete chains. */
  cycleHistory?:{coverage:'complete'|'partial'|'unavailable';cycles:readonly VerifiedServiceCycle[]};
}
export interface ComponentServiceAuthority {
  read(q:Queryable,actor:AuthUser,scope:ComponentScope):Promise<void>;
  /** Must verify historical vehicle ownership and source rights over all
   * events, exact policy/installation identity and odometer continuity.
   * No authority is derived from the caller or current vehicle alone. */
  evidence(q:Queryable,actor:AuthUser,scope:ComponentScope,events:readonly ComponentEvent[],asOfMs:number):Promise<ComponentServiceEvidence|null>;
}
/** Reuse the canonical component reader inside a caller-owned transaction.
 * Caller must establish the same read-only PG snapshot (or write locks for
 * notification delivery); the authority still verifies every vehicle.
 * No nested transaction or independently timed projection. */
export async function readComponentServicePlanInSnapshot(q:Queryable,actor:AuthUser,scope:ComponentScope,
  authority:ComponentServiceAuthority,now:number,maxReadingAgeMs:number,requireVerifiedCycles=true){
  if(actor.status!=='active'||actor.roles.includes('driver')||!id.safeParse(actor.id).success||
    !request.safeParse(scope).success)throw forbidden();
  if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(maxReadingAgeMs)||maxReadingAgeMs<=0)
    throw bad('invalid_component_service_scope');
  await authority.read(q,actor,scope);
  const unavailable=(reason:'no_recorded_stream'|'history_limit'|'evidence_unavailable')=>({status:'unavailable' as const,reason,report:null});
  const args=[scope.organizationId,scope.vehicleId];
  const stream=await q.one<{vehicle_id:string}>(`select vehicle_id from fleet_component_streams where organization_id=$1 and vehicle_id=$2`,args);
  if(!stream)return unavailable('no_recorded_stream');
  if(stream.vehicle_id!==scope.vehicleId)throw conflict('invalid_component_scope');
  const rows=await q.query<Row>(`select sequence,event_id,actor_id,recorded_at_ms,payload from fleet_component_events
    where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001`,args);
  if(rows.length>10000)return unavailable('history_limit');
  if(!rows.length)throw conflict('invalid_component_history');
  const events=decodeFleetComponentEvents(rows);
  const evidence=await authority.evidence(q,actor,scope,events,now);
  if(!evidence)return unavailable('evidence_unavailable');
  if(evidence.scope.organizationId!==scope.organizationId||evidence.scope.vehicleId!==scope.vehicleId)throw forbidden();
  if(evidence.coverage!=='complete'||(requireVerifiedCycles&&!evidence.cycleHistory)||
    (evidence.cycleHistory&&evidence.cycleHistory.coverage!=='complete'))return unavailable('evidence_unavailable');
  try{
    const report=projectComponentServicePlan({scope,events,asOfMs:now,policies:evidence.policies,odometer:evidence.odometer,maxReadingAgeMs,cycles:evidence.cycleHistory?.cycles});
    return {status:'available' as const,reason:null,report};
  }catch{throw conflict('invalid_component_service_evidence');}
}

export class FleetComponentServiceReport {
  constructor(private readonly db:Db,private readonly authority?:ComponentServiceAuthority,
    private readonly maxReadingAgeMs?:number,private readonly clock:()=>number=Date.now,
    private readonly requireVerifiedCycles=false){}
  async read(actor:AuthUser,input:unknown){
    if(!this.authority||this.maxReadingAgeMs===undefined||actor.status!=='active'||
      !id.safeParse(actor.id).success||actor.roles.includes('driver'))throw forbidden();
    if(!Number.isSafeInteger(this.maxReadingAgeMs)||this.maxReadingAgeMs<=0)throw new Error('invalid_component_reading_age');
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||now<0)throw bad('invalid_component_service_scope');
    const scope=p.data,authority=this.authority,maxReadingAgeMs=this.maxReadingAgeMs;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return readComponentServicePlanInSnapshot(q,actor,scope,authority,now,maxReadingAgeMs,this.requireVerifiedCycles);
    });
  }
}
