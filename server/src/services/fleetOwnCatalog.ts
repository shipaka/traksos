import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const key=(v:string)=>v.trim().replace(/\s+/g,' ').toLocaleUpperCase('ru-RU');
const article=z.string().trim().min(2).max(100).transform(key);
const brand=z.string().trim().min(1).max(80).transform(key);
const name=z.string().trim().min(2).max(120).transform(key);
// Canonical GTIN-14 only. Raw GS1/HRI/scanner text belongs to #118's parser.
// This check validates a normalized identifier, not product identity.
const gtin=z.string().regex(/^\d{14}$/).refine(v=>{
  let sum=0;for(let i=0;i<13;i++)sum+=Number(v[i])*(i%2===0?3:1);
  return (10-sum%10)%10===Number(v[13]);
});
const search=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('article'),article,brand:brand.optional()}).strict(),
  z.object({kind:z.literal('name'),name}).strict(),
  z.object({kind:z.literal('gtin'),gtin}).strict(),
]);
const list=z.object({organizationId:id,search,after:id.nullable().default(null)}).strict();
const register=z.object({organizationId:id,skuId:id,referenceId:id,gtin:gtin.nullable()}).strict();
type Register=z.infer<typeof register>;
type CatalogRow={organization_id:string;sku_id:string;reference_id:string;brand:string;article:string;name:string;gtin:string|null;reference_current:boolean};
type Reference={id:string;brand:string;article:string;name:string;brand_key:string;article_key:string};
export interface FleetCatalogAuthorization{
  read(q:Queryable,actor:AuthUser,organizationId:string):Promise<void>;
  register(q:Queryable,actor:AuthUser,input:Register):Promise<void>;
  // Must independently verify that the GTIN is the exact SKU's SINGLE piece,
  // not a package, lot, serial or unreviewed scanner suggestion.
  verifyGtin(q:Queryable,actor:AuthUser,input:Register,reference:Reference):Promise<void>;
}
const publicRow=(r:CatalogRow)=>({organizationId:r.organization_id,skuId:r.sku_id,referenceId:r.reference_id,
  brand:r.brand,article:r.article,name:r.name,gtin:r.gtin,unit:'piece' as const,referenceCurrent:r.reference_current});
export class FleetOwnCatalog{
  constructor(private readonly db:Db,private readonly acl?:FleetCatalogAuthorization){}
  private guard(actor:AuthUser){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    return this.acl;
  }
  async list(actor:AuthUser,input:unknown){
    const acl=this.guard(actor),p=list.safeParse(input);if(!p.success)throw bad('invalid_fleet_catalog_search');
    const {organizationId,search,after}=p.data;
    const where=search.kind==='article'?'c.article_key=$3 and ($4::text is null or c.brand_key=$4)':
      search.kind==='name'?'strpos(c.name_key,$3)>0':'c.gtin=$3';
    const value=search.kind==='article'?search.article:search.kind==='name'?search.name:search.gtin;
    const args=search.kind==='article'?[organizationId,after,value,search.brand??null]:[organizationId,after,value];
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,organizationId);
      const rows=await q.query<CatalogRow>(`select c.organization_id,c.sku_id,c.reference_id,c.brand,c.article,c.name,c.gtin,
        (r.reviewed and r.brand=c.brand and r.article=c.article and r.name=c.name) as reference_current
        from fleet_own_catalog c join shop_catalog_entries r on r.id=c.reference_id
        where c.organization_id=$1 and ($2::uuid is null or c.sku_id>$2::uuid) and ${where}
        order by c.sku_id limit 31`,args);
      const page=rows.slice(0,30);
      return {organizationId,items:page.map(publicRow),nextAfter:rows.length>30?page[page.length-1].sku_id:null,
        // A search result is a candidate, never proof of compatibility or stock.
        compatibilityVerified:false as const,stockChanged:false as const};
    });
  }
  async register(actor:AuthUser,input:unknown){
    const acl=this.guard(actor),p=register.safeParse(input);if(!p.success)throw bad('invalid_fleet_catalog_registration');
    const c=p.data;
    return this.db.tx(async q=>{
      await acl.register(q,actor,c);await acl.read(q,actor,c.organizationId);
      const reference=await q.one<Reference>(`select id,brand,article,name,brand_key,article_key from shop_catalog_entries
        where id=$1 and reviewed=true for share`,[c.referenceId]);
      if(!reference)throw notFound('Проверенная позиция справочника не найдена');
      if(c.gtin!==null)await acl.verifyGtin(q,actor,c,reference);
      const old=await q.one<CatalogRow>(`select c.organization_id,c.sku_id,c.reference_id,c.brand,c.article,c.name,c.gtin,
        (r.reviewed and r.brand=c.brand and r.article=c.article and r.name=c.name) as reference_current
        from fleet_own_catalog c join shop_catalog_entries r on r.id=c.reference_id
        where c.organization_id=$1 and c.sku_id=$2 for share of c`,[c.organizationId,c.skuId]);
      if(old){
        if(old.reference_id!==c.referenceId||old.gtin!==c.gtin||!old.reference_current)throw conflict('fleet_sku_id_reused');
        return {item:publicRow(old),replayed:true};
      }
      const saved=await q.one<CatalogRow>(`insert into fleet_own_catalog
        (organization_id,sku_id,reference_id,brand,article,name,brand_key,article_key,name_key,gtin,registered_by)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        on conflict do nothing returning organization_id,sku_id,reference_id,brand,article,name,gtin,true as reference_current`,
        [c.organizationId,c.skuId,c.referenceId,reference.brand,reference.article,reference.name,reference.brand_key,
          reference.article_key,key(reference.name),c.gtin,actor.id.toLowerCase()]);
      if(!saved)throw conflict('fleet_catalog_identity_conflict');
      return {item:publicRow(saved),replayed:false};
    });
  }
}
