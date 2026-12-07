import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ACTIVE=100;
type Draft={title:string;unit:string;quantityMilli:number;referenceUnitPriceKopecks:number|null};
type Revision=Draft & {templateId:string;revision:number;archived:boolean;createdAt:Date};
const columns='template_id as "templateId", revision, title, unit, quantity_milli as "quantityMilli", reference_unit_price_kopecks as "referenceUnitPriceKopecks", archived, created_at as "createdAt"';

function draft(input:unknown):Draft {
  if(!input||typeof input!=='object'||Array.isArray(input))throw bad('template_invalid');
  const x=input as Record<string,unknown>;
  if(Object.keys(x).some(k=>!['title','unit','quantityMilli','referenceUnitPriceKopecks'].includes(k)))throw bad('template_invalid');
  if(typeof x.title!=='string'||typeof x.unit!=='string')throw bad('template_invalid');
  const title=x.title.trim(),unit=x.unit.trim(),qty=x.quantityMilli,price=x.referenceUnitPriceKopecks??null;
  if(title.length<2||title.length>80||unit.length<1||unit.length>24||
     /[\u0000-\u001f\u007f]/.test(title+unit)||
     typeof qty!=='number'||!Number.isInteger(qty)||qty<1||qty>1000000||
     (price!==null&&(typeof price!=='number'||!Number.isInteger(price)||price<0||price>100000000)))
    throw bad('template_invalid');
  return {title,unit,quantityMilli:qty,referenceUnitPriceKopecks:price as number|null};
}

function same(a:Draft,b:Draft){
  return a.title===b.title&&a.unit===b.unit&&a.quantityMilli===b.quantityMilli&&
    a.referenceUnitPriceKopecks===b.referenceUnitPriceKopecks;
}
function id(value:string){
  if(typeof value!=='string'||!uuid.test(value))throw bad('template_invalid_id');
  return value.toLowerCase();
}
function version(value:number){
  if(!Number.isInteger(value)||value<1||value>=2147483647)throw bad('template_invalid_revision');
  return value;
}

/** Personal draft library only. Never use these prices or quantities to
 * calculate current roadside labor, create an invoice or record a repair. */
export class MasterWorkTemplates {
  constructor(private db:Db){}
  private async owner(q:Queryable,a:AuthUser,write:boolean){
    if(!uuid.test(a.id)||a.status!=='active'||!a.roles.includes('master'))throw forbidden();
    // Lock the current account for every operation; writers serialize name/limit checks.
    if(!await q.one("select id from users where id=$1 and status='active' and 'master'=any(roles) and deleted_at is null and delete_requested_at is null and admin_preview_until is null "+(write?'for update':'for share'),[a.id]))
      throw forbidden();
  }
  private active(q:Queryable,ownerId:string){
    return q.query<Revision>('select * from (select distinct on (template_id) '+columns+
      ' from master_work_template_revisions where owner_id=$1 order by template_id,revision desc) t where not archived order by title,"templateId"',[ownerId]);
  }
  private at(q:Queryable,ownerId:string,templateId:string,revision:number){
    return q.one<Revision>('select '+columns+' from master_work_template_revisions where owner_id=$1 and template_id=$2 and revision=$3',[ownerId,templateId,revision]);
  }
  private latest(q:Queryable,ownerId:string,templateId:string){
    return q.one<Revision>('select '+columns+' from master_work_template_revisions where owner_id=$1 and template_id=$2 order by revision desc limit 1',[ownerId,templateId]);
  }
  private append(q:Queryable,ownerId:string,templateId:string,revision:number,d:Draft,archived:boolean){
    return q.one<Revision>('insert into master_work_template_revisions(owner_id,template_id,revision,title,unit,quantity_milli,reference_unit_price_kopecks,archived) values($1,$2,$3,$4,$5,$6,$7,$8) returning '+columns,
      [ownerId,templateId,revision,d.title,d.unit,d.quantityMilli,d.referenceUnitPriceKopecks,archived]);
  }
  private async unique(q:Queryable,ownerId:string,templateId:string,title:string,creating:boolean){
    const rows=await this.active(q,ownerId);
    if(creating&&rows.length>=MAX_ACTIVE)throw conflict('template_limit');
    // SQL lower() for consistent database collation, same owner only.
    const duplicate=await q.one('select 1 from (select distinct on (template_id) template_id,title,archived from master_work_template_revisions where owner_id=$1 order by template_id,revision desc) t where not archived and template_id<>$2 and lower(title)=lower($3)',[ownerId,templateId,title]);
    if(duplicate)throw conflict('template_duplicate_name');
  }
  async list(a:AuthUser){
    return this.db.tx(async q=>{await this.owner(q,a,false);return this.active(q,a.id);});
  }
  /** Archive is read-only; UUID keyset provides a stable bounded page.
   * Refresh from the start to discover items archived since the previous page. */
  async archived(a:AuthUser,afterTemplateId?:string){
    const after=afterTemplateId===undefined?null:id(afterTemplateId);
    return this.db.tx(async q=>{
      await this.owner(q,a,false);
      const rows=await q.query<Revision>('select * from (select distinct on (template_id) '+columns+
        ' from master_work_template_revisions where owner_id=$1 and ($2::uuid is null or template_id>$2::uuid) order by template_id,revision desc) t where archived order by "templateId" limit 51',[a.id,after]);
      const items=rows.slice(0,50);
      return {items,nextAfter:rows.length>50?items[items.length-1]!.templateId:null};
    });
  }
  async history(a:AuthUser,templateId:string,beforeRevision?:number){
    const key=id(templateId);
    if(beforeRevision!==undefined)version(beforeRevision);
    return this.db.tx(async q=>{
      await this.owner(q,a,false);
      if(!await this.latest(q,a.id,key))throw notFound();
      const rows=await q.query<Revision>('select '+columns+' from master_work_template_revisions where owner_id=$1 and template_id=$2 and ($3::integer is null or revision<$3) order by revision desc limit 51',[a.id,key,beforeRevision??null]);
      const items=rows.slice(0,50);
      return {items,nextBefore:rows.length>50?items[items.length-1]!.revision:null};
    });
  }
  async create(a:AuthUser,templateId:string,input:unknown){
    const key=id(templateId),d=draft(input);
    return this.db.tx(async q=>{
      await this.owner(q,a,true);
      const first=await this.at(q,a.id,key,1);
      if(first){
        if(!same(first,d))throw conflict('template_request_conflict');
        return {revision:first,replayed:true};
      }
      await this.unique(q,a.id,key,d.title,true);
      return {revision:(await this.append(q,a.id,key,1,d,false))!,replayed:false};
    });
  }
  async revise(a:AuthUser,templateId:string,expectedRevision:number,input:unknown){
    return this.change(a,id(templateId),version(expectedRevision),draft(input),false);
  }
  async archive(a:AuthUser,templateId:string,expectedRevision:number){
    return this.change(a,id(templateId),version(expectedRevision),null,true);
  }
  private async change(a:AuthUser,key:string,expected:number,input:Draft|null,archive:boolean){
    return this.db.tx(async q=>{
      await this.owner(q,a,true);
      const current=await this.latest(q,a.id,key);
      if(!current)throw notFound();
      const previous=await this.at(q,a.id,key,expected);
      if(!previous||previous.archived)throw conflict('template_revision_conflict');
      const d=input??previous;
      const replay=await this.at(q,a.id,key,expected+1);
      if(replay){
        if(replay.archived!==archive||!same(replay,d))throw conflict('template_revision_conflict');
        return {revision:replay,replayed:true};
      }
      if(current.revision!==expected||current.archived)throw conflict('template_revision_conflict');
      if(!archive)await this.unique(q,a.id,key,d.title,false);
      return {revision:(await this.append(q,a.id,key,expected+1,d,archive))!,replayed:false};
    });
  }
}
