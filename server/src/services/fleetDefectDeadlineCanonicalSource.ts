import type {Queryable} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import type {DefectDeadlineSource} from './fleetDefectDeadlineReport.ts';
import type {FleetDefectDeadlineAuthority} from './fleetDefectDeadlineAuthority.ts';

type Scope={organizationId:string;audience:'owner'|'mechanic';period:unknown};
export interface DeadlineCanonicalGrants{
  defectRegistry(q:Queryable,actor:AuthUser,request:Scope,vehicleIds:readonly string[]):Promise<boolean>;
  procurementAggregate(q:Queryable,actor:AuthUser,organizationId:string):Promise<boolean>;
}
// Integration supplies grants => new FleetTechnicalWorkspaceSqlSource(grants)
// from #342. No parallel event decoder, schema, registry or fake grant.
export type DeadlineCanonicalFactory=(grants:DeadlineCanonicalGrants)=>DefectDeadlineSource;
const sorted=(ids:readonly string[])=>[...ids].sort();
const safeActor=(a:AuthUser):AuthUser=>({id:a.id,phone:a.phone,name:a.name,roles:[...a.roles],status:a.status,owner_id:a.owner_id});
export function createCanonicalDefectDeadlineSource(factory:DeadlineCanonicalFactory,authority:FleetDefectDeadlineAuthority):DefectDeadlineSource{
  return {async read(q,actor,request,now){
    const scope={organizationId:request.organizationId,audience:request.audience};
    const {cohort}=await authority.authorized(q,actor,scope);
    const ids=sorted(cohort.vehicles.map(v=>v.vehicleId));
    let live=true,checks=0,passed=false;
    const grants:DeadlineCanonicalGrants={
      async defectRegistry(actualQ,a,r,vehicles){
        if(!live||++checks!==1||actualQ!==q||a.id!==actor.id||r.organizationId!==scope.organizationId||
          r.audience!==scope.audience||r.period!==null||!Array.isArray(vehicles)||
          JSON.stringify(sorted(vehicles))!==JSON.stringify(ids))throw forbidden();
        // Authority already checked the exact full cohort in this transaction;
        // never infer technical-data grants from canonical vehicle membership.
        passed=true;return true;
      },
      async procurementAggregate(){return false;}
    };
    try{
      const source=factory(grants);
      const result=await source.read(q,safeActor(actor),{...scope,period:null},now);
      if(checks!==1||!passed)throw forbidden();
      // Extra #342 planning/purchases/readiness/owner overview never leave
      // this adapter; return only the structural deadline contract.
      const s=result.snapshot;
      return {authorizedAudience:result.authorizedAudience,snapshot:{
        organizationId:s.organizationId,audience:s.audience,asOfMs:s.asOfMs,
        vehicles:s.vehicles,defects:s.defects}};
    }finally{live=false;}
  }};
}
