import type { Db,Queryable } from '../db/index.ts';
import { config } from '../config.ts';
import { type Router,type AuthedCtx } from './router.ts';
import { registerTechbaseEcuAdminRoutes } from './techbaseEcuAdminRoutes.ts';
import { registerTechbaseEcuIndependentReviewRoutes } from './techbaseEcuIndependentReviewRoutes.ts';
import { registerTechbaseEcuAtomicRoutes } from './techbaseEcuAtomicRoutes.ts';
import { TechbaseEcuIndexAdmin } from '../services/techbaseEcuIndexAdmin.ts';
import { TechbaseEcuIndependentReview } from '../services/techbaseEcuIndependentReview.ts';
import { TechbaseEcuQualifications,type VerifyQualificationEvidence } from '../services/techbaseEcuQualifications.ts';
import { registerTechbaseEcuQualificationRoutes } from './techbaseEcuQualificationRoutes.ts';
import { TechbaseEcuAtomicSearch,type EcuSearchBudget } from '../services/techbaseEcuAtomicSearch.ts';
import { TechbaseEcuSourceReviews,type VerifySourceDecision } from '../services/techbaseEcuSourceReviews.ts';
import type { EcuRowAccess } from '../domain/techbaseEcuAccess.ts';
export type UnifiedEcuDependencies={
  schemaReady:true;
  verifyQualification:VerifyQualificationEvidence;
  allowedRows:EcuRowAccess;
  admitSearch:EcuSearchBudget;
  verifySource:VerifySourceDecision;
};
export function ecuCompositionEnabled(d:UnifiedEcuDependencies|undefined,driver:Db['driver'],sandbox:boolean):d is UnifiedEcuDependencies{
  return !sandbox&&driver==='pg'&&d?.schemaReady===true&&
    typeof d.verifyQualification==='function'&&typeof d.allowedRows==='function'&&
    typeof d.admitSearch==='function'&&typeof d.verifySource==='function';
}
/** A runtime presence check supplements, never replaces, approved migrations. */
export async function ecuSchemaPresent(q:Queryable):Promise<boolean>{
  const row=await q.one<{ready:boolean}>(`select
    to_regclass('techbase_ecu_index_state') is not null and
    to_regclass('techbase_ecu_snapshots') is not null and
    to_regclass('techbase_ecu_index_events') is not null and
    to_regclass('techbase_ecu_source_reviews') is not null and
    to_regclass('techbase_ecu_review_tasks') is not null and
    to_regclass('techbase_ecu_review_events') is not null and
    to_regclass('techbase_ecu_qualification_events') is not null as ready`);
  return row?.ready===true;
}
/** Single composition point. Never mounts the split lookup or two-admin
 * publication path. Source ingestion is an internal handle, not HTTP. */
export function registerUnifiedEcuContour(r:Router,db:Db,d:UnifiedEcuDependencies|undefined,now:()=>Date){
  const enabled=ecuCompositionEnabled(d,db.driver,config.sandboxInstance);
  if(!enabled){
    r.get('/api/admin/techbase/ecu-capability',['admin'],()=>({enabled:false,independentReview:false}));
    return null;
  }
  const qualifications=new TechbaseEcuQualifications(db,d.verifyQualification,now);
  const admin=new TechbaseEcuIndexAdmin(db,now),review=new TechbaseEcuIndependentReview(db,(q,id)=>qualifications.qualify(q,id),now);
  const search=new TechbaseEcuAtomicSearch(db,d.admitSearch,(q,id,digest,generation)=>review.mayServe(q,id,digest,generation),d.allowedRows,ecuSchemaPresent,now);
  const sources=new TechbaseEcuSourceReviews(db,d.verifySource,now);
  r.get('/api/admin/techbase/ecu-capability',['admin'],async(c:AuthedCtx)=>{
    const h=c.headers.authorization;
    let available=false;
    try{available=typeof h==='string'&&h.startsWith('Bearer ')&&await ecuSchemaPresent(db)&&await admin.available(c.user,h.slice(7));}catch{/* default off */}
    return {enabled:available,independentReview:available};
  });
  registerTechbaseEcuAdminRoutes(r,admin);
  registerTechbaseEcuQualificationRoutes(r,qualifications);
  registerTechbaseEcuIndependentReviewRoutes(r,review);
  registerTechbaseEcuAtomicRoutes(r,search);
  return {search,sources};
}
