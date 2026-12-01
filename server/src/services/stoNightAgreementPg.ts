import type { Db, Queryable } from '../db/index.ts';
import type { NightAgreement, NightPolicy } from '../domain/stoNightAgreement.ts';
import { storeNightAgreementInbox } from './stoNightAgreementInbox.ts';
import type { NightAgreementStore, NightAgreementTx, NightScope } from './stoNightAgreement.ts';

type UserRow = {id:string;roles:string[];status:string;owner_id:string|null};
type BookingRow = {id:string;center_id:string;client_id:string;created_by:string|null;
  vehicle_id:string|null;status:string;revision:string};
type CenterRow = {id:string;owner_id:string;paused:boolean;revision:string};
export type NightInboxOptions = {schemaReady:true;maxDailyPerBooking:number};
export type VersionedNightPolicy = NightPolicy & { version:string; allowDriver?:boolean };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;

/** Inactive candidate: requires candidate SQL and approved deployment policy. */
export class PgNightAgreementStore implements NightAgreementStore {
  private readonly policy: Readonly<VersionedNightPolicy>;
  private readonly inbox: Readonly<NightInboxOptions>|undefined;
  constructor(private readonly db: Db, policy: VersionedNightPolicy, inbox?:NightInboxOptions) {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(policy.version)||
        ![policy.startMinute,policy.endMinute,policy.maxDurationMinutes].every(Number.isSafeInteger)||
        policy.startMinute<0||policy.startMinute>=1440||policy.endMinute<0||policy.endMinute>=policy.startMinute||
        policy.maxDurationMinutes<=0||policy.maxDurationMinutes>1440||
        (policy.allowDriver!==undefined&&typeof policy.allowDriver!=='boolean')) throw new Error('invalid_policy_version');
    this.policy = Object.freeze({...policy});
    if(inbox!==undefined && (inbox.schemaReady!==true || !Number.isSafeInteger(inbox.maxDailyPerBooking) ||
      inbox.maxDailyPerBooking<1 || inbox.maxDailyPerBooking>100))throw new Error('invalid_night_inbox_options');
    this.inbox=inbox?Object.freeze({...inbox}):undefined;
  }
  transaction<T>(work:(tx:NightAgreementTx)=>Promise<T>):Promise<T> {
    return this.db.tx(q=>work(new PgNightTx(q,this.policy,this.inbox)));
  }
}

class PgNightTx implements NightAgreementTx {
  private locked: {hash:string;actor:string;scope:NightScope}|null = null;
  constructor(private readonly q:Queryable,private readonly policy:Readonly<VersionedNightPolicy>,
    private readonly inbox?:Readonly<NightInboxOptions>) {}
  async lockAuthorizedScope(sessionHash:string,bookingId:string):Promise<NightScope|null> {
    this.locked=null;
    if (!hash.test(sessionHash) || !uuid.test(bookingId)) return null;
    // Lock the live user and session; password rotation/logout and role changes
    // must serialize with an in-flight agreement. Db.tx retries deadlocks.
    const u = await this.q.one<UserRow>(
      `select u.id,u.roles,u.status,u.owner_id from sessions s join users u on u.id=s.user_id
         where s.token_hash=$1 and s.expires_at>clock_timestamp()
           and u.admin_preview_until is null and u.deleted_at is null and u.delete_requested_at is null
         for update of u,s`,[sessionHash]);
    if (!u || u.status!=='active' || u.roles.some(r=>r==='admin'||r==='moderator')) return null;
    const b = await this.q.one<BookingRow>(
      `select id,center_id,client_id,created_by,vehicle_id,status,night_binding_revision::text as revision
         from service_bookings where id=$1 for update`,[bookingId]);
    if (!b) return null;
    const c = await this.q.one<CenterRow>(
      `select id,owner_id,paused,night_schedule_revision::text as revision
         from service_centers where id=$1 for update`,[b.center_id]);
    if (!c) return null;
    const station = u.roles.includes('service') && c.owner_id===u.id;
    let customer = (u.roles.includes('client')||(this.policy.allowDriver===true&&u.roles.includes('driver'))) && !u.owner_id && b.client_id===u.id;
    if (!customer && this.policy.allowDriver===true && u.roles.includes('driver') && u.owner_id===b.client_id &&
        b.created_by===u.id && b.vehicle_id) {
      customer = !!await this.q.one(
        'select id from vehicles where id=$1 and owner_id=$2 and driver_id=$3 for update',
        [b.vehicle_id,b.client_id,u.id]);
    }
    if (station===customer) return null;
    // Check session again after any time spent acquiring locks.
    if (!await this.sessionLive(sessionHash,u.id)) return null;
    const scope:NightScope = {
      party:station?'station':'customer', policy:{...this.policy},
      binding:{bookingId:b.id,centerId:c.id,bookingRevision:b.revision,
        scheduleRevision:c.revision+':'+this.policy.version},
      canNegotiate:!c.paused && ['new','clarify','expected'].includes(b.status),
    };
    this.locked={hash:sessionHash,actor:u.id,scope};
    return scope;
  }
  private sessionLive(sessionHash:string,actor:string) {
    return this.q.one(`select 1 from sessions s join users u on u.id=s.user_id
       where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
         and u.status='active' and u.admin_preview_until is null and u.deleted_at is null and u.delete_requested_at is null`,
      [sessionHash,actor]);
  }
  async latest(bookingId:string):Promise<NightAgreement|null> {
    if (!this.locked || this.locked.scope.binding.bookingId!==bookingId) throw new Error('not_found');
    const row=await this.q.one<{snapshot:NightAgreement}>(
      'select snapshot from sto_night_agreement_revisions where booking_id=$1 order by revision desc limit 1',
      [bookingId]);
    return row?.snapshot??null;
  }
  async append(sessionHash:string,expectedRevision:number,next:NightAgreement):Promise<boolean> {
    const l=this.locked;
    if (!l || l.hash!==sessionHash || next.bookingId!==l.scope.binding.bookingId ||
        next.centerId!==l.scope.binding.centerId ||
        next.bookingRevision!==l.scope.binding.bookingRevision ||
        next.scheduleRevision!==l.scope.binding.scheduleRevision ||
        next.revision!==expectedRevision+1 || !l.scope.canNegotiate) return false;
    if (!await this.sessionLive(sessionHash,l.actor)) throw new Error('not_found');
    // Canonical booking row lock serializes all cooperating writers; the
    // unique key is a second guard. Never overwrite historical revisions.
    const row=await this.q.one(
      `insert into sto_night_agreement_revisions(booking_id,center_id,revision,actor_id,snapshot)
       select $1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::jsonb
       where coalesce((select max(revision) from sto_night_agreement_revisions where booking_id=$1),0)=$6::bigint
       on conflict (booking_id,revision) do nothing returning revision`,
      [next.bookingId,next.centerId,next.revision,l.actor,JSON.stringify(next),expectedRevision]);
    if(!row)return false;
    if(this.inbox)await storeNightAgreementInbox(this.q,{bookingId:next.bookingId,revision:next.revision,
      policyVersion:this.policy.version,maxDaily:this.inbox.maxDailyPerBooking});
    return true;
  }
}
