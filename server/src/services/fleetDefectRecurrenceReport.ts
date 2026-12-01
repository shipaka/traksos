import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {decodeFleetDefectEvents,type DefectStoredEvent} from './fleetDefectStore.ts';
import {defectEpisodes,findFleetDefectRecurrences,type Episode,type VerifiedEpisodeIdentity} from '../domain/fleetDefectRecurrence.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,vehicleId:id,fromMs:z.number().int().safe().nonnegative(),
  toMs:z.number().int().safe().positive()}).strict().refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
export type RecurrenceRequest=z.infer<typeof request>;
// Explicit full-history grant, not merely current vehicle access. Verify
// organizational ownership epochs and transferred-history permissions.
// Identity source must resolve the exact episode from the existing verified
// diagnostics/technical records. No free-text matching, no fake code for
// missing data, no cross-company source. Return only verified identities.
export interface FleetRecurrenceAuthorization{
  read(q:Queryable,actor:AuthUser,r:RecurrenceRequest):Promise<{complete:boolean}>;
  identities(q:Queryable,actor:AuthUser,r:RecurrenceRequest,episodes:readonly Episode[]):Promise<{
    complete:boolean;items:readonly VerifiedEpisodeIdentity[]}>;
}
type Row=DefectStoredEvent&{defect_id:string};
export class FleetDefectRecurrenceReport{
  constructor(private readonly db:Db,private readonly acl?:FleetRecurrenceAuthorization,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_recurrence_period');
    const r=p.data,acl=this.acl;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const coverage=await acl.read(q,actor,r);
      if(typeof coverage.complete!=='boolean')throw conflict('invalid_recurrence_coverage');
      // Read the whole authorized history, including episodes before the
      // display period, otherwise prior confirmed repair would be missed.
      const params=[r.organizationId,r.vehicleId];
      const keys=await q.query<{defect_id:string}>(`select defect_id from fleet_defects
        where organization_id=$1 and vehicle_id=$2 order by defect_id limit 5001`,params);
      const unavailable=()=>({scope:r,status:'unavailable' as const,reason:'history_limit' as const,report:null});
      if(keys.length>5000)return unavailable();
      const streams=new Map<string,DefectStoredEvent[]>();
      for(const k of keys){
        if(!id.safeParse(k.defect_id).success||streams.has(k.defect_id))throw conflict('invalid_recurrence_history');
        streams.set(k.defect_id,[]);
      }
      const rows=await q.query<Row>(`select defect_id,sequence,event_id,actor_id,at_ms,payload from fleet_defect_events
        where organization_id=$1 and vehicle_id=$2 order by defect_id,sequence limit 100001`,params);
      if(rows.length>100000)return unavailable();
      for(const row of rows){
        const stream=streams.get(row.defect_id);
        if(!stream)throw conflict('invalid_recurrence_history');
        stream.push(row);
      }
      const histories=keys.map(k=>({key:{ownerId:r.organizationId,vehicleId:r.vehicleId,defectId:k.defect_id},
        events:decodeFleetDefectEvents(streams.get(k.defect_id)!)}));
      let episodes:Episode[];
      try{episodes=defectEpisodes(histories,r.organizationId,r.vehicleId,now);}
      catch{throw conflict('invalid_recurrence_history');}
      const verified=await acl.identities(q,actor,r,episodes);
      if(typeof verified.complete!=='boolean')throw conflict('invalid_recurrence_coverage');
      try{
        const report=findFleetDefectRecurrences({...r,asOfMs:now,histories,identities:verified.items,complete:coverage.complete&&verified.complete});
        return {scope:r,status:'available' as const,reason:null,report};
      }catch{throw conflict('invalid_recurrence_snapshot');}
    });
  }
}
