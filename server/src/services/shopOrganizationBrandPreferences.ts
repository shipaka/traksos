import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,type AuthUser} from '../http/router.ts';
import {sha256} from '../util.ts';
import {SHOP_CATEGORIES,type ShopService} from './shop.ts';
import type {ShopCatalogService} from './shopCatalog.ts';
import {brandPreferenceCommand,brandPreferenceList,brandPreferenceLabel,brandChoiceInput,preferredBrowseInput,type BrandPreference} from '../domain/shopBrandPreference.ts';

const uuid=z.string().uuid().refine(s=>s===s.toLowerCase());
const epoch=z.string().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/);
const scope=z.object({organizationId:uuid,legalEpoch:epoch,membershipId:uuid,authorityRevision:epoch}).strict();
const readInput=z.object({organizationId:uuid,category:z.string().min(1).max(30)}).strict();
export const orgBrandChangeInput=brandPreferenceCommand.extend({scope}).strict();
export const orgBrandBrowseInput=preferredBrowseInput.extend({scope}).strict();
const orgChoiceInput=brandChoiceInput.extend({scope}).strict();
type Scope=z.infer<typeof scope>;
type Operation='read'|'edit'|'browse';
type Membership={id:string;member_role:'owner'|'driver'|'mechanic'};
type Revision={revision:number;brands:unknown;membership_id:string;actor_id:string;authority_revision:string};
type Grant=Scope&{actorId:string;operation:Operation;permitted:true};

// Mandatory canonical #345 composition, NOT a permission registry. It must
// establish verified CURRENT legal identity, exact membership and explicit
// operation-specific authority (browse includes price visibility). It must
// lock all authority rows using the common organization/account lock order
// within the supplied transaction; do not use another connection or cache.
// Membership/creator/legacy owner_id alone cannot authorize any operation.
export type OrgBrandAuthority=(q:Queryable,request:Readonly<{
  organizationId:string;actorId:string;membershipId:string;memberRole:Membership['member_role'];operation:Operation;
}>)=>Promise<Grant|null>;
export function validateOrgBrandGrant(raw:unknown,expected:{organizationId:string;actorId:string;membershipId:string;operation:Operation}):Scope|null{
  const result=scope.extend({actorId:uuid,operation:z.enum(['read','edit','browse']),permitted:z.literal(true)}).strict().safeParse(raw);
  if(!result.success)return null;
  const g=result.data;
  if(g.organizationId!==expected.organizationId||g.actorId!==expected.actorId||
    g.membershipId!==expected.membershipId||g.operation!==expected.operation)return null;
  return {organizationId:g.organizationId,legalEpoch:g.legalEpoch,membershipId:g.membershipId,authorityRevision:g.authorityRevision};
}
const sameScope=(a:Scope,b:Scope)=>a.organizationId===b.organizationId&&a.legalEpoch===b.legalEpoch&&
  a.membershipId===b.membershipId&&a.authorityRevision===b.authorityRevision;
const same=(a:string[],b:string[])=>a.length===b.length&&a.every((x,i)=>x===b[i]);

export class ShopOrganizationBrandPreferences{
  constructor(private readonly db:Db,private readonly authority:OrgBrandAuthority){}
  private category(category:string){
    if(!Object.prototype.hasOwnProperty.call(SHOP_CATEGORIES,category))throw bad('bad_category','Неизвестный раздел каталога');
  }
  private async authorize(q:Queryable,actor:AuthUser|null,authorization:string|undefined,organizationId:string,operation:Operation){
    if(this.db.driver!=='pg'||!actor||actor.status!=='active'||!uuid.safeParse(actor.id).success||
      actor.roles.some(r=>r==='admin'||r==='moderator')||typeof authorization!=='string'||
      !authorization.startsWith('Bearer ')||authorization.length<=7||authorization.length>519)throw forbidden();
    // Common #345 ordering: organization, account, then membership.
    if(!await q.one('select id from fleet_organizations where id=$1 for update',[organizationId]))throw forbidden();
    const account=await q.one<{id:string}>(`
      select u.id from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.phone=$3 and u.roles=$4::text[]
        and u.owner_id is not distinct from $5::uuid
      for update of u for share of s
    `,[actor.id,sha256(authorization.slice(7)),actor.phone,[...actor.roles],actor.owner_id]);
    if(account?.id!==actor.id)throw forbidden();
    const member=await q.one<Membership>(`
      select id,member_role from fleet_organization_memberships
      where organization_id=$1 and user_id=$2 and ended_at is null
        and started_at<=clock_timestamp() for share
    `,[organizationId,actor.id]);
    if(!member||!['owner','driver','mechanic'].includes(member.member_role))throw forbidden();
    const expected={organizationId,actorId:actor.id,membershipId:member.id,operation};
    const verified=validateOrgBrandGrant(await this.authority(q,{...expected,memberRole:member.member_role}),expected);
    if(!verified)throw forbidden();
    return verified;
  }
  private decode(row:Revision,category:string):BrandPreference{
    const parsed=brandPreferenceList.safeParse(row.brands);
    if(!parsed.success||!Number.isInteger(row.revision)||row.revision<1||row.revision>2147483647)
      throw Error('Invalid organization preference revision');
    return {category,version:row.revision,brands:parsed.data};
  }
  private async current(q:Queryable,s:Scope,category:string){
    const row=await q.one<Revision>(`
      select revision,brands,membership_id,actor_id,authority_revision
      from shop_org_brand_preference_revisions where organization_id=$1 and legal_epoch=$2 and category=$3
      order by revision desc limit 1
    `,[s.organizationId,s.legalEpoch,category]);
    return row?this.decode(row,category):{category,version:0,brands:[]};
  }
  async read(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const cmd=readInput.safeParse(input);
    if(!cmd.success)throw bad('validation','Выберите организацию и категорию');
    const {organizationId,category}=cmd.data;
    this.category(category);
    return this.db.tx(async q=>{
      const s=await this.authorize(q,actor,authorization,organizationId,'read');
      const preference=await this.current(q,s,category);
      return {scope:s,preference};
    });
  }
  // Capability is only a display hint. Every mutation and browse independently
  // repeats the authoritative checks. No discovery of arbitrary organizations.
  async capability(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const cmd=readInput.safeParse(input);
    if(!cmd.success)throw bad('validation','Выберите организацию и категорию');
    const {organizationId,category}=cmd.data;
    this.category(category);
    return this.db.tx(async q=>{
      const s=await this.authorize(q,actor,authorization,organizationId,'read');
      const permits=async(op:'edit'|'browse')=>{
        try{return sameScope(s,await this.authorize(q,actor,authorization,organizationId,op));}
        catch(e){if(e instanceof HttpError&&e.status===403)return false;throw e;}
      };
      const canEdit=await permits('edit'),canBrowse=await permits('browse');
      return {scope:s,preference:await this.current(q,s,category),canEdit,canBrowse};
    });
  }
  async choices(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const parsed=orgChoiceInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте параметры производителей');
    const cmd=parsed.data;
    this.category(cmd.category);
    return this.db.tx(async q=>{
      const s=await this.authorize(q,actor,authorization,cmd.scope.organizationId,'edit');
      const readable=await this.authorize(q,actor,authorization,s.organizationId,'read');
      if(!sameScope(s,cmd.scope)||!sameScope(s,readable))throw conflict('scope_changed','Полномочия изменились.');
      const rows=await q.query<{brand:string}>(`
        select brand from (
          select brand from shop_products where active and category=$1 and brand is not null
          union select brand from shop_catalog_entries where reviewed and category=$1
        ) labels
        where char_length(brand) between 1 and 80 and brand=btrim(brand)
          and position(lower($2) in lower(brand))>0
        order by brand collate "C" limit 51 offset $3
      `,[cmd.category,cmd.query.trim(),cmd.page*50]);
      const labels=rows.slice(0,50).map(r=>r.brand).filter(b=>brandPreferenceLabel.safeParse(b).success);
      return {scope:s,category:cmd.category,page:cmd.page,labels,
        nextPage:rows.length>50&&cmd.page<1000?cmd.page+1:null,capped:rows.length>50&&cmd.page===1000};
    });
  }
  async change(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const parsed=orgBrandChangeInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте параметры настройки организации');
    const cmd=parsed.data;
    this.category(cmd.category);
    return this.db.tx(async q=>{
      // Read and edit grants must resolve the same authority epoch. Neither
      // technical membership nor access to another organization grants edit.
      const s=await this.authorize(q,actor,authorization,cmd.scope.organizationId,'edit');
      const readable=await this.authorize(q,actor,authorization,s.organizationId,'read');
      if(!sameScope(s,cmd.scope)||!sameScope(s,readable))throw conflict('scope_changed','Полномочия изменились. Обновите настройки.');
      const old=await q.one<Revision&{category:string}>(`
        select category,revision,brands,membership_id,actor_id,authority_revision
        from shop_org_brand_preference_revisions where organization_id=$1 and legal_epoch=$2 and request_id=$3
      `,[s.organizationId,s.legalEpoch,cmd.requestId]);
      if(old){
        const applied=this.decode(old,cmd.category);
        if(old.category!==cmd.category||old.actor_id!==actor!.id||old.membership_id!==s.membershipId||
          old.authority_revision!==s.authorityRevision||applied.version!==cmd.expectedVersion+1||
          !same(applied.brands,cmd.brands))throw conflict('request_reused','Идентификатор запроса уже использован');
        return {scope:s,applied,current:await this.current(q,s,cmd.category)};
      }
      const current=await this.current(q,s,cmd.category);
      if(current.version!==cmd.expectedVersion)throw conflict('stale_version','Настройки изменились. Обновите список.');
      const added=cmd.brands.filter(b=>!current.brands.includes(b));
      if(added.length){
        const rows=await q.query<{brand:string}>(`
          select distinct brand from (
            select brand from shop_products where active and category=$1 and brand=any($2::text[])
            union all select brand from shop_catalog_entries where reviewed and category=$1 and brand=any($2::text[])
          ) labels
        `,[cmd.category,added]);
        const allowed=new Set(rows.map(r=>r.brand));
        if(added.some(b=>!allowed.has(b)))throw bad('unknown_brand','Производитель не найден в категории');
      }
      const applied={category:cmd.category,version:current.version+1,brands:[...cmd.brands]};
      await q.query(`
        insert into shop_org_brand_preference_revisions
          (organization_id,legal_epoch,category,revision,request_id,actor_id,membership_id,authority_revision,brands)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9::text[])
      `,[s.organizationId,s.legalEpoch,cmd.category,applied.version,cmd.requestId,actor!.id,s.membershipId,s.authorityRevision,applied.brands]);
      return {scope:s,applied,current:applied};
    });
  }
  async browse(actor:AuthUser|null,authorization:string|undefined,input:unknown,
    shop:ShopService,catalog:ShopCatalogService,shopEnabled:()=>Promise<boolean>){
    const parsed=orgBrandBrowseInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте параметры просмотра организации');
    const cmd=parsed.data;
    this.category(cmd.category);
    if(!await shopEnabled())throw bad('shop_closed','Магазин закрыт');
    const result=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read');
      const s=await this.authorize(q,actor,authorization,cmd.scope.organizationId,'browse');
      const readable=await this.authorize(q,actor,authorization,s.organizationId,'read');
      if(!sameScope(s,cmd.scope)||!sameScope(s,readable))throw conflict('scope_changed','Полномочия изменились.');
      const preference=await this.current(q,s,cmd.category);
      if(preference.version!==cmd.preferenceVersion)throw conflict('stale_version','Настройки изменились.');
      const ranking={preference,queryable:q,shopEnabled:true as const};
      const products=await shop.search('',cmd.category,cmd.productPage,24,ranking);
      const references=await catalog.search('',cmd.category,cmd.referencePage,ranking);
      if(!references.enabled)throw bad('shop_closed','Магазин закрыт');
      return {scope:s,category:cmd.category,preferenceVersion:preference.version,products,references};
    });
    if(!await shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return result;
  }
}
