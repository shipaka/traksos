import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {sha256} from '../util.ts';
import {SHOP_CATEGORIES} from './shop.ts';
import {brandPreferenceCommand,brandPreferenceList,brandPreferenceLabel,preferredBrowseInput,brandChoiceInput,brandPreferenceHistoryInput,type BrandPreference,type BrandPreferenceCommand} from '../domain/shopBrandPreference.ts';
import type {ShopService} from './shop.ts';
import type {ShopCatalogService} from './shopCatalog.ts';

const eligibleRoles=['client','driver','master','tow','service'];
type RevisionRow={category:string;revision:number;brands:unknown};
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);

export class ShopBrandPreferences{
  constructor(private readonly db:Db,private readonly transactionGate?:(q:Queryable)=>Promise<void>){}
  private async checkGate(q:Queryable){
    if(this.transactionGate)await this.transactionGate(q);
  }
  private category(value:string){
    if(!Object.prototype.hasOwnProperty.call(SHOP_CATEGORIES,value))throw bad('bad_category','Неизвестный раздел каталога');
    return value;
  }
  private async account(q:Queryable,actor:AuthUser|null,authorization:string|undefined){
    if(this.db.driver!=='pg'||!actor||actor.status!=='active'||
      !actor.roles.some(role=>eligibleRoles.includes(role))||
      actor.roles.some(role=>role==='admin'||role==='moderator')||
      typeof authorization!=='string'||!authorization.startsWith('Bearer ')||
      authorization.length<=7||authorization.length>519)throw forbidden();
    // Same exact live session and account; lock serializes all personal edits.
    const active=await q.one<{id:string}>(`
      select u.id from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.phone=$3 and u.roles=$4::text[]
        and u.owner_id is not distinct from $5::uuid
      for update of u for share of s
    `,[actor.id,sha256(authorization.slice(7)),actor.phone,[...actor.roles],actor.owner_id]);
    if(active?.id!==actor.id)throw forbidden();
    return active.id;
  }
  private decode(row:RevisionRow):BrandPreference{
    const parsed=brandPreferenceList.safeParse(row.brands);
    if(!parsed.success||!Number.isInteger(row.revision)||row.revision<1)throw Error('Invalid preference revision');
    return {category:row.category,version:row.revision,brands:parsed.data};
  }
  private async current(q:Queryable,id:string,category:string):Promise<BrandPreference>{
    const row=await q.one<RevisionRow>(`
      select category,revision,brands from shop_brand_preference_revisions
      where user_id=$1 and category=$2 order by revision desc limit 1
    `,[id,category]);
    return row?this.decode(row):{category,version:0,brands:[]};
  }
  async read(actor:AuthUser|null,authorization:string|undefined,category:string){
    this.category(category);
    return this.db.tx(async q=>{
      await this.checkGate(q);
      const id=await this.account(q,actor,authorization);
      return this.current(q,id,category);
    });
  }
  /** Explicit opt-in category browse; never take a manufacturer list from HTTP.
   * The version pin prevents crossing preference revisions between pages.
   * Catalog stock and pages may still change between separate requests.
   */
  async browse(actor:AuthUser|null,authorization:string|undefined,input:unknown,
    shop:ShopService,catalog:ShopCatalogService,shopEnabled:()=>Promise<boolean>){
    const parsed=preferredBrowseInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте параметры просмотра');
    const cmd=parsed.data;
    this.category(cmd.category);
    if(!await shopEnabled())throw bad('shop_closed','Магазин закрыт');
    const result=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read');
      await this.checkGate(q);
      const id=await this.account(q,actor,authorization);
      const preference=await this.current(q,id,cmd.category);
      if(preference.version!==cmd.preferenceVersion)throw conflict('stale_version','Настройки изменились. Обновите список.');
      const ranking={preference,queryable:q,shopEnabled:true as const};
      const products=await shop.search('',cmd.category,cmd.productPage,24,ranking);
      const references=await catalog.search('',cmd.category,cmd.referencePage,ranking);
      if(!references.enabled)throw bad('shop_closed','Магазин закрыт');
      return {category:cmd.category,preferenceVersion:preference.version,products,references};
    });
    if(!await shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return result;
  }

  /** Suggestions are existing catalog labels, not a new manufacturer registry.
   * Offset is over raw labels; invalid legacy labels are omitted explicitly.
   */
  async choices(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const parsed=brandChoiceInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте параметры списка производителей');
    const cmd=parsed.data;
    this.category(cmd.category);
    return this.db.tx(async q=>{
      await this.checkGate(q);
      await this.account(q,actor,authorization);
      const rows=await q.query<{brand:string}>(`
        select brand from (
          select brand from shop_products where active and category=$1 and brand is not null
          union
          select brand from shop_catalog_entries where reviewed and category=$1
        ) labels
        where char_length(brand) between 1 and 80 and brand=btrim(brand)
          and position(lower($2) in lower(brand))>0
        order by brand collate "C" limit 51 offset $3
      `,[cmd.category,cmd.query.trim(),cmd.page*50]);
      const labels=rows.slice(0,50).map(r=>r.brand).filter(b=>brandPreferenceLabel.safeParse(b).success);
      return {category:cmd.category,page:cmd.page,labels,
        nextPage:rows.length>50&&cmd.page<1000?cmd.page+1:null,
        capped:rows.length>50&&cmd.page===1000};
    });
  }

  /** No request IDs or inferred request outcome. Keyset does not shift when
   * newer revisions arrive; each page is a separately authorized read. */
  async history(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const parsed=brandPreferenceHistoryInput.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте параметры истории');
    const cmd=parsed.data;
    this.category(cmd.category);
    return this.db.tx(async q=>{
      await this.checkGate(q);
      const id=await this.account(q,actor,authorization);
      const rows=await q.query<RevisionRow&{createdAt:string}>(`
        select category,revision,brands,
          to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "createdAt"
        from shop_brand_preference_revisions
        where user_id=$1 and category=$2 and ($3::integer is null or revision<$3)
        order by revision desc limit 21
      `,[id,cmd.category,cmd.beforeVersion]);
      const revisions=rows.slice(0,20).map(row=>{
        const item=this.decode(row);
        const date=new Date(row.createdAt);
        if(item.category!==cmd.category||!Number.isFinite(date.getTime())||date.toISOString()!==row.createdAt)
          throw Error('Invalid preference history revision');
        return {...item,createdAt:row.createdAt};
      });
      return {category:cmd.category,beforeVersion:cmd.beforeVersion,revisions,
        nextBeforeVersion:rows.length>20?revisions[revisions.length-1].version:null};
    });
  }

  private async applied(q:Queryable,id:string,cmd:BrandPreferenceCommand):Promise<BrandPreference|null>{
    const old=await q.one<RevisionRow>(`
      select category,revision,brands from shop_brand_preference_revisions
      where user_id=$1 and request_id=$2
    `,[id,cmd.requestId]);
    if(!old)return null;
    const previous=this.decode(old);
    if(previous.category!==cmd.category||previous.version!==cmd.expectedVersion+1||
      !same(previous.brands,cmd.brands))throw conflict('request_reused','Идентификатор запроса уже использован');
    return previous;
  }

  /** Historical confirmation only. No INSERT, new request ID, or retry.
   * Absence does not prove that a concurrent or delayed submission failed.
   */
  async receipt(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const parsed=brandPreferenceCommand.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте параметры запроса');
    const cmd=parsed.data;
    this.category(cmd.category);
    return this.db.tx(async q=>{
      await this.checkGate(q);
      const id=await this.account(q,actor,authorization);
      const applied=await this.applied(q,id,cmd);
      if(!applied)return {status:'unresolved' as const};
      return {status:'confirmed' as const,applied,current:await this.current(q,id,cmd.category)};
    });
  }

  async change(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const parsed=brandPreferenceCommand.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте производителей, версию и идентификатор запроса');
    const cmd=parsed.data;
    this.category(cmd.category);
    return this.db.tx(async q=>{
      await this.checkGate(q);
      const id=await this.account(q,actor,authorization);
      const previous=await this.applied(q,id,cmd);
      if(previous){
        // Replay acknowledges the original revision, even if a newer one exists.
        return {applied:previous,current:await this.current(q,id,cmd.category)};
      }
      const current=await this.current(q,id,cmd.category);
      if(current.version!==cmd.expectedVersion)throw conflict('stale_version','Настройки изменились. Обновите список.');
      // Existing catalog labels only. No supplier-private brand fields and no
      // inferred alias/fitment. Clearing remains possible after catalog changes.
      const added=cmd.brands.filter(brand=>!current.brands.includes(brand));
      if(added.length){
        const found=await q.query<{brand:string}>(`
          select distinct brand from (
            select brand from shop_products where active and category=$1 and brand=any($2::text[])
            union all
            select brand from shop_catalog_entries where reviewed and category=$1 and brand=any($2::text[])
          ) labels
        `,[cmd.category,added]);
        const allowed=new Set(found.map(r=>r.brand));
        if(added.some(b=>!allowed.has(b)))throw bad('unknown_brand','Производитель не найден в выбранной категории');
      }
      const next:BrandPreference={category:cmd.category,version:current.version+1,brands:[...cmd.brands]};
      await q.query(`
        insert into shop_brand_preference_revisions(user_id,category,revision,request_id,brands)
        values($1,$2,$3,$4,$5::text[])
      `,[id,next.category,next.version,cmd.requestId,next.brands]);
      return {applied:next,current:next};
    });
  }
}
