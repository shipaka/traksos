import type {Db} from '../db/index.ts';
import {Router} from '../http/router.ts';
import type {AuthService} from './auth.ts';
import {TECHBASE_CATALOG} from '../domain/techbase.ts';
import {VehicleReferenceService} from './vehicleReference.ts';
import {TechRevisionReadGate} from './techRevisionReadGate.ts';
import type {TechCanonicalPolicy} from './techRevisionAuthority.ts';
import {TechDocumentSearchAuthority} from './techDocumentSearchAuthority.ts';
import {PgTechDocumentSearchAdmission} from './techDocumentSearchAdmission.ts';
import {TechDocumentSearchService} from './techDocumentSearchService.ts';
import {TechDocumentSourceService} from './techDocumentSourceService.ts';
import {registerTechDocumentSearchRoutes} from '../http/techDocumentSearchRoutes.ts';
import {registerTechDocumentSourceRoutes} from '../http/techDocumentSourceRoutes.ts';
import type {TechDocumentIngressGate,TechDocumentIngressLane} from '../http/techDocumentSearchIngress.ts';

export type TechDocumentReleaseEvidence={
  reviewedBuild:boolean;schemaPrivilegesReviewed:boolean;actualRightsProviderVerified:boolean;
  canonicalAccountPolicyVerified:boolean;lockOrderAndRevocationVerified:boolean;
  networkIngressInstalled:boolean;privacyReviewed:boolean;browserAndroidAccepted:boolean;ciGreen:boolean;
};
const fields:readonly (keyof TechDocumentReleaseEvidence)[]=['reviewedBuild','schemaPrivilegesReviewed',
  'actualRightsProviderVerified','canonicalAccountPolicyVerified','lockOrderAndRevocationVerified',
  'networkIngressInstalled','privacyReviewed','browserAndroidAccepted','ciGreen'];
export function approvedTechDocumentRelease(e:TechDocumentReleaseEvidence|null|undefined){
  return !!e&&fields.every(k=>e[k]===true);
}
/** Read-only structural check, not validation of the rights evidence, complete
 * schema, role inheritance, column-level grants or source availability. */
export async function inspectTechDocumentSchema(db:Db){
  if(db.driver!=='pg')return false;
  try{return await db.tx(async q=>{
    const row=await q.one<{ok:boolean}>(`select (current_schema()='public'
      and current_setting('session_replication_role')='origin'
      and not (r.rolsuper or r.rolcreaterole or r.rolbypassrls)
      and to_regclass('public.tech_revision_events') is not null
      and to_regclass('public.tech_document_search_admission') is not null
      and to_regclass('public.vehicle_ref_sources') is not null
      and to_regclass('public.vehicle_ref_snapshots') is not null
      and to_regclass('public.vehicle_ref_brands') is not null
      and to_regclass('public.vehicle_ref_models') is not null
      and has_table_privilege(current_user,to_regclass('public.tech_revision_events'),'SELECT')
      and not has_table_privilege(current_user,to_regclass('public.tech_revision_events'),'UPDATE')
      and not has_table_privilege(current_user,to_regclass('public.tech_revision_events'),'DELETE')
      and not has_table_privilege(current_user,to_regclass('public.tech_revision_events'),'TRUNCATE')
      and has_table_privilege(current_user,to_regclass('public.tech_document_search_admission'),'SELECT')
      and has_table_privilege(current_user,to_regclass('public.tech_document_search_admission'),'INSERT')
      and has_table_privilege(current_user,to_regclass('public.tech_document_search_admission'),'UPDATE')
      and not has_table_privilege(current_user,to_regclass('public.tech_document_search_admission'),'DELETE')
      and not has_table_privilege(current_user,to_regclass('public.tech_document_search_admission'),'TRUNCATE')
      and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname in ('tech_revision_events','tech_document_search_admission')
          and (pg_has_role(current_user,c.relowner,'MEMBER') or c.relkind<>'r'))) as ok
      from pg_roles r where r.rolname=current_user`);
    return row?.ok===true;
  });}catch{return false;}
}
type Options={db:Db;auth:Pick<AuthService,'authenticate'>;sandbox:boolean;
  evidence:()=>TechDocumentReleaseEvidence|null;policy:TechCanonicalPolicy;
  admissionKey:Buffer;networkAdmit:(trustedIdentity:string,lane:TechDocumentIngressLane)=>Promise<boolean>};
/** Root must supply real canonical policy and trusted network admission. No
 * automatic production registration, new rights registry, fallback or grants. */
export async function prepareTechDocumentSearchModule(o:Options){
  const enabled=()=>o.sandbox===false&&o.db.driver==='pg'&&approvedTechDocumentRelease(o.evidence());
  const ids=TECHBASE_CATALOG.map(d=>d.id);
  if(!enabled()||ids.length>128||new Set(ids).size!==ids.length||
    typeof o.networkAdmit!=='function'||!await inspectTechDocumentSchema(o.db)||!enabled())return null;
  let authority,gate;
  try{
    authority=new TechDocumentSearchAuthority(o.db,o.policy);
    gate=new PgTechDocumentSearchAdmission(o.db,enabled,o.admissionKey,o.policy);
  }catch{return null;}
  const revisions=new TechRevisionReadGate(o.db,authority);
  const search=new TechDocumentSearchService(new VehicleReferenceService(o.db),revisions,authority);
  const source=new TechDocumentSourceService(revisions,authority);
  let mounted=false;
  return {enabled,
    ingressForTrustedNetwork(identity:string):TechDocumentIngressGate{
      const valid=typeof identity==='string'&&identity.length>0&&identity.length<=128&&!/[\u0000-\u001f\u007f]/u.test(identity);
      return {enabled:()=>valid&&enabled(),admitBeforeBody:async lane=>valid&&enabled()&&await o.networkAdmit(identity,lane)===true};
    },
    register(router:Router){
      if(mounted||!enabled())throw Error('technical search registration unavailable');
      registerTechDocumentSearchRoutes(router,o.auth,search,gate);
      registerTechDocumentSourceRoutes(router,o.auth,source,gate);
      mounted=true;
    }
  };
}
