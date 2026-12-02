import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {CatalogQuoteItem,CatalogQuoteSnapshot,QuoteRequest} from '../domain/stoCatalogQuote.ts';
import type {StoCatalogProvider} from './stoRepairRevisions.ts';

const maxItems=1000,maxBytes=2*1024*1024;
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const money=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const version=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1);
const label=z.string().min(1).max(240).refine(v=>v.trim().length>0&&v===v.trim());
const tax=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('included'),unitTaxKopecks:money}).strict(),
  z.object({kind:z.literal('not_applicable')}).strict(),
  z.object({kind:z.literal('unknown')}).strict(),
]);
const item=z.object({id:uuid,name:label,unit:label,category:z.enum(['work','parts']),
  grossUnitKopecks:money,tax,active:z.boolean()}).strict();
const storedItem=item.extend({revision:z.string().regex(/^[1-9][0-9]{0,15}$/)}).strict();
const command=z.object({expectedVersion:version,requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  items:z.array(item).max(maxItems)}).strict();
export const stoCatalogChangeSchema=command;
export const stoCatalogDigestReceiptSchema=z.object({
  expectedVersion:version,requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  commandDigest:z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
export type StoCatalogInput=z.infer<typeof item>;
export type StoCatalogChange=z.infer<typeof command>;
type Row={center_id:string;version:string;author_id:string;request_key:string;payload:string;fingerprint:string};
const digest=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const sortItems=<T extends {id:string}>(rows:readonly T[])=>[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
function validateItems<T extends StoCatalogInput>(items:readonly T[]){
  const seen=new Set<string>();
  for(const i of items){
    if(seen.has(i.id)||(i.tax.kind==='included'&&i.tax.unitTaxKopecks>i.grossUnitKopecks))
      throw bad('sto_catalog_item_invalid');
    seen.add(i.id);
  }
  return sortItems(items);
}
function inputOf(i:CatalogQuoteItem):StoCatalogInput{
  return {id:i.id,name:i.name,unit:i.unit,category:i.category,grossUnitKopecks:i.grossUnitKopecks,
    tax:i.tax.kind==='included'?{kind:'included',unitTaxKopecks:i.tax.unitTaxKopecks}:{kind:i.tax.kind},active:i.active};
}
function normalized(raw:unknown){
  const parsed=z.array(item).max(maxItems).safeParse(raw);
  if(!parsed.success)throw bad('sto_catalog_item_invalid');
  return validateItems(parsed.data);
}
/** Domain-separated exact original input digest, excluding server item revision. */
export function stoCatalogCommandDigest(centerId:string,raw:unknown){
  if(!uuid.safeParse(centerId).success)throw bad('sto_catalog_scope');
  const c=command.parse(raw);
  const items=normalized(c.items);
  return digest(JSON.stringify(['traksos-sto-catalog-command-v1',centerId,c.expectedVersion,c.requestKey,
    items.map(i=>[i.id,i.name,i.unit,i.category,i.grossUnitKopecks,i.tax.kind,
      i.tax.kind==='included'?i.tax.unitTaxKopecks:null,i.active])]));
}
export function nextStoCatalogItems(previous:readonly CatalogQuoteItem[],raw:unknown,nextVersion:number):CatalogQuoteItem[]{
  if(!Number.isSafeInteger(nextVersion)||nextVersion<1)throw bad('sto_catalog_version');
  const inputs=normalized(raw),old=new Map(previous.map(i=>[i.id,i]));
  // Retain every ID, including archived items. Never silently delete or reuse.
  if(previous.some(i=>!inputs.some(n=>n.id===i.id)))throw conflict('sto_catalog_archive_required');
  return inputs.map(i=>{
    const prior=old.get(i.id);
    // Archived IDs are terminal; use a fresh ID for a newly offered item.
    if(prior&&!prior.active&&JSON.stringify(inputOf(prior))!==JSON.stringify(i))
      throw conflict('sto_catalog_archived_item');
    const revision=prior&&JSON.stringify(inputOf(prior))===JSON.stringify(i)?prior.revision:String(nextVersion);
    return {...i,revision};
  });
}
function serialize(centerId:string,revision:string,items:readonly CatalogQuoteItem[]){
  const payload=JSON.stringify({centerId,revision,items});
  if(Buffer.byteLength(payload,'utf8')>maxBytes)throw bad('sto_catalog_too_large');
  return {payload,fingerprint:digest(payload)};
}
export function decodeStoServiceCatalog(row:Row,centerId:string):CatalogQuoteSnapshot{
  if(row.center_id!==centerId||!uuid.safeParse(centerId).success||
    !/^[1-9][0-9]{0,15}$/.test(row.version)||!Number.isSafeInteger(Number(row.version))||
    typeof row.payload!=='string'||Buffer.byteLength(row.payload,'utf8')>maxBytes||
    typeof row.fingerprint!=='string'||row.fingerprint!==digest(row.payload))throw Error('Invalid STO catalog revision');
  const parsed=z.object({centerId:uuid,revision:z.string(),items:z.array(storedItem).max(maxItems)}).strict().parse(JSON.parse(row.payload));
  if(parsed.centerId!==centerId||parsed.revision!==row.version||
    parsed.items.some(i=>!Number.isSafeInteger(Number(i.revision))||Number(i.revision)>Number(row.version)))
    throw Error('Invalid STO catalog scope');
  const items=validateItems(parsed.items).map(i=>({...inputOf(i),revision:i.revision}));
  if(serialize(centerId,row.version,items).payload!==row.payload)throw Error('Noncanonical STO catalog payload');
  return {centerId,revision:row.version,items};
}
const columns='center_id::text,version::text,author_id::text,request_key,payload,fingerprint';
async function latest(q:Queryable,centerId:string){
  return q.one<Row>('select '+columns+' from sto_service_catalog_revisions where center_id=$1 order by version desc limit 1',[centerId]);
}
/** Canonical Q4 provider. Caller must already hold the live authorized
 * booking and station scope; this locks the catalog writer's same center row.
 * No external network or browser price data. */
export const lockedStoServiceCatalog:StoCatalogProvider=async(q:Queryable,request:QuoteRequest)=>{
  if(!uuid.safeParse(request.centerId).success)throw bad('sto_catalog_scope');
  const center=await q.one<{id:string}>('select id::text from service_centers where id=$1 for share',[request.centerId]);
  if(center?.id!==request.centerId)throw forbidden();
  const row=await latest(q,request.centerId);
  if(!row||row.version!==request.catalogRevision)throw conflict('sto_catalog_changed');
  return decodeStoServiceCatalog(row,request.centerId);
};

export type StoCatalogReceiptScope=Readonly<{
  actorId:string;sessionHash:string;centerId:string;requestKey:string;expectedVersion:number;
}>;
/** Independent historical disclosure policy. Current ownership alone is not
 * proof of continuous entitlement to historical revisions. */
export interface StoCatalogReceiptAuthority{
  authorize(q:Queryable,scope:StoCatalogReceiptScope):Promise<boolean>;
}
export type StoCatalogReceipt=Readonly<
  {kind:'not_observed';centerId:string}|
  {kind:'observed';centerId:string;requestKey:string;revision:string;fingerprint:string}
>;

export class StoServiceCatalog{
  constructor(private db:Db){}
  private async session(q:Queryable,user:AuthUser,hash:string){
    if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))throw forbidden();
    if(!(await q.one('select 1 from sessions where user_id=$1 and token_hash=$2 and expires_at>clock_timestamp() for share',[user.id,hash])))throw forbidden();
  }
  private async scope(q:Queryable,user:AuthUser,centerId:string,hash:string,write:boolean){
    if(this.db.driver!=='pg'||!uuid.safeParse(centerId).success||!uuid.safeParse(user.id).success||!user.roles.includes('service'))throw forbidden();
    const actor=await q.one<{id:string}>(`select id from users where id=$1 and 'service'=any(roles)
      and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[user.id]);
    if(actor?.id!==user.id)throw forbidden();
    const center=await q.one<{owner_id:string}>('select owner_id from service_centers where id=$1 '+(write?'for update':'for share'),[centerId]);
    if(center?.owner_id!==user.id)throw forbidden();
    await this.session(q,user,hash);
  }
  async current(user:AuthUser,hash:string,centerId:string){
    return this.db.tx(async q=>{
      await this.scope(q,user,centerId,hash,false);
      const row=await latest(q,centerId);
      const snapshot=row?decodeStoServiceCatalog(row,centerId):null;
      await this.session(q,user,hash);
      return {centerId,snapshot,fingerprint:row?.fingerprint??null};
    });
  }
  /** Lookup only: never calls replace, appends or reserves a request key. */
  async receipt(user:AuthUser,hash:string,centerId:string,raw:unknown,authority:StoCatalogReceiptAuthority):Promise<StoCatalogReceipt>{
    const p=command.safeParse(raw);if(!p.success)throw bad('sto_catalog_change');
    const c=p.data,inputs=normalized(c.items);
    return this.lookupReceipt(user,hash,centerId,c,authority,snapshot=>
      JSON.stringify(snapshot.items.map(inputOf))===JSON.stringify(inputs));
  }
  async receiptByDigest(user:AuthUser,hash:string,centerId:string,raw:unknown,authority:StoCatalogReceiptAuthority):Promise<StoCatalogReceipt>{
    const p=stoCatalogDigestReceiptSchema.safeParse(raw);if(!p.success)throw bad('sto_catalog_receipt');
    const c=p.data;
    return this.lookupReceipt(user,hash,centerId,c,authority,snapshot=>
      stoCatalogCommandDigest(centerId,{expectedVersion:c.expectedVersion,requestKey:c.requestKey,
        items:snapshot.items.map(inputOf)})===c.commandDigest);
  }
  private async lookupReceipt(user:AuthUser,hash:string,centerId:string,
    c:{requestKey:string;expectedVersion:number},authority:StoCatalogReceiptAuthority,
    matches:(snapshot:CatalogQuoteSnapshot)=>boolean):Promise<StoCatalogReceipt>{
    const scope=Object.freeze({actorId:user.id,sessionHash:hash,centerId,requestKey:c.requestKey,expectedVersion:c.expectedVersion});
    if(typeof authority?.authorize!=='function')throw forbidden();
    return this.db.tx(async q=>{
      await this.scope(q,user,centerId,hash,false);
      if(await authority.authorize(q,scope)!==true)throw forbidden();
      const prior=await q.one<Row>('select '+columns+' from sto_service_catalog_revisions where center_id=$1 and request_key=$2',[centerId,c.requestKey]);
      let receipt:StoCatalogReceipt={kind:'not_observed',centerId};
      if(prior&&prior.author_id===user.id&&prior.request_key===c.requestKey&&prior.version===String(c.expectedVersion+1)){
        const snapshot=decodeStoServiceCatalog(prior,centerId);
        if(matches(snapshot))
          receipt={kind:'observed',centerId,requestKey:c.requestKey,revision:snapshot.revision,fingerprint:prior.fingerprint};
      }
      if(await authority.authorize(q,scope)!==true)throw forbidden();
      await this.session(q,user,hash);
      return receipt;
    });
  }
  async replace(user:AuthUser,hash:string,centerId:string,raw:unknown){
    const p=command.safeParse(raw);if(!p.success)throw bad('sto_catalog_change');
    const c=p.data,inputs=normalized(c.items);
    return this.db.tx(async q=>{
      await this.scope(q,user,centerId,hash,true);
      const prior=await q.one<Row>('select '+columns+' from sto_service_catalog_revisions where center_id=$1 and request_key=$2',[centerId,c.requestKey]);
      if(prior){
        const snapshot=decodeStoServiceCatalog(prior,centerId);
        if(prior.author_id!==user.id||Number(prior.version)!==c.expectedVersion+1||
          JSON.stringify(snapshot.items.map(inputOf))!==JSON.stringify(inputs))throw conflict('sto_catalog_retry_mismatch');
        await this.session(q,user,hash);
        return {centerId,revision:snapshot.revision,fingerprint:prior.fingerprint};
      }
      const last=await latest(q,centerId);
      if(Number(last?.version??0)!==c.expectedVersion)throw conflict('sto_catalog_changed');
      const old=last?decodeStoServiceCatalog(last,centerId).items:[];
      const next=c.expectedVersion+1,items=nextStoCatalogItems(old,inputs,next);
      if(JSON.stringify(old.map(inputOf))===JSON.stringify(items.map(inputOf)))throw conflict('sto_catalog_unchanged');
      const {payload,fingerprint}=serialize(centerId,String(next),items);
      await this.session(q,user,hash);
      await q.query(`insert into sto_service_catalog_revisions(center_id,version,author_id,request_key,payload,fingerprint)
        values ($1,$2,$3,$4,$5,$6)`,[centerId,next,user.id,c.requestKey,payload,fingerprint]);
      await this.session(q,user,hash);
      return {centerId,revision:String(next),fingerprint};
    });
  }
}
