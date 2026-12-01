import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import type {TimeWindow,ReadinessEvidence,FleetMemberWindow} from '../domain/fleetTechnicalReadiness.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const ms=z.number().int().safe().nonnegative();
const note=z.string().trim().min(1).max(2000);
const scope=z.object({organizationId:id,vehicleId:id,observationId:id}).strict();
const interval=z.object({fromMs:ms,toMs:ms,state:z.enum(['ready','down']),
  sourceType:z.enum(['inspection','repair_record','operator_observation']),sourceRef:id,reason:note}).strict()
  .refine(v=>v.toMs>v.fromMs&&v.toMs-v.fromMs<=366*86400000);
const action=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('recorded'),observation:interval}).strict(),
  z.object({kind:z.literal('confirmed'),basis:note}).strict(),
  z.object({kind:z.literal('withdrawn'),reason:note}).strict(),
]);
const command=z.object({eventId:id,expectedVersion:z.number().int().min(0).max(3),action}).strict();
export type ReadinessObservationScope=z.infer<typeof scope>;
export type Observation=z.infer<typeof interval>;
export type ObservationAction=z.infer<typeof action>;
type Event=ObservationAction&{eventId:string;actorId:string;atMs:number};
type Stored={sequence:number;event_id:string;actor_id:string;at_ms:string|number;payload:unknown};
const args=(s:ReadinessObservationScope)=>[s.organizationId,s.vehicleId,s.observationId];
export interface ReadinessObservationAuthorization{
  read(q:Queryable,actor:AuthUser,s:ReadinessObservationScope):Promise<void>;
  list?(q:Queryable,actor:AuthUser,s:{organizationId:string;vehicleId:string;fromMs:number;toMs:number}):Promise<void>;
  record(q:Queryable,actor:AuthUser,s:ReadinessObservationScope,o:Observation):Promise<void>;
  // Must independently validate the exact source record, observed state,
  // historical vehicle membership, time bounds and authority to confirm.
  // An order status or a closed defect alone is not evidence.
  confirm(q:Queryable,actor:AuthUser,s:ReadinessObservationScope,o:Observation,basis:string):Promise<void>;
  withdraw(q:Queryable,actor:AuthUser,s:ReadinessObservationScope,reason:string):Promise<void>;
}
export function projectReadinessObservation(rows:readonly Stored[],now:number){
  if(!Number.isSafeInteger(now)||now<0||rows.length<1||rows.length>3)throw conflict('invalid_readiness_history');
  let previous=-1,observation:Observation|null=null,state:'recorded'|'confirmed'|'withdrawn'='recorded';
  const events:Event[]=[],ids=new Set<string>();
  for(const [i,r] of rows.entries()){
    const parsed=action.safeParse(r.payload),at=Number(r.at_ms);
    if(!parsed.success||r.sequence!==i+1||!id.safeParse(r.actor_id).success||!id.safeParse(r.event_id).success||
      ids.has(r.event_id)||!Number.isSafeInteger(at)||at<0||at<previous||at>now)throw conflict('invalid_readiness_history');
    const a=parsed.data;ids.add(r.event_id);previous=at;
    if(a.kind==='recorded'){
      if(i!==0||a.observation.toMs>at)throw conflict('invalid_readiness_history');
      observation=a.observation;
    }else if(a.kind==='confirmed'){
      if(!observation||state!=='recorded'||i!==1)throw conflict('invalid_readiness_history');
      state='confirmed';
    }else{
      if(!observation||i===0||state==='withdrawn')throw conflict('invalid_readiness_history');
      state='withdrawn';
    }
    events.push({...a,eventId:r.event_id,actorId:r.actor_id,atMs:at});
  }
  if(!observation)throw conflict('invalid_readiness_history');
  return {observation,state,version:rows.length,events,roadworthiness:'not_assessed' as const};
}
export class FleetReadinessEvidenceStore{
  constructor(private readonly db:Db,private readonly acl?:ReadinessObservationAuthorization,private readonly clock:()=>number=Date.now){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=scope.safeParse(input);if(!p.success)throw bad('invalid_readiness_scope');
    return {acl:this.acl,s:p.data};
  }
  private rows(q:Queryable,s:ReadinessObservationScope){
    return q.query<Stored>(`select sequence,event_id,actor_id,at_ms,payload from fleet_readiness_observation_events
      where organization_id=$1 and vehicle_id=$2 and observation_id=$3 order by sequence limit 4`,args(s));
  }
  async read(actor:AuthUser,input:unknown){
    const {acl,s}=this.guard(actor,input);
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,s);
      const rows=await this.rows(q,s);if(!rows.length)throw notFound();
      return {scope:s,...projectReadinessObservation(rows,this.clock())};
    });
  }
  async list(actor:AuthUser,input:unknown){
    if(!this.acl?.list||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=z.object({organizationId:id,vehicleId:id,fromMs:ms,toMs:ms,after:id.nullable().default(null)}).strict().safeParse(input);
    const now=this.clock();
    if(!p.success||p.data.toMs<=p.data.fromMs||p.data.toMs>now||p.data.toMs-p.data.fromMs>31*86400000)throw bad('invalid_observation_list');
    const {after,...s}=p.data,acl=this.acl;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.list!(q,actor,s);
      const keys=await q.query<{observation_id:string;from_ms:string|number;to_ms:string|number;source_type:string;source_ref:string}>(`select observation_id,from_ms,to_ms,source_type,source_ref from fleet_readiness_observations
        where organization_id=$1 and vehicle_id=$2 and from_ms<$4 and to_ms>$3
          and ($5::uuid is null or observation_id>$5::uuid) order by observation_id limit 21`,
        [s.organizationId,s.vehicleId,s.fromMs,s.toMs,after]);
      const page=keys.slice(0,20),items=[];let previous=after;
      for(const row of page){
        if(!id.safeParse(row.observation_id).success||(previous!==null&&row.observation_id<=previous))throw conflict('invalid_readiness_scope');
        previous=row.observation_id;
        const k={organizationId:s.organizationId,vehicleId:s.vehicleId,observationId:row.observation_id};
        await acl.read(q,actor,k);
        const projected=projectReadinessObservation(await this.rows(q,k),now),o=projected.observation;
        if(o.fromMs!==Number(row.from_ms)||o.toMs!==Number(row.to_ms)||o.sourceType!==row.source_type||o.sourceRef!==row.source_ref||
          o.fromMs>=s.toMs||o.toMs<=s.fromMs)throw conflict('invalid_readiness_observation_index');
        items.push({scope:k,...projected});
      }
      return {scope:s,after,items,nextAfter:keys.length>20?page[page.length-1].observation_id:null};
    });
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    const {acl,s}=this.guard(actor,input),p=command.safeParse(raw);
    if(!p.success)throw bad('invalid_readiness_command');
    const c=p.data,params=args(s);
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await acl.read(q,actor,s);
      const rows=await this.rows(q,s),now=this.clock(),old=rows.length?projectReadinessObservation(rows,now):null;
      // Check operation rights even for retries. Never accept a client
      // confirmed flag, author, or recorded time.
      if(c.action.kind==='recorded')await acl.record(q,actor,s,c.action.observation);
      else if(c.action.kind==='confirmed'){
        if(!old)throw notFound();
        await acl.confirm(q,actor,s,old.observation,c.action.basis);
      }else await acl.withdraw(q,actor,s,c.action.reason);
      const existing=rows.find(r=>r.event_id===c.eventId);
      if(existing){
        if(existing.sequence!==c.expectedVersion+1||existing.actor_id!==actor.id.toLowerCase()||
          JSON.stringify(action.parse(existing.payload))!==JSON.stringify(c.action))
          throw conflict('readiness_event_id_reused');
        return {scope:s,...old!,eventId:c.eventId,replayed:true};
      }
      if(rows.length!==c.expectedVersion)throw conflict('readiness_version_changed');
      if(!rows.length&&c.action.kind!=='recorded')throw notFound();
      const next={sequence:rows.length+1,event_id:c.eventId,actor_id:actor.id.toLowerCase(),at_ms:now,payload:c.action};
      const projected=projectReadinessObservation([...rows,next],now);
      if(!rows.length){
        const o=projected.observation;
        await q.query(`insert into fleet_readiness_observations(organization_id,vehicle_id,observation_id,from_ms,to_ms,source_type,source_ref)
          values($1,$2,$3,$4,$5,$6,$7)`,[...params,o.fromMs,o.toMs,o.sourceType,o.sourceRef]);
      }
      await q.query(`insert into fleet_readiness_observation_events(organization_id,vehicle_id,observation_id,sequence,event_id,actor_id,at_ms,payload)
        values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[...params,next.sequence,next.event_id,next.actor_id,next.at_ms,JSON.stringify(next.payload)]);
      return {scope:s,...projected,eventId:c.eventId,replayed:false};
    });
  }
}
type MemberSnapshot={complete:boolean;organizationId:string;members:readonly FleetMemberWindow[]};
// Historical membership comes from the actual ownership/transfer registry.
// Current vehicle list is NOT a valid historical denominator. Adapter
// must establish whole-period coverage (including zero-member periods)
// and authorize access to historical vehicles. No invented intervals.
export interface HistoricalFleetMembership{
  read(q:Queryable,actor:AuthUser,organizationId:string,period:TimeWindow):Promise<MemberSnapshot|null>;
}
export type ConfirmedObservation=ReadinessEvidence&{observationId:string;sourceType:Observation['sourceType'];sourceRef:string};
type EvidenceRow=Stored&{vehicle_id:string;observation_id:string;from_ms:number|string;to_ms:number|string;source_type:string;source_ref:string};
export class FleetReadinessEvidenceSource{
  constructor(private readonly membership?:HistoricalFleetMembership){}
  async read(q:Queryable,actor:AuthUser,organizationId:string,period:TimeWindow,asOfMs:number){
    if(!this.membership||actor.status!=='active'||!id.safeParse(actor.id).success||!id.safeParse(organizationId).success)throw forbidden();
    if(!Number.isSafeInteger(asOfMs)||!Number.isSafeInteger(period.fromMs)||!Number.isSafeInteger(period.toMs)||
      period.fromMs<0||period.toMs<=period.fromMs||period.toMs>asOfMs||period.toMs-period.fromMs>366*86400000)throw bad('invalid_period');
    const m=await this.membership.read(q,actor,organizationId,period);
    if(!m)return null;
    if(m.organizationId!==organizationId)throw forbidden();
    if(!m.complete||m.members.length>50000)return null;
    const ids=[...new Set(m.members.map(v=>v.vehicleId))];
    if(m.members.some(v=>!id.safeParse(v.vehicleId).success||!Number.isSafeInteger(v.fromMs)||
      !Number.isSafeInteger(v.toMs)||v.fromMs<0||v.toMs<=v.fromMs))throw conflict('invalid_historical_membership');
    if(!ids.length)return {period,members:m.members,evidence:[] as ConfirmedObservation[]};
    // Left join detects empty/orphan observation streams instead of silently
    // treating them as no evidence. Scope to authorized historical vehicle IDs.
    const rows=await q.query<EvidenceRow>(`select o.vehicle_id,o.observation_id,o.from_ms,o.to_ms,o.source_type,o.source_ref,
        e.sequence,e.event_id,e.actor_id,e.at_ms,e.payload
      from fleet_readiness_observations o left join fleet_readiness_observation_events e
        on e.organization_id=o.organization_id and e.vehicle_id=o.vehicle_id and e.observation_id=o.observation_id
      where o.organization_id=$1 and o.vehicle_id=any($2::uuid[]) and o.from_ms<$4 and o.to_ms>$3
      order by o.vehicle_id,o.observation_id,e.sequence limit 100001`,[organizationId,ids,period.fromMs,period.toMs]);
    if(rows.length>100000)return null;
    const allowed=new Set(ids),groups=new Map<string,EvidenceRow[]>();
    for(const r of rows){
      if(!allowed.has(r.vehicle_id)||!id.safeParse(r.observation_id).success)throw conflict('invalid_readiness_scope');
      const k=JSON.stringify([r.vehicle_id,r.observation_id]),g=groups.get(k)??[];g.push(r);groups.set(k,g);
    }
    const evidence:ConfirmedObservation[]=[];
    for(const g of groups.values()){
      const p=projectReadinessObservation(g,asOfMs),o=p.observation,first=g[0];
      if(g.some(r=>Number(r.from_ms)!==o.fromMs||Number(r.to_ms)!==o.toMs||r.source_type!==o.sourceType||r.source_ref!==o.sourceRef)||
        o.fromMs>=period.toMs||o.toMs<=period.fromMs)throw conflict('invalid_readiness_observation_index');
      if(p.state==='confirmed')evidence.push({vehicleId:first.vehicle_id,observationId:first.observation_id,sourceType:o.sourceType,sourceRef:o.sourceRef,fromMs:o.fromMs,toMs:o.toMs,state:o.state,confirmed:true});
    }
    return {period,members:m.members,evidence};
  }
}
