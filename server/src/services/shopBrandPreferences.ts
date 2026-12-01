import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {sha256} from '../util.ts';
import {SHOP_CATEGORIES} from './shop.ts';
import {brandPreferenceCommand,brandPreferenceList,type BrandPreference} from '../domain/shopBrandPreference.ts';

const eligibleRoles=['client','driver','master','tow','service'];
type RevisionRow={category:string;revision:number;brands:unknown};
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);

export class ShopBrandPreferences{
  constructor(private readonly db:Db){}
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
      where u.id=$1 and s.token_hash=$2 and s.expires_at>now()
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
      const id=await this.account(q,actor,authorization);
      return this.current(q,id,category);
    });
  }
  async change(actor:AuthUser|null,authorization:string|undefined,input:unknown){
    const parsed=brandPreferenceCommand.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте производителей, версию и идентификатор запроса');
    const cmd=parsed.data;
    this.category(cmd.category);
    return this.db.tx(async q=>{
      const id=await this.account(q,actor,authorization);
      const old=await q.one<RevisionRow>(`
        select category,revision,brands from shop_brand_preference_revisions
        where user_id=$1 and request_id=$2
      `,[id,cmd.requestId]);
      if(old){
        const previous=this.decode(old);
        if(previous.category!==cmd.category||previous.version!==cmd.expectedVersion+1||
          !same(previous.brands,cmd.brands))throw conflict('request_reused','Идентификатор запроса уже использован');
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
