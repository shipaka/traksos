import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {ContactActor} from './orderContactLifecycle.ts';
import type {ContactDriverHttpPolicy} from '../http/orderContactDriverRoutes.ts';

type Lane=Parameters<ContactDriverHttpPolicy['reserve']>[2];
type Scope='global'|'actor'|'session'|'actor_order';
export type ContactBudgetCaps=Readonly<Record<Lane,Readonly<Record<Scope,number>>>>;
type Config={
  caps:ContactBudgetCaps;
  /** Dedicated stable deployment secret; never an API or user-supplied key. */
  identityKey:Buffer;
  /** Independent, transaction-bound release/deployment gate. */
  verifiedDeployment(q:Queryable,lane:Lane):Promise<boolean>;
};
const lanes=['read','change','withdraw'] as const;
const scopes=['global','actor','session','actor_order'] as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function valid(a:ContactActor,orderId:string,lane:Lane){
  return uuid(a?.userId)&&typeof a.sessionHash==='string'&&/^[a-f0-9]{64}$/.test(a.sessionHash)&&
    uuid(orderId)&&lanes.includes(lane);
}
const capValid=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=1_000_000;
class ReservationDenied extends Error {}
type Participant={order_id:string;client_id:string;driver_id:string;actor_id:string;viewer:'owner'|'driver'};
/** Independent current participant check, NOT a command authorization.
 * Withdrawal lane does not require the arrival status. Historical withdrawals
 * after transfer are intentionally not enabled by this candidate. */
async function participant(q:Queryable,a:ContactActor,orderId:string,lane:Lane):Promise<Participant|null>{
  const r=await q.one<Participant>(`select o.id::text as order_id,o.client_id::text as client_id,
    d.id::text as driver_id,u.id::text as actor_id,
    case when u.id=own.id then 'owner' else 'driver' end as viewer
    from public.orders o
    join public.vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
    join public.users own on own.id=o.client_id
    join public.users d on d.id=v.driver_id and d.owner_id=own.id and d.id<>own.id
    join public.users u on u.id=$2 and u.id in (own.id,d.id)
    join public.sessions s on s.user_id=u.id and s.token_hash=$3
    where o.id=$1 and s.expires_at>clock_timestamp()
      and own.roles=array['client']::text[] and own.owner_id is null
      and d.roles=array['driver']::text[]
      and own.status='active' and d.status='active' and u.status='active'
      and own.deleted_at is null and d.deleted_at is null
      and own.delete_requested_at is null and d.delete_requested_at is null
      and own.admin_preview_until is null and d.admin_preview_until is null
      and ($4='withdraw' or (o.status in ('accepted','en_route') and
           o.service in ('electric','diag','air','autonomy','tyre','hydraulics','tow')))
    for share of o,v,own,d,u,s`,[orderId,a.userId,a.sessionHash,lane]);
  if(!r||r.order_id!==orderId||r.actor_id!==a.userId||!uuid(r.client_id)||!uuid(r.driver_id)||
     r.client_id===r.driver_id||
     (r.viewer==='owner'?r.client_id!==a.userId:r.viewer!=='driver'||r.driver_id!==a.userId))return null;
  return r;
}
const same=(a:Participant,b:Participant)=>a.order_id===b.order_id&&a.client_id===b.client_id&&
  a.driver_id===b.driver_id&&a.actor_id===b.actor_id&&a.viewer===b.viewer;
async function bucket(q:Queryable):Promise<string>{
  const r=await q.one<{bucket:string}>('select floor(extract(epoch from clock_timestamp())/60)::bigint::text as bucket');
  if(typeof r?.bucket!=='string'||!/^[1-9][0-9]{0,15}$/.test(r.bucket))throw new ReservationDenied();
  return r.bucket;
}
/** Candidate, no automatic mount. Four fixed-window counters in a single
 * PostgreSQL transaction, with distinct withdrawal budget. */
export function createOrderContactDriverBudget(db:Db,c:Config):Pick<ContactDriverHttpPolicy,'admit'|'reserve'>{
  if(db.driver!=='pg'||typeof c?.verifiedDeployment!=='function'||!Buffer.isBuffer(c.identityKey)||
     c.identityKey.length!==32)throw Error('canonical contact budget config required');
  const key=Buffer.from(c.identityKey);
  const caps=Object.fromEntries(lanes.map(lane=>[lane,Object.fromEntries(scopes.map(scope=>{
    const cap=c.caps?.[lane]?.[scope];if(!capValid(cap))throw Error('invalid contact budget cap');
    return [scope,cap];
  }))])) as ContactBudgetCaps;
  const gate=c.verifiedDeployment.bind(c);
  const digest=(scope:Scope,...parts:string[])=>createHmac('sha256',key)
    .update(JSON.stringify(['order-contact-budget-v1',scope,...parts])).digest('hex');
  async function check(q:Queryable,a:ContactActor,orderId:string,lane:Lane){
    if(await gate(q,lane)!==true)return null;
    const p=await participant(q,a,orderId,lane);
    return p&&await gate(q,lane)===true?p:null;
  }
  async function run(a:ContactActor,orderId:string,lane:Lane,reserve:boolean):Promise<boolean>{
    if(!valid(a,orderId,lane))return false;
    const actor={userId:a.userId,sessionHash:a.sessionHash};
    try{
      return await db.tx(async q=>{
        await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['order-contact:'+orderId]);
        const initial=await check(q,actor,orderId,lane);
        if(!initial)return false;
        if(!reserve)return true;
        const pinned={...initial};
        const minute=await bucket(q);
        const keys:Record<Scope,string>={
          global:'0'.repeat(64),actor:digest('actor',actor.userId),
          session:digest('session',actor.userId,actor.sessionHash),
          actor_order:digest('actor_order',actor.userId,orderId),
        };
        // Same order in every instance; global first, scoped rows afterwards.
        // On any refusal THROW to roll back all earlier increments.
        for(const scope of scopes){
          const cap=caps[lane][scope];
          const row=await q.one<{used:number}>(`insert into public.order_contact_driver_budgets
            (lane,scope,identity,bucket,used) values($1,$2,$3,$4::bigint,1)
            on conflict(lane,scope,identity,bucket) do update
            set used=order_contact_driver_budgets.used+1
            where order_contact_driver_budgets.used<$5
            returning used`,[lane,scope,keys[scope],minute,cap]);
          if(!row||!capValid(row.used)||row.used>cap)throw new ReservationDenied();
        }
        const last=await check(q,actor,orderId,lane);
        if(!last||!same(pinned,last)||await bucket(q)!==minute)throw new ReservationDenied();
        return true;
      });
    }catch{return false;}
  }
  return {admit:(a,o,l)=>run(a,o,l,false),reserve:(a,o,l)=>run(a,o,l,true)};
}
