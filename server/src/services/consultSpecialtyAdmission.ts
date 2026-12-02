import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';
import type {ConsultAdmission,ConsultAdmissionLane} from './consultSpecialtyComposition.ts';

const lanes=['issue','pending_reserve','pending_read','consent','receipt'] as const;
type Rule=Readonly<{windowSeconds:number;session:number;actor:number;global:number}>;
export type ConsultSpecialtyAdmissionPolicy=Readonly<Record<ConsultAdmissionLane,Rule>>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function copyPolicy(raw:unknown):ConsultSpecialtyAdmissionPolicy|null{
  if(!exact(raw,lanes))return null;
  const result={} as Record<ConsultAdmissionLane,Rule>;
  for(const lane of lanes){
    const rule=raw[lane],write=lane==='consent'||lane==='pending_reserve';
    if(!exact(rule,['windowSeconds','session','actor','global'])||
      !int(rule.windowSeconds,60,3600)||!int(rule.session,1,write?20:120)||
      !int(rule.actor,rule.session,write?40:240)||!int(rule.global,rule.actor,1000))return null;
    result[lane]=Object.freeze({windowSeconds:rule.windowSeconds,session:rule.session,actor:rule.actor,global:rule.global});
  }
  return Object.freeze(result);
}
type Principal=Parameters<ConsultAdmission>[0];
type User={id:string;roles:string[];owner_id:string|null;phone:string};
async function live(q:Queryable,p:Principal,h:string){
  const ids=[...new Set([p.actorId,p.clientId])].sort();
  const users=await q.query<User>("select id,roles,owner_id,phone from users where id=any($1::uuid[]) and status='active' and admin_preview_until is null and delete_requested_at is null and deleted_at is null order by id for share",[ids]);
  if(users.length!==ids.length||config.insurerPrimaryPhone&&users.some(u=>u.phone===config.insurerPrimaryPhone))return false;
  const owner=users.find(u=>u.id===p.clientId),actor=users.find(u=>u.id===p.actorId);
  if(!owner||!actor||owner.owner_id!==null||!Array.isArray(owner.roles)||owner.roles.length!==1||owner.roles[0]!=='client')return false;
  if(actor.id!==owner.id&&(!Array.isArray(actor.roles)||actor.roles.length!==1||actor.roles[0]!=='driver'||actor.owner_id!==owner.id))return false;
  return (await q.one<{ok:number}>('select 1 as ok from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp() for share',[h,p.actorId]))?.ok===1;
}
class Denied extends Error{}
async function charge(q:Queryable,lane:ConsultAdmissionLane,scope:'global'|'actor'|'session',id:string,actor:string|null,session:string|null,at:string,rule:Rule,limit:number){
  const row=await q.one<{used:number}>(`insert into public.consult_specialty_admission(lane,scope,identity,actor_id,session_hash,window_start,used)
    values($1,$2,$3,$4,$5,$6::timestamptz,1)
    on conflict(lane,scope,identity) do update set
    window_start=case when consult_specialty_admission.window_start <= $6::timestamptz-$7::integer*interval '1 second' then $6::timestamptz else consult_specialty_admission.window_start end,
    used=case when consult_specialty_admission.window_start <= $6::timestamptz-$7::integer*interval '1 second' then 1 else consult_specialty_admission.used+1 end
    where consult_specialty_admission.actor_id is not distinct from excluded.actor_id
      and consult_specialty_admission.session_hash is not distinct from excluded.session_hash
      and consult_specialty_admission.window_start <= $6::timestamptz
      and (consult_specialty_admission.window_start <= $6::timestamptz-$7::integer*interval '1 second' or consult_specialty_admission.used < $8)
    returning used`,[lane,scope,id,actor,session,at,rule.windowSeconds,limit]);
  if(!row||!int(row.used,1,limit))throw new Denied();
}
/** Dedicated client lanes, shared across processes. Actor and session budgets
 * cannot be reset by changing vehicle or employer. No defaults or fallback. */
export function createConsultSpecialtyAdmission(db:Db,raw:unknown,enabled=false):ConsultAdmission|null{
  const policy=copyPolicy(raw);
  if(enabled!==true||db.driver!=='pg'||!policy)return null;
  return async(p,h,lane)=>{
    if(!p||!uuid(p.actorId)||!uuid(p.clientId)||!hash(h)||!lanes.includes(lane))return false;
    const s=Object.freeze({actorId:p.actorId,clientId:p.clientId}),rule=policy[lane];
    try{return await db.tx(async q=>{
      if(!await live(q,s,h))return false;
      const clock=await q.one<{at:string}>('select clock_timestamp()::text as at');
      if(!clock||typeof clock.at!=='string'||!clock.at.length)throw new Denied();
      await charge(q,lane,'global','*',null,null,clock.at,rule,rule.global);
      await charge(q,lane,'actor',s.actorId,s.actorId,null,clock.at,rule,rule.actor);
      await charge(q,lane,'session',h,s.actorId,h,clock.at,rule,rule.session);
      if(!await live(q,s,h))throw new Denied();
      return true;
    })===true;}catch{return false;}
  };
}
