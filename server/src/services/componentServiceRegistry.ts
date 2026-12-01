import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import {decodeFleetComponentEvents} from './fleetComponentStore.ts';
import {projectFleetComponents,type ComponentScope,type ComponentEvent} from '../domain/fleetComponentLifecycle.ts';
import {projectVerifiedServiceCycles,type VerifiedServiceCycle} from '../domain/fleetComponentServiceCycles.ts';
import {projectComponentServicePlan,type ComponentServicePolicy,type VerifiedComponentOdometer} from '../domain/fleetComponentServicePlan.ts';
import type {ComponentServiceAuthority,ComponentServiceEvidence} from './fleetComponentServiceReport.ts';
const uuid=z.string().uuid().transform(v=>v.toLowerCase()),ms=z.number().int().safe().nonnegative().max(8640000000000000);
const ref=z.string().trim().min(1).max(200);
const int=z.number().int().safe().nonnegative();
const scopeSchema=z.object({organizationId:uuid,vehicleId:uuid}).strict();
const mountSchema=scopeSchema.extend({componentId:uuid,installationEventId:uuid}).strict();
export type ServiceMount=z.infer<typeof mountSchema>;
const settings=z.object({source:z.enum(['owner_confirmed','manufacturer_document','integration_confirmed']),
  intervalDays:int.positive().max(100000000).nullable(),intervalKm:int.positive().nullable(),leadDays:int,leadKm:int}).strict()
  .refine(p=>(p.intervalDays!==null||p.intervalKm!==null)&&(p.intervalDays===null?p.leadDays===0:p.leadDays<=p.intervalDays)&&
    (p.intervalKm===null?p.leadKm===0:p.leadKm<=p.intervalKm));
const root=z.object({kind:z.literal('policy'),revisionId:uuid,expectedRevisionId:z.null(),settings,sourceRef:ref}).strict();
const advance=z.object({kind:z.literal('service'),revisionId:uuid,expectedRevisionId:uuid,
  repairKind:z.enum(['internal_repair','external_repair']),repairId:uuid}).strict();
const command=z.discriminatedUnion('kind',[root,advance]);
const proof=z.object({kind:z.enum(['internal_repair','external_repair']),repairId:uuid,confirmationRef:ref,
  finishedAtMs:ms,confirmedAtMs:ms,verified:z.literal(true)}).strict();
const mileage=z.object({km:int,verified:z.literal(true),continuousFromPrevious:z.literal(true)}).strict().nullable();
const confirmed=z.object({evidence:proof,baselineMileage:mileage}).strict();
type Command=z.infer<typeof command>;
type Confirmed=z.infer<typeof confirmed>;
type Row={component_id:string;installation_event_id:string;revision_id:string;previous_revision_id:string|null;
  sequence:number;actor_id:string;recorded_at_ms:string|number;command:unknown;proof:unknown};
type Physical=Parameters<typeof decodeFleetComponentEvents>[0][number];
type Chain={mount:ServiceMount;policy:ComponentServicePolicy;sourceRef:string;cycles:VerifiedServiceCycle[];rows:Row[];active:boolean};
const key=(c:string,m:string)=>JSON.stringify([c,m]);
const invalid=():never=>{throw conflict('invalid_component_service_registry');};
const isOwner=(a:AuthUser)=>a.status==='active'&&a.owner_id===null&&a.roles.length===1&&a.roles[0]==='client'&&uuid.safeParse(a.id).success;
export interface ComponentServiceRegistryAuthority{
  /** Exact current and historical legal-epoch scope; for write acquire
   * canonical account/vehicle locks AFTER the common organization lock.
   * Check all recorded evidence and completeness; never trust request proof. */
  authorize(q:Queryable,actor:AuthUser,scope:ComponentScope,mode:'read'|'write'):Promise<void>;
  inventory(q:Queryable,actor:AuthUser,scope:ComponentScope,events:readonly ComponentEvent[],asOfMs:number):Promise<boolean>;
  policy(q:Queryable,actor:AuthUser,mount:ServiceMount,settings:z.infer<typeof settings>,sourceRef:string):Promise<void>;
  confirm(q:Queryable,actor:AuthUser,mount:ServiceMount,previousRevisionId:string,repairKind:'internal_repair'|'external_repair',
    repairId:string,now:number):Promise<Confirmed|null>;
  odometer(q:Queryable,actor:AuthUser,scope:ComponentScope,events:readonly ComponentEvent[],asOfMs:number):Promise<VerifiedComponentOdometer|null>;
}
function mounts(s:ComponentScope,events:readonly ComponentEvent[],now:number){
  const lifecycle=projectFleetComponents(s,events,now),byEvent=new Map(events.map(e=>[e.id,e]));
  const result=new Map<string,{mount:ServiceMount;installedAtMs:number;installedOdometerKm:number|null;end:number|null}>();
  for(const c of lifecycle.items){
    for(let n=0;n<c.episodes.length;n++){
      const e=c.episodes[n];
      if(byEvent.get(e.installedEventId)?.kind!=='installed')continue;
      let last=n;
      while(last+1<c.episodes.length&&c.episodes[last].removedEventId===c.episodes[last+1].installedEventId&&
        byEvent.get(c.episodes[last+1].installedEventId)?.kind==='repositioned')last++;
      result.set(key(c.componentId,e.installedEventId),{mount:{...s,componentId:c.componentId,installationEventId:e.installedEventId},
        installedAtMs:e.installedAtMs,installedOdometerKm:e.installedOdometerKm,end:c.episodes[last].removedAtMs});
    }
  }
  return result;
}
export function decodeServiceRegistry(s:ComponentScope,events:readonly ComponentEvent[],rows:readonly Row[],now:number){
  if(rows.length>10000)invalid();
  const physical=mounts(s,events,now),chains=new Map<string,Chain>(),revisions=new Set<string>();
  for(const r of rows){
    const k=key(r.component_id,r.installation_event_id),m=physical.get(k),c=command.safeParse(r.command),at=Number(r.recorded_at_ms);
    if(!m||!c.success||!uuid.safeParse(r.actor_id).success||!ms.safeParse(at).success||at>now||
      at<m.installedAtMs||(m.end!==null&&at>=m.end)||c.data.revisionId!==r.revision_id||
      c.data.expectedRevisionId!==r.previous_revision_id||revisions.has(r.revision_id))invalid();
    revisions.add(r.revision_id);const x=c.data,prior=chains.get(k);
    if(x.kind==='policy'){
      if(prior||r.sequence!==1||r.proof!==null)invalid();
      chains.set(k,{mount:m.mount,policy:{componentId:m.mount.componentId,installationEventId:m.mount.installationEventId,
        revisionId:x.revisionId,...x.settings},sourceRef:x.sourceRef,cycles:[],rows:[r],active:m.end===null});
    }else{
      const p=confirmed.safeParse(r.proof);
      if(!prior||!p.success||r.sequence!==prior.rows.length+1||r.previous_revision_id!==prior.rows[prior.rows.length-1].revision_id||
        at<Number(prior.rows[prior.rows.length-1].recorded_at_ms)||p.data.evidence.kind!==x.repairKind||
        p.data.evidence.repairId!==x.repairId||(m.end!==null&&p.data.evidence.finishedAtMs>=m.end))invalid();
      prior.cycles.push({...m.mount,previousRevisionId:x.expectedRevisionId,revisionId:x.revisionId,
        rootPolicyRevisionId:prior.policy.revisionId,evidence:{...p.data.evidence,recordedAtMs:at},baselineMileage:p.data.baselineMileage});
      prior.rows.push(r);
    }
  }
  for(const [k,c] of chains)projectVerifiedServiceCycles(s,c.policy,physical.get(k)!,c.cycles,now);
  const active=[...chains.values()].filter(c=>c.active);
  return {chains,active,policies:active.map(c=>c.policy),cycles:active.flatMap(c=>c.cycles)};
}
export async function readServiceRegistryRows(q:Queryable,s:ComponentScope){
  return q.query<Row>(`select component_id,installation_event_id,revision_id,previous_revision_id,sequence,actor_id,recorded_at_ms,command,proof
    from fleet_component_service_revisions where organization_id=$1 and vehicle_id=$2
    order by component_id,installation_event_id,sequence limit 10001`,[s.organizationId,s.vehicleId]);
}
export class ComponentServiceRegistry implements ComponentServiceAuthority{
  constructor(private readonly db:Db,private readonly authority:ComponentServiceRegistryAuthority,private readonly clock:()=>number=Date.now){}
  async read(q:Queryable,actor:AuthUser,s:ComponentScope){
    if(this.db.driver!=='pg'||!isOwner(actor)||!scopeSchema.safeParse(s).success)throw forbidden();
    await this.authority.authorize(q,actor,s,'read');
  }
  async evidence(q:Queryable,actor:AuthUser,s:ComponentScope,events:readonly ComponentEvent[],asOfMs:number):Promise<ComponentServiceEvidence|null>{
    await this.read(q,actor,s);
    if(!await this.authority.inventory(q,actor,s,events,asOfMs))return null;
    const r=decodeServiceRegistry(s,events,await readServiceRegistryRows(q,s),asOfMs);
    return {scope:s,coverage:'complete',policies:r.policies,cycleHistory:{coverage:'complete',cycles:r.cycles},
      odometer:await this.authority.odometer(q,actor,s,events,asOfMs)};
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    if(this.db.driver!=='pg'||!isOwner(actor))throw forbidden();
    const p=mountSchema.safeParse(input),v=command.safeParse(raw);
    if(!p.success||!v.success)throw bad('invalid_component_service_command');
    const m=p.data,c=v.data,s={organizationId:m.organizationId,vehicleId:m.vehicleId};
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await this.authority.authorize(q,actor,s,'write');
      const now=this.clock();
      if(!ms.safeParse(now).success)throw conflict('invalid_service_clock');
      const stream=await q.one('select vehicle_id from fleet_component_streams where organization_id=$1 and vehicle_id=$2 for update',
        [s.organizationId,s.vehicleId]);
      if(!stream)throw notFound();
      const events=decodeFleetComponentEvents(await q.query<Physical>(`select sequence,event_id,actor_id,recorded_at_ms,payload
        from fleet_component_events where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001`,[s.organizationId,s.vehicleId]));
      if(!events.length||!await this.authority.inventory(q,actor,s,events,now))throw conflict('component_service_evidence_unavailable');
      const all=await readServiceRegistryRows(q,s),r=decodeServiceRegistry(s,events,all,now),k=key(m.componentId,m.installationEventId);
      const old=all.find(x=>x.revision_id===c.revisionId);
      if(old){
        if(old.component_id!==m.componentId||old.installation_event_id!==m.installationEventId||old.actor_id!==actor.id||
          JSON.stringify(command.parse(old.command))!==JSON.stringify(c))throw conflict('component_service_revision_reused');
        return {revisionId:c.revisionId,replayed:true};
      }
      const physical=mounts(s,events,now).get(k);
      if(!physical||physical.end!==null)throw conflict('component_mount_not_current');
      const chain=r.chains.get(k),previous=chain?.rows[chain.rows.length-1].revision_id??null;
      if(c.expectedRevisionId!==previous||(c.kind==='policy'&&chain)||(c.kind==='service'&&!chain))
        throw conflict('component_service_revision_changed');
      let confirmedProof:Confirmed|null=null;
      if(c.kind==='policy')await this.authority.policy(q,actor,m,c.settings,c.sourceRef);
      else{
        const result=confirmed.safeParse(await this.authority.confirm(q,actor,m,c.expectedRevisionId,c.repairKind,c.repairId,now));
        if(!result.success)throw conflict('confirmed_component_service_required');
        confirmedProof=result.data;
      }
      const next:Row={component_id:m.componentId,installation_event_id:m.installationEventId,revision_id:c.revisionId,
        previous_revision_id:c.expectedRevisionId,sequence:(chain?.rows.length??0)+1,actor_id:actor.id,recorded_at_ms:now,
        command:c,proof:confirmedProof};
      const nextState=decodeServiceRegistry(s,events,[...all,next].sort((a,b)=>a.component_id.localeCompare(b.component_id)||
        a.installation_event_id.localeCompare(b.installation_event_id)||a.sequence-b.sequence),now);
      // Reuse canonical plan validation, including deadline overflow and current mount.
      projectComponentServicePlan({scope:s,events,asOfMs:now,policies:nextState.policies,cycles:nextState.cycles,odometer:null,maxReadingAgeMs:1});
      await q.query(`insert into fleet_component_service_revisions
        (organization_id,vehicle_id,component_id,installation_event_id,revision_id,previous_revision_id,sequence,actor_id,recorded_at_ms,command,proof)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)`,
        [s.organizationId,s.vehicleId,m.componentId,m.installationEventId,c.revisionId,c.expectedRevisionId,next.sequence,actor.id,now,
          JSON.stringify(c),confirmedProof===null?null:JSON.stringify(confirmedProof)]);
      return {revisionId:c.revisionId,replayed:false};
    });
  }
}
