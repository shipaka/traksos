import {randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {LeaseReminderSnapshot} from '../domain/fleetLeaseReminder.ts';
import {storeFleetLeaseReminderBatch,type LeaseReminderBatchSource,type LeaseReminderBatchResult,type LeaseReminderBatchScope} from './fleetLeaseReminderBatch.ts';
import type {LeaseReminderAuthority} from './fleetLeaseReminderInbox.ts';

type Job=LeaseReminderBatchScope&{businessDay:string;grantRevision:string;authorityEpoch:string;token:string;attempts:number};
type Row={business_day:string;grant_revision:string;organization_id:string;recipient_id:string;authority_epoch:string;claim_token:string;attempts:number};
type Binding={source:LeaseReminderBatchSource;authority:LeaseReminderAuthority};
type Options={leaseSeconds:number;retrySeconds:number;batchLimit:number};
export type LeaseReminderQueueRun={status:'idle'|'disabled'|'done'|'deferred'|'exhausted'|'lost'|'unavailable';batch?:LeaseReminderBatchResult};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&
  Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(Date.parse(v+'T00:00:00Z')).toISOString().slice(0,10)===v;
const today="(clock_timestamp() at time zone 'Europe/Moscow')::date";
const maxAttempts=128;
function decode(r:Row|undefined,token:string):Job|null{
  if(!r||!day(r.business_day)||!uuid(r.grant_revision)||!uuid(r.organization_id)||!uuid(r.recipient_id)||
    !uuid(r.authority_epoch)||r.claim_token!==token||!integer(r.attempts,1,maxAttempts))return null;
  return Object.freeze({businessDay:r.business_day,grantRevision:r.grant_revision,organizationId:r.organization_id,
    recipientId:r.recipient_id,authorityEpoch:r.authority_epoch,token,attempts:r.attempts});
}
async function bounded(q:Queryable){
  await q.query("set local statement_timeout = '3000ms'");
  await q.query("set local lock_timeout = '1000ms'");
}
const key=(j:Job)=>[j.businessDay,j.grantRevision,j.organizationId,j.recipientId,j.authorityEpoch,j.token,j.attempts];
const exact="business_day=$1::date and grant_revision=$2::uuid and organization_id=$3::uuid and recipient_id=$4::uuid "+
  "and authority_epoch=$5::uuid and claim_token=$6::uuid and attempts=$7 and state='running' "+
  "and lease_until>clock_timestamp() and business_day="+today;
async function fence(q:Queryable,j:Job,locked:boolean){
  const rows=await q.query<{claim_token:string}>('select claim_token::text from fleet_lease_reminder_queue where '+exact+
    (locked?' for update':''),key(j));
  return Array.isArray(rows)&&rows.length===1&&rows[0]?.claim_token===j.token;
}
function matches(j:Job,s:LeaseReminderBatchScope){return s.organizationId===j.organizationId&&s.recipientId===j.recipientId;}
function snapshot(j:Job,v:LeaseReminderSnapshot|null){
  return v&&v.snapshot.organizationId===j.organizationId&&v.snapshot.authorityEpoch===j.authorityEpoch&&
    v.snapshot.asOf===j.businessDay&&v.policy.recipientId===j.recipientId&&v.policy.authorityEpoch===j.authorityEpoch?v:null;
}
/** Internal queue service; invoke only from a separately approved bounded worker.
 * Pass AB's grant-bound source and authority, not a legacy unfenced reader.
 * Queue admission is not consent or evidence. No timer or external delivery. */
export function createFleetLeaseReminderQueue(db:Db,binding:Binding,allow:()=>boolean,options:Options){
  if(db.driver!=='pg'||typeof allow!=='function'||typeof binding?.source?.read!=='function'||
    typeof binding?.authority?.readLocked!=='function'||typeof binding.authority.reserve!=='function'||
    typeof binding.authority.stillCurrent!=='function'||!integer(options?.leaseSeconds,15,300)||
    !integer(options?.retrySeconds,30,900)||!integer(options?.batchLimit,1,100))
    throw Error('lease reminder queue dependencies');
  const {leaseSeconds,retrySeconds,batchLimit}=options,source=binding.source,authority=binding.authority;
  const gate=()=>allow()===true;
  async function admit(limit:number):Promise<number|null>{
    if(!integer(limit,1,1000))return null;
    try{
      if(!gate())return 0;
      return await db.tx(async q=>{
        await bounded(q);
        const rows=await q.query<{grant_revision:string}>(`
          with t as materialized (select ${today} as d), selected as (
            select t.d,g.grant_revision,g.organization_id,g.recipient_id,g.authority_epoch
            from fleet_lease_preference_grants g
            join fleet_lease_reminder_preferences p on p.organization_id=g.organization_id::text
              and p.recipient_id=g.recipient_id and p.authority_epoch=g.authority_epoch::text
            cross join t where g.revoked_at is null and p.enabled=true
              and not exists(select 1 from fleet_lease_reminder_queue j
                where j.business_day=t.d and j.grant_revision=g.grant_revision)
            order by g.grant_revision limit $1
          ) insert into fleet_lease_reminder_queue(business_day,grant_revision,organization_id,recipient_id,authority_epoch)
          select d,grant_revision,organization_id,recipient_id,authority_epoch from selected
          on conflict do nothing returning grant_revision::text`,[limit]);
        if(!Array.isArray(rows)||rows.length>limit||rows.some(r=>!uuid(r?.grant_revision))||
          new Set(rows.map(r=>r.grant_revision)).size!==rows.length||!gate())throw Error('queue admission unconfirmed');
        return rows.length;
      });
    }catch{return null;}
  }
  async function claim():Promise<Job|null>{
    return db.tx(async q=>{
      await bounded(q);
      // Bounded recovery of exhausted final-attempt claims. No past-day work.
      await q.query(`with expired as (
        select business_day,grant_revision from fleet_lease_reminder_queue
        where business_day=${today} and state='running' and attempts=128 and lease_until<=clock_timestamp()
        order by lease_until,grant_revision limit 100 for update skip locked
      ) update fleet_lease_reminder_queue j set state='exhausted',claim_token=null,lease_until=null
        from expired e where j.business_day=e.business_day and j.grant_revision=e.grant_revision`);
      const token=randomUUID();
      const rows=await q.query<Row>(`with next as (
        select business_day,grant_revision from fleet_lease_reminder_queue
        where business_day=${today} and attempts<128 and
          ((state='pending' and available_at<=clock_timestamp()) or
           (state='running' and lease_until<=clock_timestamp()))
        order by case when state='running' then lease_until else available_at end,grant_revision
        limit 1 for update skip locked
      ) update fleet_lease_reminder_queue j set state='running',attempts=j.attempts+1,
        claim_token=$1::uuid,lease_until=clock_timestamp()+$2::int*interval '1 second'
        from next n where j.business_day=n.business_day and j.grant_revision=n.grant_revision
        returning j.business_day::text,j.grant_revision::text,j.organization_id::text,
          j.recipient_id::text,j.authority_epoch::text,j.claim_token::text,j.attempts`,[token,leaseSeconds]);
      if(!Array.isArray(rows)||rows.length>1||!gate())throw Error('queue claim unconfirmed');
      if(!rows.length)return null;
      const j=decode(rows[0],token);if(!j)throw Error('invalid queue claim');
      return j;
    });
  }
  async function settle(j:Job,b:LeaseReminderBatchResult):Promise<LeaseReminderQueueRun['status']>{
    // A partial success is re-planned using durable receipts; a failure is
    // delayed. Even when the gate closes, never report an incomplete job done.
    const done=b.status==='complete'&&!b.more&&gate();
    const state=done?'done':j.attempts===maxAttempts?'exhausted':'pending';
    const delay=b.status==='partial'&&b.more&&b.unavailable===0&&b.stored>0?1:retrySeconds;
    return db.tx(async q=>{
      await bounded(q);
      const rows=await q.query<{grant_revision:string}>('update fleet_lease_reminder_queue set state=$8,claim_token=null,'+
        "lease_until=null,available_at=clock_timestamp()+$9::int*interval '1 second' where "+exact+
        ' returning grant_revision::text',[...key(j),state,delay]);
      if(!Array.isArray(rows)||rows.length>1||(rows.length===1&&rows[0]?.grant_revision!==j.grantRevision))
        throw Error('queue settlement unconfirmed');
      return rows.length===0?'lost':state==='pending'?'deferred':state;
    });
  }
  async function runOne():Promise<LeaseReminderQueueRun>{
    try{
      if(!gate())return {status:'disabled'};
      const j=await claim();if(!j)return {status:'idle'};
      const batch=await storeFleetLeaseReminderBatch(db,j,{
        enabled:gate,
        source:{async read(q,s){
          if(!matches(j,s)||!gate()||!await fence(q,j,false))return null;
          return snapshot(j,await source.read(q,s));
        }},
        authority:{
          async readLocked(q,s){
            if(!matches(j,s)||!gate())return null;
            // Canonical source locks precede queue locks; claim/settle only
            // touch the queue, never acquire canonical locks in reverse.
            const v=snapshot(j,await authority.readLocked(q,s));
            return v&&await fence(q,j,true)&&gate()?v:null;
          },
          async reserve(q,c){
            if(!matches(j,c)||c.authorityEpoch!==j.authorityEpoch||c.onDay!==j.businessDay||
              !gate()||!await fence(q,j,true))throw Error('queue lease lost');
            return authority.reserve(q,c);
          },
          async stillCurrent(q,c){
            return gate()&&matches(j,c)&&c.authorityEpoch===j.authorityEpoch&&c.onDay===j.businessDay&&
              await authority.stillCurrent!(q,c)===true&&await fence(q,j,true)&&gate();
          }
        }
      },batchLimit);
      return {status:await settle(j,batch),batch};
    }catch{return {status:'unavailable'};}
  }
  return {admit,runOne};
}
