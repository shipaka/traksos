import type {Db,Queryable} from '../db/index.ts';
import {forbidden,type AuthUser,type AuthedCtx,type Router} from './router.ts';
import {registerPartFailureReportRoutes} from './partFailureReportRoutes.ts';
import {decodeFleetComponentEvents} from '../services/fleetComponentStore.ts';
import {readFleetTechnicalVehicleCohort} from '../services/fleetTechnicalWorkspaceSqlSource.ts';
import {PartFailurePgReader,type FailurePgDependencies} from '../services/partFailurePgReader.ts';
import {PartFailureComponentSource} from '../services/partFailureComponentSource.ts';
import {PartFailureReport,type PartFailureReportConfig} from '../services/partFailureReport.ts';
import {PartFailurePublication,type PublicationAuthority} from '../services/partFailurePublication.ts';
import {PartFailurePolicyReport,type ApprovedFailureReport} from '../services/partFailurePolicyReport.ts';

export interface PartFailureModuleOptions {
  enabled:boolean;
  reports:readonly ApprovedFailureReport[];
  privacy:PartFailureReportConfig;
  evidence:Omit<FailurePgDependencies,'currentOwnerCohort'|'decode'>;
  publication:PublicationAuthority;
  /** Resolve permitted policy IDs in the same read-only connection.
   * Check legal ownership epoch and historical/technical grants. */
  visibleReportIds(q:Queryable,actor:AuthUser,scopeId:string,reports:readonly ApprovedFailureReport[]):Promise<readonly string[]|null>;
  /** Must verify actual bearer and live session + exact organization access.
   * Do not substitute actor.id or request JSON for session verification. */
  verifyRequest(ctx:AuthedCtx,scopeId:string):Promise<boolean>;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const owner=(actor:AuthUser)=>actor.status==='active'&&actor.owner_id===null&&actor.roles.length===1&&actor.roles[0]==='client'&&uuid(actor.id);
async function currentOwner(q:Queryable,actor:AuthUser,scopeId:string){
  if(!owner(actor)||!uuid(scopeId))throw forbidden();
  const result=await readFleetTechnicalVehicleCohort(q,actor,{organizationId:scopeId,audience:'owner'});
  if(!result.complete)throw forbidden();
}

/** Single composition point for the staged #345/P9-13 module.
 * No default provider, fallback budget, catalog, or active registration.
 * Actual schema, session authority and historical proof are prerequisites. */
export function registerPartFailureModule(router:Router,db:Db,options?:PartFailureModuleOptions){
  if(options?.enabled!==true)return;
  const o=options;
  if(db.driver!=='pg'||!o.evidence||!o.publication||
    typeof o.evidence.historicalGrant!=='function'||typeof o.evidence.verifyRevision!=='function'||
    typeof o.evidence.proofs!=='function'||typeof o.publication.authorize!=='function'||
    typeof o.visibleReportIds!=='function'||typeof o.verifyRequest!=='function')
    throw new Error('missing_part_failure_module_authority');
  const pg=new PartFailurePgReader(db,{
    historicalGrant:(q,a,s,p,c)=>o.evidence.historicalGrant(q,a,s,p,c),
    verifyRevision:(q,a,s,r)=>o.evidence.verifyRevision(q,a,s,r),
    proofs:(q,a,s,p,c,e)=>o.evidence.proofs(q,a,s,p,c,e),
    currentOwnerCohort:readFleetTechnicalVehicleCohort,
    decode:decodeFleetComponentEvents,
  });
  const reader=new PartFailureReport(new PartFailureComponentSource(pg),o.privacy);
  const publication=new PartFailurePublication(db,{authorize:async(q,a,s,r,phase,id)=>{
    await currentOwner(q,a,s);
    return o.publication.authorize(q,a,s,r,phase,id);
  }});
  const service=new PartFailurePolicyReport(o.reports,reader,publication);
  registerPartFailureReportRoutes(router,{enabled:true,service,
    verifyRequest:async(ctx,scopeId)=>owner(ctx.user)&&uuid(scopeId)&&await o.verifyRequest(ctx,scopeId)===true,
    discovery:{visibleReportIds:(a,s,reports)=>db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await currentOwner(q,a,s);
      return o.visibleReportIds(q,a,s,reports);
    })}});
}
