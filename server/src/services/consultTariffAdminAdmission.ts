import type {Db,Queryable} from '../db/index.ts';
import type {TariffAdminHttpDeps} from '../http/consultTariffAdminRoutes.ts';

type Reserve=TariffAdminHttpDeps['reserve'];
type Lane=Parameters<Reserve>[1];
type Rule=Readonly<{windowSeconds:number;session:number;actor:number;global:number}>;
export type ConsultTariffAdminAdmissionPolicy=Readonly<Record<Lane,Rule>>;
const lanes=['review','confirmation','decision'] as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
/** No production defaults. Hard safety ceilings constrain explicit reviewed
 * configuration; example values in tests are synthetic, not policy approval. */
function copyPolicy(raw:unknown):ConsultTariffAdminAdmissionPolicy|null{
  if(!exact(raw,lanes))return null;
  const copy={} as Record<Lane,Rule>;
  for(const lane of lanes){
    const r=raw[lane],password=lane==='confirmation';
    const maxSession=password?10:120,maxActor=password?10:240,maxGlobal=password?60:1000;
    if(!exact(r,['windowSeconds','session','actor','global'])||
      !integer(r.windowSeconds,password?900:60,3600)||!integer(r.session,1,maxSession)||
      !integer(r.actor,r.session,maxActor)||!integer(r.global,r.actor,maxGlobal))return null;
    copy[lane]=Object.freeze({windowSeconds:r.windowSeconds,session:r.session,actor:r.actor,global:r.global});
  }
  return Object.freeze(copy);
}
class AdmissionDenied extends Error {}
type CounterScope='global'|'actor'|'session';
/** The DB clock is shared by replicas; one timestamp per transaction.
 * Fixed windows are anchored to their first accepted reservation. A backward
 * clock jump fails closed. All counter writes commit together or roll back. */
async function charge(q:Queryable,lane:Lane,scope:CounterScope,identity:string,actorId:string|null,sessionHash:string|null,
  at:string,rule:Rule,limit:number){
  const row=await q.one<{used:number}>(
    `insert into consult_tariff_admin_admission(lane,scope,identity,actor_id,session_hash,window_start,used)
       values($1,$2,$3,$4,$5,$6::timestamptz,1)
       on conflict(lane,scope,identity) do update set
         window_start=case when consult_tariff_admin_admission.window_start <= $6::timestamptz - $7::integer*interval '1 second'
                           then $6::timestamptz else consult_tariff_admin_admission.window_start end,
         used=case when consult_tariff_admin_admission.window_start <= $6::timestamptz - $7::integer*interval '1 second'
                   then 1 else consult_tariff_admin_admission.used+1 end
       where consult_tariff_admin_admission.actor_id is not distinct from excluded.actor_id
         and consult_tariff_admin_admission.session_hash is not distinct from excluded.session_hash
         and consult_tariff_admin_admission.window_start <= $6::timestamptz
         and (consult_tariff_admin_admission.window_start <= $6::timestamptz - $7::integer*interval '1 second'
              or consult_tariff_admin_admission.used < $8)
       returning used`,[lane,scope,identity,actorId,sessionHash,at,rule.windowSeconds,limit]);
  if(!row||!integer(row.used,1,limit))throw new AdmissionDenied();
}
export function createConsultTariffAdminAdmission(db:Db,approvers:readonly string[],raw:unknown,enabled=false):Reserve|null{
  const policy=copyPolicy(raw);
  if(enabled!==true||db.driver!=='pg'||!policy||!Array.isArray(approvers)||!approvers.length||approvers.length>128||
     !approvers.every(uuid)||new Set(approvers).size!==approvers.length)return null;
  const actors=new Set(approvers);
  return async(b,lane)=>{
    if(!b||!actors.has(b.actorId)||!hash(b.sessionHash)||!lanes.includes(lane))return false;
    const {actorId,sessionHash}=b,rule=policy[lane];
    try{
      return await db.tx(async q=>{
        // Admission uses no pricing lock, and commits before expensive work.
        // Lock order: canonical user -> session -> global -> actor -> session counter.
        const a=await q.one<{id:string}>("select id from users where id=$1 and status='active' and roles=array['admin']::text[] and owner_id is null and admin_preview_until is null and delete_requested_at is null and deleted_at is null for share",[actorId]);
        if(a?.id!==actorId)return false;
        const live=await q.one<{ok:number}>('select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[sessionHash,actorId]);
        if(live?.ok!==1)return false;
        const clock=await q.one<{at:string}>('select clock_timestamp()::text as at');
        if(!clock||typeof clock.at!=='string'||!clock.at.length)throw new AdmissionDenied();
        await charge(q,lane,'global','*',null,null,clock.at,rule,rule.global);
        await charge(q,lane,'actor',actorId,actorId,null,clock.at,rule,rule.actor);
        await charge(q,lane,'session',sessionHash,actorId,sessionHash,clock.at,rule,rule.session);
        const final=await q.one<{ok:number}>('select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[sessionHash,actorId]);
        if(final?.ok!==1)throw new AdmissionDenied();
        return true;
      })===true;
    }catch{
      // Denial, failed SQL or ambiguous commit never authorizes downstream work.
      // No automatic request retry and no local-memory fallback.
      return false;
    }
  };
}
