import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {assertRegionalTariff,CoverageError} from '../domain/regionalCoverage.ts';
import type {LocationIssueScope} from './orderLocationProposalStore.ts';

type Party='owner'|'performer';
type OrderRow={id:string;client_id:string;created_by:string;performer_id:string|null;service:string;status:string;
  location_region:string|null;zone_id:string;lat:number|null;lng:number|null;call_out_amount:number|null;
  case_root_id:string|null;continuation_of:string|null;consult_of:string|null;parallel_consent:unknown;
  estimate:unknown;bill:unknown;payment_method:string;client_fee_pct:string;discount_amount:number;work_amount:number|null};
type UserRow={id:string;roles:string[];status:string;owner_id:string|null;admin_preview_until:unknown;
  delete_requested_at:unknown;deleted_at:unknown};
type ProfileRow={user_id:string;kind:string;verification:string};
type SessionRow={user_id:string;token_hash:string;expires_ms:string};
type FinancialRow={identity:string;payload:string;state:string|null};
export interface LockedLocationAuthority {
  actorId:string;role:Party;orderId:string;ownerId:string;performerId:string;
  service:string;status:'accepted'|'en_route';location:{lat:number;lng:number;regionId:string;zoneId:string};
  agreedCallOut:number;sessionExpiresAtMs:number;
}
/** Diagnostic baseline, NOT proof of a complete locked financial invariant.
 * Do not substitute baselineDigest for T5 financialDigest or set verified=true. */
export interface LockedLocationBaseline {
  authority:LockedLocationAuthority;baselineDigest:string;coverage:'partial';financialChangeVerified:false;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=2147483647;
function ms(v:unknown):number|null{
  if(typeof v!=='string'||!/^\d{1,16}$/.test(v))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=0&&n<=8_640_000_000_000_000?n:null;
}
async function clock(q:Queryable):Promise<number|null>{
  return ms((await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms);
}
function active(u:UserRow|undefined):u is UserRow{
  return !!u&&u.status==='active'&&u.admin_preview_until===null&&u.delete_requested_at===null&&u.deleted_at===null&&
    u.owner_id===null&&Array.isArray(u.roles)&&!u.roles.includes('admin')&&!u.roles.includes('moderator');
}
const ROAD=new Set(['electric','air','autonomy','tyre','hydraulics','diag','tow']);
const MAX_ROWS=128; // provisional bounded internal read
const sources=[
  {table:'payments',where:'t.order_id=$1',id:'t.id',state:'t.status',allowed:['held','captured','cancelled','failed','refunded','partially_refunded']},
  {table:'ledger_entries',where:'t.order_id=$1',id:'t.id',state:'null::text'},
  {table:'payouts',where:'t.order_id=$1',id:'t.id',state:'t.status',allowed:['paid','failed']},
  {table:'bonus_entries',where:'t.order_id=$1',id:'t.id',state:'null::text'},
  {table:'payment_create_intents',where:'t.order_id=$1',id:'t.id',state:'t.status',allowed:['ready']},
  {table:'payment_capture_intents',where:'t.order_id=$1',id:'t.id',state:'t.status',allowed:['settled']},
  {table:'payment_cancel_intents',where:'t.order_id=$1',id:'t.id',state:'t.status',allowed:[]},
  {table:'payment_refund_requests',where:'t.payment_id in (select id from payments where order_id=$1)',id:'t.id',state:'t.status',allowed:['succeeded','failed']},
  {table:'tochka_invoice_documents',where:'t.order_id=$1',id:'t.payment_id',state:'t.status',allowed:['issued']},
] as const;

/** Only inside caller-owned PostgreSQL transaction, under common order-first
 * lock protocol. No data returned to HTTP; no writes, no external calls.
 * Locks existing rows, not absent rows or all financial writer paths. */
export async function readLockedLocationBaseline(q:Queryable,scope:Readonly<LocationIssueScope>):Promise<LockedLocationBaseline|null>{
  if(!scope||!uuid(scope.orderId)||!uuid(scope.actorId)||!hash(scope.sessionHash))return null;
  const s={...scope};
  const o=await q.one<OrderRow>(`select id,client_id,created_by,performer_id,service,status,location_region,zone_id,lat,lng,
    call_out_amount,case_root_id,continuation_of,consult_of,parallel_consent,estimate,bill,payment_method,client_fee_pct,
    discount_amount,work_amount from orders where id=$1 and (client_id=$2 or performer_id=$2) for update`,[s.orderId,s.actorId]);
  if(!o||o.id!==s.orderId||!uuid(o.client_id)||!uuid(o.performer_id)||o.client_id===o.performer_id||
    (s.actorId!==o.client_id&&s.actorId!==o.performer_id)||(o.status!=='accepted'&&o.status!=='en_route')||
    !ROAD.has(o.service)||o.case_root_id!==null||o.continuation_of!==null||o.consult_of!==null||o.parallel_consent!==null||
    o.created_by!==o.client_id||o.bill!==null||o.work_amount!==null||!money(o.call_out_amount)||!money(o.discount_amount)||
    (o.location_region!=='spb'&&o.location_region!=='lo')||typeof o.lat!=='number'||typeof o.lng!=='number'||
    !Number.isFinite(o.lat)||!Number.isFinite(o.lng)||(o.lat===0&&o.lng===0))return null;
  try{assertRegionalTariff({service:o.service,regionId:o.location_region,zoneId:o.zone_id,lat:o.lat,lng:o.lng},true);}
  catch(e){if(e instanceof CoverageError)return null;throw e;}
  const linked=await q.one<{id:string}>(`select id from orders where case_root_id=$1 or continuation_of=$1 or consult_of=$1
    order by id limit 1 for update`,[o.id]);
  if(linked)return null;
  const people=await q.query<UserRow>(`select id,roles,status,owner_id,admin_preview_until,delete_requested_at,deleted_at
    from users where id in ($1,$2) order by id for update`,[o.client_id,o.performer_id]);
  const owner=people.find(u=>u.id===o.client_id),performer=people.find(u=>u.id===o.performer_id);
  const roleNeeded=o.service==='tow'?'tow':'master';
  if(people.length!==2||!active(owner)||!active(performer)||!owner.roles.includes('client')||
    owner.roles.some(r=>r!=='client')||!performer.roles.includes(roleNeeded)||
    performer.roles.some(r=>r!==roleNeeded&&!(roleNeeded==='master'&&r==='service')))return null;
  const profile=await q.one<ProfileRow>(`select user_id,kind,verification from performer_profiles where user_id=$1 for update`,[o.performer_id]);
  if(!profile||profile.user_id!==o.performer_id||profile.kind!==roleNeeded||profile.verification!=='approved')return null;
  const session=await q.one<SessionRow>(`select user_id,token_hash,floor(extract(epoch from expires_at)*1000)::text as expires_ms
    from sessions where token_hash=$1 and user_id=$2 for update`,[s.sessionHash,s.actorId]);
  const expiry=ms(session?.expires_ms);
  if(!session||session.user_id!==s.actorId||session.token_hash!==s.sessionHash||expiry===null)return null;
  const now=await clock(q);if(now===null||now>=expiry)return null;
  // Read only exact row payloads in PostgreSQL's canonical jsonb text form;
  // do not include provider references, payloads, or session secrets in output.
  const chunks:unknown[]=[['location-financial-baseline-v1',o.id,o.payment_method,o.call_out_amount,o.client_fee_pct,
    o.discount_amount,o.work_amount,o.estimate,o.bill]];
  for(const src of sources){
    const rows=await q.query<FinancialRow>(`select ${src.id}::text as identity,to_jsonb(t)::text as payload,${src.state} as state
      from ${src.table} t where ${src.where} order by ${src.id} limit ${MAX_ROWS+1} for update of t`,[o.id]);
    if(rows.length>MAX_ROWS)return null;
    const seen=new Set<string>();
    for(const r of rows){
      if(typeof r.identity!=='string'||!r.identity||seen.has(r.identity)||typeof r.payload!=='string'||
        ('allowed' in src&&!(src.allowed as readonly (string|null)[]).includes(r.state)))return null;
      seen.add(r.identity);
    }
    chunks.push([src.table,rows.map(r=>[r.identity,r.payload])]);
  }
  const end=await clock(q);if(end===null||end<now||end>=expiry)return null;
  return {authority:{actorId:s.actorId,role:s.actorId===o.client_id?'owner':'performer',orderId:o.id,
    ownerId:o.client_id,performerId:o.performer_id,service:o.service,status:o.status,
    location:{lat:o.lat,lng:o.lng,regionId:o.location_region,zoneId:o.zone_id},agreedCallOut:o.call_out_amount,
    sessionExpiresAtMs:expiry},baselineDigest:createHash('sha256').update(JSON.stringify(chunks)).digest('hex'),
    coverage:'partial',financialChangeVerified:false};
}
