import type {AuthUser} from '../http/router.ts';
import type {FailureCohortPolicy} from '../domain/partFailureCohort.ts';
import {bridgeComponentFailures,failureCutoffMs,type ComponentFailureStream} from '../domain/partFailureComponentBridge.ts';
import type {PartFailureSnapshot,PartFailureSource} from './partFailureReport.ts';

export interface AuthorizedComponentFailureSnapshot {
  scopeId:string;
  actorId:string;
  accessRevision:string;
  cutoffMs:number;
  /** Complete historical cohort, not merely the currently visible vehicles.
   * Includes all candidate vehicles (also those without component records).
   */
  coverage:'complete'|'partial'|'unavailable';
  expectedVehicleIds:readonly string[];
  streams:readonly ComponentFailureStream[];
}
export interface ComponentFailureEvidenceReader {
  /** Authorize organization and every historical stream/evidence in one
   * read-only snapshot. Resolve independently verified catalog identity,
   * work/inspection proofs and odometer epochs. No caller-supplied rows.
   * If a stream is missing or ownership/evidence cannot be established,
   * return partial/unavailable, never substitute an empty complete set.
   */
  readAuthorized(actor:AuthUser,scopeId:string,policy:FailureCohortPolicy,cutoffMs:number):
    Promise<AuthorizedComponentFailureSnapshot|null>;
  stillAuthorized(actor:AuthUser,scopeId:string,accessRevision:string):Promise<boolean>;
}
export class PartFailureComponentSource implements PartFailureSource{
  constructor(private readonly reader:ComponentFailureEvidenceReader,private readonly clock:()=>number=Date.now){}
  async readAuthorized(actor:AuthUser,scopeId:string,policy:FailureCohortPolicy):Promise<PartFailureSnapshot|null>{
    if(actor.status!=='active'||!actor.roles.includes('client')||actor.roles.includes('driver')||actor.owner_id)return null;
    const cutoff=failureCutoffMs(policy.asOf),now=this.clock();
    // UTC publication day must be finished. No partial current-day publication.
    if(!Number.isSafeInteger(now)||now<=cutoff)return null;
    const snap=await this.reader.readAuthorized(actor,scopeId,policy,cutoff);
    if(!snap||snap.scopeId!==scopeId||snap.actorId!==actor.id||snap.cutoffMs!==cutoff||
      typeof snap.accessRevision!=='string'||!snap.accessRevision)return null;
    const base={scopeId,actorId:actor.id,accessRevision:snap.accessRevision,asOf:policy.asOf};
    if(snap.coverage!=='complete')return {...base,coverage:snap.coverage==='partial'?'partial':'unavailable',histories:[]};
    if(!Array.isArray(snap.expectedVehicleIds)||!Array.isArray(snap.streams)||
      snap.expectedVehicleIds.length>10000||snap.streams.length>10000)throw new Error('invalid_failure_vehicle_cohort');
    const expected=new Set(snap.expectedVehicleIds);
    const supplied=new Set(snap.streams.map(s=>s.scope.vehicleId));
    if(expected.size!==snap.expectedVehicleIds.length||supplied.size!==snap.streams.length||
      snap.streams.some(s=>s.scope.organizationId!==scopeId||!expected.has(s.scope.vehicleId)))
      throw new Error('invalid_failure_vehicle_cohort');
    if(expected.size!==supplied.size)return {...base,coverage:'partial',histories:[]};
    const result=bridgeComponentFailures(scopeId,policy,snap.streams);
    return {...base,coverage:result.coverage,histories:result.coverage==='complete'?result.histories:[]};
  }
  async stillAuthorized(actor:AuthUser,scopeId:string,accessRevision:string){
    return actor.status==='active'&&actor.roles.includes('client')&&!actor.roles.includes('driver')&&
      !actor.owner_id&&await this.reader.stillAuthorized(actor,scopeId,accessRevision)===true;
  }
}
