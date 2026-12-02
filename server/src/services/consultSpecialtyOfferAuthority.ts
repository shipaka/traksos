import type {Queryable} from '../db/index.ts';
import {createHash} from 'node:crypto';

const audiences=['client','privacy'] as const;
type Audience=typeof audiences[number];
type Row={id:string;audience:Audience;version:string;body:string;effective_at:Date|string;published_at:Date|string};
export type ConsultOfferProof=Readonly<{revision:string;clientOfferId:string;privacyOfferId:string}>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown)=>v instanceof Date?v.getTime():typeof v==='string'?Date.parse(v):NaN;
async function now(q:Queryable){
  const row=await q.one<{at:string}>('select clock_timestamp()::text as at');
  return row&&typeof row.at==='string'&&Number.isFinite(Date.parse(row.at))?row.at:null;
}
async function current(q:Queryable,a:Audience,at:string){
  const rows=await q.query<Row>(`select id,audience,version,body,effective_at,published_at from offers
    where audience=$1 and effective_at<=$2::timestamptz order by effective_at desc,published_at desc,id limit 2 for share`,[a,at]);
  const r=rows[0],next=rows[1];
  if(!r||!uuid(r.id)||r.audience!==a||typeof r.version!=='string'||!r.version.trim()||r.version.length>20||
    typeof r.body!=='string'||!r.body.trim()||Buffer.byteLength(r.body,'utf8')>1048576||
    !Number.isFinite(time(r.effective_at))||!Number.isFinite(time(r.published_at))||time(r.effective_at)>Date.parse(at))return null;
  // Canonical current order has no final tie breaker. Ambiguity must fail
  // closed instead of silently choosing a different legal revision.
  if(next&&time(next.effective_at)===time(r.effective_at)&&time(next.published_at)===time(r.published_at))return null;
  return r;
}
function fingerprint(rows:readonly Row[]){
  return createHash('sha256').update('traksos:consult-offers:v1\n').update(JSON.stringify(rows.map(r=>[
    r.audience,r.id,r.version,r.body,time(r.effective_at),time(r.published_at)]))).digest('hex');
}
/** Only the legal component of terms. NOT complete order authorization.
 * Caller must hold canonical live actor/vehicle/session locks. Reuses the
 * publisher/acceptor audience locks and verifies accepted actual revisions.
 * Missing documents deliberately deny specialty quote eligibility.
 */
export async function lockedConsultOfferProof(q:Queryable,actorId:string):Promise<ConsultOfferProof|null>{
  if(!uuid(actorId))return null;
  for(const a of audiences)await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-offers:'+a]);
  const at=await now(q);if(!at)return null;
  const rows:Row[]=[];
  for(const a of audiences){
    const r=await current(q,a,at);if(!r)return null;
    const consent=await q.one<{ok:number}>('select 1 as ok from consents where user_id=$1 and offer_id=$2 for share',[actorId,r.id]);
    if(consent?.ok!==1)return null;
    rows.push(r);
  }
  const end=await now(q);
  if(!end||Date.parse(end)<Date.parse(at))return null;
  // Future-effective publication can become current even under the lock.
  const final:Row[]=[];
  for(const a of audiences){const r=await current(q,a,end);if(!r)return null;final.push(r);}
  const digest=fingerprint(rows);
  if(fingerprint(final)!==digest)return null;
  return Object.freeze({revision:'consult-offers:'+digest,clientOfferId:rows[0].id,privacyOfferId:rows[1].id});
}
