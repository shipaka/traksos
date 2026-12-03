import {z} from 'zod';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {TECHBASE_CATALOG,techBaseAudience,type TechAudience} from '../domain/techbase.ts';
import {searchTechDocuments,type DocumentQuery,type DocumentScope} from '../domain/techDocumentSearch.ts';
import type {CatalogRoleContext,ReferenceSelection} from '../domain/vehicleReference.ts';
import type {VehicleReferenceService} from './vehicleReference.ts';
import {techLinkDigest,type TechRevisionReadGate} from './techRevisionReadGate.ts';
import type {TechRevisionActor} from './techRevisionStore.ts';

const field=(max:number)=>z.string().min(1).max(max).refine(v=>v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v));
const key=z.string().regex(/^[a-z0-9][a-z0-9_-]{1,63}$/);
const selection=z.object({category:z.enum(['truck','trailer']),brandKey:key,modelKey:key,year:z.number().int().min(1900).max(2100).nullable()}).strict();
const schema=z.object({audience:z.enum(['driver','master']),system:field(120).optional(),unit:field(120).optional(),
  words:field(200).optional(),vehicle:selection.optional(),component:z.object({make:field(120),model:field(120)}).strict().optional(),
  page:z.number().int().min(1).max(1000).optional()}).strict().refine(c=>!!(c.system||c.unit||c.words||c.vehicle||c.component));
export type TechDocumentSearchCommand=z.infer<typeof schema>;
export function parseTechDocumentSearch(raw:unknown):TechDocumentSearchCommand{
  const c=schema.safeParse(raw);
  if(!c.success)throw bad('tech_document_search_invalid','Проверьте параметры поиска');
  return c.data;
}
export interface TechDocumentSearchPolicy{
  /** Must use the existing live professional-access/role/preview policy.
   * In particular, master/service approval must not be inferred from roles. */
  authorize(actor:TechRevisionActor,user:AuthUser,audience:TechAudience):Promise<boolean>;
}
const contexts=['client','driver','master','service','tow','admin'] as const;
function context(user:AuthUser):CatalogRoleContext{
  if(user.roles.length!==1||!contexts.some(r=>r===user.roles[0]))throw forbidden();
  return user.roles[0] as CatalogRoleContext;
}
function roleAllowed(user:AuthUser,audience:TechAudience){
  return user.status==='active'&&user.roles.length===1&&techBaseAudience(user.roles).includes(audience);
}
/** Candidate composition. Canonical catalogue selection is evidence of names
 * only, not a decoded VIN or the ECU installed on a real truck. The revision
 * gate is the sole source of currently authorized document identities. */
export class TechDocumentSearchService{
  constructor(private vehicles:Pick<VehicleReferenceService,'validateSelection'>,
    private revisions:Pick<TechRevisionReadGate,'list'>,private policy:TechDocumentSearchPolicy){
    if(typeof vehicles?.validateSelection!=='function'||typeof revisions?.list!=='function'||
      typeof policy?.authorize!=='function')throw Error('canonical technical search providers required');
  }
  private async resolve(user:AuthUser,v:NonNullable<TechDocumentSearchCommand['vehicle']>):Promise<{scope:DocumentScope;sourceKey:string}>{
    const selected:ReferenceSelection={category:v.category,brandKey:v.brandKey,modelKey:v.modelKey,year:v.year};
    const result=await this.vehicles.validateSelection(user,context(user),selected,{includeHeavy:true,workflow:'repair'});
    const {brand,model}=result;
    if(result.verifiedCatalogReference!==true||result.vinDecoded!==false||result.partsFitmentVerified!==false||
      brand.category!==v.category||model.category!==v.category||brand.key!==v.brandKey||model.brandKey!==v.brandKey||
      model.key!==v.modelKey||!brand.name||!model.name||!brand.sourceKey||brand.sourceKey!==model.sourceKey||
      (v.year!==null&&((model.yearFrom!==null&&v.year<model.yearFrom)||(model.yearTo!==null&&v.year>model.yearTo))))throw forbidden();
    return {scope:{kind:v.category,make:brand.name,model:model.name,year:v.year},sourceKey:brand.sourceKey};
  }
  async search(actor:TechRevisionActor,user:AuthUser,raw:unknown){
    const c=parseTechDocumentSearch(raw);
    if(actor.userId!==user.id||!/^[a-f0-9]{64}$/.test(actor.sessionId)||!roleAllowed(user,c.audience)||
      await this.policy.authorize(actor,user,c.audience)!==true)throw forbidden();
    const resolved=c.vehicle?await this.resolve(user,c.vehicle):null;
    const authorized=await this.revisions.list(actor,c.audience);
    if(!authorized||!authorized.audiences.includes(c.audience)||!Array.isArray(authorized.documents))throw forbidden();
    const canonical=new Map(TECHBASE_CATALOG.map(d=>[d.id,d]));
    const ids=new Set<string>();
    for(const doc of authorized.documents){
      const known=canonical.get(doc.id);
      if(!known||ids.has(doc.id)||known.audience!==c.audience||techLinkDigest(doc)!==techLinkDigest(known))throw Error('invalid authorized document projection');
      ids.add(doc.id);
    }
    if(c.vehicle){
      const again=await this.resolve(user,c.vehicle);
      if(JSON.stringify(again)!==JSON.stringify(resolved))throw forbidden();
    }
    if(await this.policy.authorize(actor,user,c.audience)!==true)throw forbidden();
    const q:DocumentQuery={audience:c.audience,system:c.system,unit:c.unit,words:c.words,page:c.page,
      component:c.component,vehicle:resolved?.scope};
    const result=searchTechDocuments(user.roles,q,ids);
    // Source links are disclosed only after a fresh single-document rights read.
    return {...result,records:result.records.map(({link,...row})=>row),vehicleReference:resolved?'catalog_names_only' as const:'none' as const,
      rights:'current_link_gate' as const};
  }
}
