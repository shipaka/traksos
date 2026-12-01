import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {ComponentScope,ComponentEvent} from '../domain/fleetComponentLifecycle.ts';
import {projectComponentReplacementHistory} from '../domain/fleetComponentReplacementHistory.ts';
import {decodeFleetComponentEvents} from './fleetComponentStore.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const ms=z.number().int().safe().nonnegative();
const request=z.object({organizationId:id,vehicleId:id,fromMs:ms,toMs:ms}).strict()
  .refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
export type ComponentReplacementRequest=z.infer<typeof request>;
type Row=Parameters<typeof decodeFleetComponentEvents>[0][number];
export interface ComponentReplacementAuthorization{
  /** Check current active organization membership and this vehicle in the same DB snapshot. */
  read(q:Queryable,actor:AuthUser,scope:ComponentScope):Promise<void>;
  /** Must establish authority to see ALL historical vehicle events and their exact
   * repair/inspection evidence references, including before the requested period.
   * Current vehicle membership alone is not sufficient after transfer.
   * False means no counts, no IDs and no partial history.
   */
  verifyHistory(q:Queryable,actor:AuthUser,request:ComponentReplacementRequest,events:readonly ComponentEvent[]):Promise<boolean>;
}
export class FleetComponentReplacementReport{
  constructor(private readonly db:Db,private readonly acl?:ComponentReplacementAuthorization,
    private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success||actor.roles.includes('driver'))
      throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_component_history_period');
    const r=p.data,scope={organizationId:r.organizationId,vehicleId:r.vehicleId},acl=this.acl;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,scope);
      const unavailable=(reason:'no_recorded_stream'|'history_limit'|'history_authority_unavailable')=>
        ({status:'unavailable' as const,reason,report:null});
      const params=[scope.organizationId,scope.vehicleId];
      const stream=await q.one<{vehicle_id:string}>(`select vehicle_id from fleet_component_streams
        where organization_id=$1 and vehicle_id=$2`,params);
      if(!stream)return unavailable('no_recorded_stream');
      if(stream.vehicle_id!==scope.vehicleId)throw conflict('invalid_component_scope');
      const rows=await q.query<Row>(`select sequence,event_id,actor_id,recorded_at_ms,payload from fleet_component_events
        where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001`,params);
      if(rows.length>10000)return unavailable('history_limit');
      if(!rows.length)throw conflict('invalid_component_history');
      const events=decodeFleetComponentEvents(rows);
      if(await acl.verifyHistory(q,actor,r,events)!==true)return unavailable('history_authority_unavailable');
      try{
        const report=projectComponentReplacementHistory(scope,events,{fromMs:r.fromMs,toMs:r.toMs},now);
        return {status:'available' as const,reason:null,report};
      }catch{throw conflict('invalid_component_history');}
    });
  }
}
