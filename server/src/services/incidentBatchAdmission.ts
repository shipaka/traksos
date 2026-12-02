import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';

export type IncidentAdmissionMode='run'|'receipt'|'capability';
type Identity={actorId:string;sessionHash:string};
type Lane={windowSeconds:number;global:number;owner:number;session:number};
export type IncidentAdmissionPolicy={enabled:boolean;permanentOwnerId:string;
  lanes:Record<IncidentAdmissionMode,Lane>;
  authorizeLocked:(q:Queryable,i:Identity,mode:IncidentAdmissionMode)=>Promise<boolean>};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const modes=['run','receipt','capability'] as const;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function laneValid(l:Lane|undefined,mode:IncidentAdmissionMode):l is Lane{
  const min=mode==='run'?25:1;
  return !!l&&integer(l.windowSeconds,60,3600)&&integer(l.global,min,10000)&&
    integer(l.owner,min,l.global)&&integer(l.session,min,l.owner);
}
function validated(p:IncidentAdmissionPolicy|undefined){
  return p?.enabled===true&&uuid.test(p.permanentOwnerId)&&typeof p.authorizeLocked==='function'&&
    modes.every(m=>laneValid(p.lanes?.[m],m));
}
type Counter={scope:string;scope_key:string;used:number;window_seconds:number;window_start:string};
type Scope={scope:'global'|'owner'|'session';key:string;ceiling:number};
type Clock={window_start:string};
const seconds=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,11})$/.test(v)&&Number.isSafeInteger(Number(v));
/** A committed charge is consumed even when later execution is denied or its
 * response is lost. No refund, automatic retry, in-memory fallback or release
 * of the separate P journal lane. All three counters share one transaction. */
export async function reserveIncidentBatchAdmission(db:Db,p:IncidentAdmissionPolicy|undefined,
  identity:Identity,mode:IncidentAdmissionMode,cost:number):Promise<boolean>{
  if(config.sandboxInstance||db.driver!=='pg'||!p||!validated(p)||!modes.includes(mode)||
    identity.actorId!==p.permanentOwnerId||!hex.test(identity.sessionHash)||
    !integer(cost,1,mode==='run'?25:1))return false;
  const i={actorId:identity.actorId,sessionHash:identity.sessionHash},lane={...p.lanes[mode]};
  const scopes:Scope[]=[
    {scope:'global',key:hash(['incident-admission-v1','global']),ceiling:lane.global},
    {scope:'owner',key:hash(['incident-admission-v1','owner',i.actorId]),ceiling:lane.owner},
    {scope:'session',key:hash(['incident-admission-v1','session',i.actorId,i.sessionHash]),ceiling:lane.session}
  ];
  try{return await db.tx(async q=>{
    await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
    if((await q.one<{primary:boolean}>('select not pg_is_in_recovery() as primary'))?.primary!==true)return false;
    // Dedicated lane namespace, not P's global execution advisory lock.
    // Order: admission advisory lock -> live identity -> grant fence -> counters.
    if((await q.one<{acquired:boolean}>('select pg_try_advisory_xact_lock($1::int,$2::int) as acquired',
      [1414679379,mode==='run'?181:mode==='receipt'?182:183]))?.acquired!==true)return false;
    const live=await q.one<{id:string}>(`select u.id::text from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
        and u.deleted_at is null and u.delete_requested_at is null and u.owner_id is null
        and u.roles=array['admin']::text[] and u.admin_preview_until is null for share of u,s`,[i.actorId,i.sessionHash]);
    if(live?.id!==i.actorId||await p.authorizeLocked(q,{...i},mode)!==true)return false;
    const clock=await q.one<Clock>(`select (floor(extract(epoch from clock_timestamp())/$1::integer)*$1::integer)::bigint::text as window_start`,[lane.windowSeconds]);
    if(!clock||!seconds(clock.window_start)||Number(clock.window_start)%lane.windowSeconds!==0)return false;
    const start=clock.window_start;
    // Persistent one-row-per-scope state also detects a backwards clock or
    // uncoordinated window change rather than issuing a new budget.
    const expected:{scope:Scope;previous:Counter|null;next:number}[]=[];
    for(const s of scopes){
      const row=await q.one<Counter>(`select scope,scope_key,used,window_seconds,window_start::text
        from public.incident_batch_admission where mode=$1 and scope=$2 and scope_key=$3 for update`,[mode,s.scope,s.key]);
      if(row&&(!seconds(row.window_start)||row.scope!==s.scope||row.scope_key!==s.key||
        row.window_seconds!==lane.windowSeconds||Number(row.window_start)>Number(start)||
        Number(row.window_start)%lane.windowSeconds!==0||!integer(row.used,1,10000)))return false;
      const used=row?.window_start===start?row.used:0;
      if(used+cost>s.ceiling)return false;
      expected.push({scope:s,previous:row,next:used+cost});
    }
    // No writes occur until all scopes pass. Any acknowledgement mismatch
    // throws so that an already written earlier counter rolls back.
    for(const e of expected){
      const s=e.scope,old=e.previous;
      const row=old?await q.one<Counter>(`update public.incident_batch_admission set used=$4,window_start=$5::bigint
        where mode=$1 and scope=$2 and scope_key=$3 and used=$6 and window_start=$7::bigint
          and window_seconds=$8 returning scope,scope_key,used,window_seconds,window_start::text`,
        [mode,s.scope,s.key,e.next,start,old.used,old.window_start,lane.windowSeconds]):
        await q.one<Counter>(`insert into public.incident_batch_admission(mode,scope,scope_key,used,window_seconds,window_start)
          values($1,$2,$3,$4,$5,$6::bigint) returning scope,scope_key,used,window_seconds,window_start::text`,
          [mode,s.scope,s.key,e.next,lane.windowSeconds,start]);
      if(!row||row.scope!==s.scope||row.scope_key!==s.key||row.used!==e.next||
        row.window_seconds!==lane.windowSeconds||row.window_start!==start)throw Error('incident_admission_ack_mismatch');
    }
    return true;
  });}catch{return false;}
}
/** Fits S/V callback signatures. Same copied policy and storage for all
 * callers; never use separate process-local counters for the same lane. */
export function createIncidentBatchAdmission(db:Db,p:IncidentAdmissionPolicy|undefined){
  if(config.sandboxInstance||db.driver!=='pg'||!p||!validated(p))return null;
  const policy:IncidentAdmissionPolicy={...p,lanes:{run:{...p.lanes.run},receipt:{...p.lanes.receipt},capability:{...p.lanes.capability}}};
  return {
    reserveBatch:(i:Identity,n:number)=>reserveIncidentBatchAdmission(db,policy,i,'run',n),
    reserveReceipt:(i:Identity)=>reserveIncidentBatchAdmission(db,policy,i,'receipt',1),
    reserveCapability:(i:Identity)=>reserveIncidentBatchAdmission(db,policy,i,'capability',1)
  };
}
