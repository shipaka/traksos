import type { Queryable } from '../db/index.ts';

type Booking = {id:string;center_id:string;client_id:string;status:string;revision:string};
type Center = {id:string;owner_id:string;paused:boolean;revision:string};
type Account = {id:string;roles:string[];status:string;owner_id:string|null;
  deleted_at:unknown;delete_requested_at:unknown;preview_valid:boolean};
type Revision = {revision:string;actor_id:string;snapshot:Record<string,unknown>};
export type NightInboxResult = 'stored'|'duplicate'|'ineligible'|'stale'|'limited';

const allowed = (u:Account|undefined) => !!u && u.status==='active' &&
  u.deleted_at===null && u.delete_requested_at===null && u.preview_valid===true &&
  !u.roles.some(r=>r==='admin'||r==='moderator');
const customer = (u:Account|undefined) => allowed(u) && !u!.owner_id &&
  u!.roles.includes('client');
const station = (u:Account|undefined) => allowed(u) && u!.roles.includes('service');

/**
 * Internal helper ONLY. Call after CAS append inside the very same Db.tx;
 * throw/rollback on storage failure. Never schedule historical replay.
 * Exact policy version is supplied by trusted server composition.
 * No driver notification or push until separately approved.
 */
export async function storeNightAgreementInbox(q:Queryable, input:{
  bookingId:string; revision:number; policyVersion:string; maxDaily:number;
}):Promise<NightInboxResult> {
  if (!Number.isSafeInteger(input.maxDaily) || input.maxDaily<1 || input.maxDaily>100 ||
      !Number.isSafeInteger(input.revision) || input.revision<=0 ||
      !/^[a-zA-Z0-9_-]{1,48}$/.test(input.policyVersion))
    throw new Error('invalid_night_inbox_input');
  const b=await q.one<Booking>(
    'select id,center_id,client_id,status,night_binding_revision::text as revision from service_bookings where id=$1 for update',
    [input.bookingId]);
  if(!b || !['new','clarify','expected'].includes(b.status))return 'stale';
  const c=await q.one<Center>(
    'select id,owner_id,paused,night_schedule_revision::text as revision from service_centers where id=$1 for update',
    [b.center_id]);
  if(!c || c.paused)return 'stale';
  const event=await q.one<Revision>(
    'select revision::text,actor_id,snapshot from sto_night_agreement_revisions where booking_id=$1 order by revision desc limit 1',
    [b.id]);
  if(!event || event.revision!==String(input.revision))return 'stale';
  const s=event.snapshot;
  if(!s || s.bookingId!==b.id || s.centerId!==c.id || s.revision!==input.revision ||
      s.bookingRevision!==b.revision || s.scheduleRevision!==c.revision+':'+input.policyVersion)
    return 'stale';

  // This helper deliberately supports direct customer and station owner only.
  // Never send to a former driver, a substituted recipient, staff or self.
  if(b.client_id===c.owner_id)return 'ineligible';
  const fromCustomer=event.actor_id===b.client_id;
  if(!fromCustomer && event.actor_id!==c.owner_id)return 'ineligible';
  const ids=[b.client_id,c.owner_id].sort();
  const accounts=await q.query<Account>(
    `select id,roles,status,owner_id,deleted_at,delete_requested_at,
       (admin_preview_until is null) as preview_valid
       from users where id=any($1::uuid[]) order by id for update`,[ids]);
  const payer=accounts.find(a=>a.id===b.client_id);
  const partner=accounts.find(a=>a.id===c.owner_id);
  if(!customer(payer)||!station(partner))return 'ineligible';
  const recipient=fromCustomer?c.owner_id:b.client_id;

  // Durable mark and ordinary inbox row are part of the caller's transaction.
  // The key excludes recipient: changing owner cannot replay an old event.
  // Count successful deliveries for the current UTC day under the booking lock.
  // Suppressed events receive their own permanent mark; no delayed replay.
  const budget=await q.one<{n:number;at:string}>(
    `select count(*)::int as n, statement_timestamp()::text as at from sto_night_inbox_marks
       where booking_id=$1 and outcome='stored'
         and recorded_at >= date_trunc('day', statement_timestamp() at time zone 'UTC') at time zone 'UTC'
         and recorded_at < (date_trunc('day', statement_timestamp() at time zone 'UTC') + interval '1 day') at time zone 'UTC'`,
    [b.id]);
  if(!budget || !Number.isSafeInteger(budget.n) || budget.n<0 || typeof budget.at!=='string' || !budget.at)throw new Error('night_inbox_budget_unavailable');
  const outcome=budget.n>=input.maxDaily?'limited':'stored';
  const mark=await q.one(
    `insert into sto_night_inbox_marks(booking_id,revision,outcome,recorded_at)
       values($1,$2,$3,$4::timestamptz) on conflict (booking_id,revision) do nothing returning revision`,
    [b.id,input.revision,outcome,budget.at]);
  if(!mark)return 'duplicate';
  if(outcome==='limited')return 'limited';
  await q.query(
    'insert into notifications(user_id,kind,title,body,data) values($1,$2,$3,$4,$5)',
    [recipient,'sto_night_agreement','Обновление записи',
      'Откройте раздел заявок, чтобы проверить актуальное состояние.',JSON.stringify({})]);
  return 'stored';
}
