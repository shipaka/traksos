import type {Db,Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';
import type {ComponentEvent,ComponentScope} from '../domain/fleetComponentLifecycle.ts';
import type {FailureCohortPolicy} from '../domain/partFailureCohort.ts';
import {failureCutoffMs,type ComponentFailureStream,type InstallationProof} from '../domain/partFailureComponentBridge.ts';
import type {AuthorizedComponentFailureSnapshot,ComponentFailureEvidenceReader} from './partFailureComponentSource.ts';

export interface ComponentStoredRow {
  sequence:number;event_id:string;actor_id:string;recorded_at_ms:string|number;payload:unknown;
}
type Coverage='complete'|'partial'|'unavailable';
export interface FailureHistoricalGrant {
  accessRevision:string;
  coverage:Coverage;
  vehicleIds:readonly string[];
}
export interface FailurePgDependencies {
  /** Inject canonical readFleetTechnicalVehicleCohort with audience owner.
   * Current membership is a necessary restriction, NOT historical coverage. */
  currentOwnerCohort(q:Queryable,actor:AuthUser,request:{organizationId:string;audience:'owner'}):
    Promise<{complete:boolean;items:readonly {vehicleId:string}[]}>;
  /** Authorize the complete historical cohort and technical evidence.
   * Revision must bind the live bearer/session, organization, policy grants,
   * historical ownership and all revocation epochs. No remote calls. */
  historicalGrant(q:Queryable,actor:AuthUser,scopeId:string,policy:FailureCohortPolicy,cutoffMs:number):
    Promise<FailureHistoricalGrant|null>;
  /** Bind revision to its original complete scope and revalidate it freshly. */
  verifyRevision(q:Queryable,actor:AuthUser,scopeId:string,revision:string):Promise<boolean>;
  /** Inject exact existing decodeFleetComponentEvents; no parallel decoder. */
  decode(rows:readonly ComponentStoredRow[]):ComponentEvent[];
  /** Independently verify all relevant installation IDs, catalog mappings,
   * observations and odometer epochs at this cutoff, in the same transaction. */
  proofs(q:Queryable,actor:AuthUser,scope:ComponentScope,policy:FailureCohortPolicy,
    cutoffMs:number,events:readonly ComponentEvent[]):Promise<{coverage:Coverage;proofs:readonly InstallationProof[]}>;
}
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const uuid=(s:unknown):s is string=>typeof s==='string'&&UUID.test(s);
const allowed=(a:AuthUser)=>a.status==='active'&&a.owner_id===null&&a.roles.length===1&&a.roles[0]==='client'&&uuid(a.id);
const revision=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=512&&s===s.trim();
const MAX_VEHICLES=5000,MAX_EVENTS=100000,MAX_STREAM_EVENTS=10000;
const invalid=():never=>{throw conflict('invalid_failure_pg_snapshot');};
function checkedIds(ids:readonly string[]){
  if(!Array.isArray(ids)||ids.length>MAX_VEHICLES||!ids.every(uuid)||new Set(ids).size!==ids.length)invalid();
  return new Set(ids);
}

export class PartFailurePgReader implements ComponentFailureEvidenceReader {
  constructor(private readonly db:Db,private readonly deps:FailurePgDependencies){}
  async readAuthorized(actor:AuthUser,scopeId:string,policy:FailureCohortPolicy,cutoffMs:number):
    Promise<AuthorizedComponentFailureSnapshot|null>{
    if(this.db.driver!=='pg'||!allowed(actor)||!uuid(scopeId)||cutoffMs!==failureCutoffMs(policy.asOf))return null;
    const d=this.deps;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const current=await d.currentOwnerCohort(q,actor,{organizationId:scopeId,audience:'owner'});
      const grant=await d.historicalGrant(q,actor,scopeId,policy,cutoffMs);
      if(!grant||!revision(grant.accessRevision))return null;
      const base={scopeId,actorId:actor.id,accessRevision:grant.accessRevision,cutoffMs};
      const missing=(coverage:'partial'|'unavailable'):AuthorizedComponentFailureSnapshot=>
        ({...base,coverage,expectedVehicleIds:[],streams:[]});
      if(grant.coverage!=='complete')return missing(grant.coverage==='partial'?'partial':'unavailable');
      if(!current.complete)return missing('partial');
      const live=checkedIds(current.items.map(v=>v.vehicleId)),expected=checkedIds(grant.vehicleIds);
      // First release deliberately excludes historical vehicles no longer in
      // the live owner cohort. Never silently drop them from the denominator.
      if([...expected].some(v=>!live.has(v)))return missing('partial');
      const ids=[...expected].sort();
      if(!ids.length)return {...base,coverage:'complete',expectedVehicleIds:[],streams:[]};
      const keys=await q.query<{vehicle_id:string}>(`select vehicle_id from fleet_component_streams
        where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id limit $3`,
        [scopeId,ids,MAX_VEHICLES+1]);
      const present=new Set<string>();
      for(const row of keys){
        if(!expected.has(row.vehicle_id)||present.has(row.vehicle_id))invalid();
        present.add(row.vehicle_id);
      }
      if(present.size!==expected.size)return missing('partial');
      const rows=await q.query<ComponentStoredRow&{vehicle_id:string}>(`select vehicle_id,sequence,event_id,actor_id,recorded_at_ms,payload
        from fleet_component_events where organization_id=$1 and vehicle_id=any($2::uuid[])
        and recorded_at_ms <= $3 order by vehicle_id,sequence limit $4`,
        [scopeId,ids,cutoffMs,MAX_EVENTS+1]);
      if(rows.length>MAX_EVENTS)return missing('partial');
      const groups=new Map(ids.map(v=>[v,[] as ComponentStoredRow[]]));
      for(const row of rows){
        const group=groups.get(row.vehicle_id);
        if(!group)throw conflict('invalid_failure_pg_snapshot');
        if(group.length>=MAX_STREAM_EVENTS)return missing('partial');
        if(!Number.isSafeInteger(Number(row.recorded_at_ms))||Number(row.recorded_at_ms)<0||
          Number(row.recorded_at_ms)>cutoffMs||row.sequence!==group.length+1)invalid();
        group.push(row);
      }
      const streams:ComponentFailureStream[]=[];
      for(const vehicleId of ids){
        const stored=groups.get(vehicleId)!;
        // A stream created after the cutoff is not proof of no earlier mount.
        if(!stored.length)return missing('partial');
        const events=d.decode(stored);
        if(events.length!==stored.length||events.some((e,i)=>e.id!==stored[i].event_id||
          e.actorId!==stored[i].actor_id||e.recordedAtMs!==Number(stored[i].recorded_at_ms)))invalid();
        const scope={organizationId:scopeId,vehicleId};
        const verified=await d.proofs(q,actor,scope,policy,cutoffMs,events);
        if(verified.coverage!=='complete')return missing(verified.coverage==='partial'?'partial':'unavailable');
        streams.push({scope,coverage:'complete',events,proofs:verified.proofs});
      }
      return {...base,coverage:'complete',expectedVehicleIds:ids,streams};
    });
  }
  async stillAuthorized(actor:AuthUser,scopeId:string,accessRevision:string){
    if(this.db.driver!=='pg'||!allowed(actor)||!uuid(scopeId)||!revision(accessRevision))return false;
    // New transaction, not the original snapshot; revocations between reads
    // must be checked by the canonical live revision provider.
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const current=await this.deps.currentOwnerCohort(q,actor,{organizationId:scopeId,audience:'owner'});
      if(!current.complete)return false;
      checkedIds(current.items.map(v=>v.vehicleId));
      return await this.deps.verifyRevision(q,actor,scopeId,accessRevision)===true;
    });
  }
}
