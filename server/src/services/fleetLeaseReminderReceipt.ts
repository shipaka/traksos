import type {Queryable} from '../db/index.ts';
import {fleetLeaseReminderReceiptKey,type LeaseReminderCandidate} from '../domain/fleetLeaseReminder.ts';
import type {LeaseReminderAuthority} from './fleetLeaseReminderInbox.ts';

const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function day(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))return false;
  const ms=Date.parse(v+'T00:00:00.000Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
function valid(c:LeaseReminderCandidate):boolean{
  return !!c&&id(c.organizationId)&&uuid(c.recipientId)&&id(c.contractId)&&
    id(c.authorityEpoch)&&id(c.policyRevision)&&id(c.vehicleId)&&
    (c.kind==='rental'||c.kind==='leasing')&&Number.isSafeInteger(c.revision)&&c.revision>0&&
    day(c.dueOn)&&day(c.onDay)&&Number.isInteger(c.leadDays)&&c.leadDays>=0&&c.leadDays<=366&&
    Date.parse(c.dueOn)-Date.parse(c.onDay)===c.leadDays*86400000&&
    typeof c.receiptKey==='string'&&/^[0-9a-f]{64}$/.test(c.receiptKey)&&
    fleetLeaseReminderReceiptKey(c)===c.receiptKey;
}

/** Internal only: q MUST be the already locked PostgreSQL transaction used by
 * storeFleetLeaseReminder. This is not authorization or proof of delivery.
 * Any exception must roll back both receipt and inbox insert. Never call with
 * a pool/autocommit connection. Never catch and continue inside the transaction.
 */
export async function reserveFleetLeaseReminderReceipt(q:Queryable,candidate:LeaseReminderCandidate):
  Promise<'claimed'|'duplicate'>{
  if(!valid(candidate))throw new Error('Invalid lease reminder receipt');
  const key=candidate.receiptKey;
  const rows=await q.query<{receipt_key:string}>(
    `insert into fleet_lease_reminder_receipts(receipt_key)
      values($1) on conflict(receipt_key) do nothing returning receipt_key`,[key]);
  if(!Array.isArray(rows))throw new Error('Invalid receipt reservation result');
  if(rows.length===0)return 'duplicate';
  if(rows.length!==1||rows[0]?.receipt_key!==key)throw new Error('Invalid receipt reservation result');
  return 'claimed';
}

/** The independent canonical read/lock implementation remains mandatory.
 * Supply only trusted server composition; no default allow, no provider
 * fabricated here and no app or scheduler registration.
 */
export function withFleetLeaseReminderReceipts(
  reader:Pick<LeaseReminderAuthority,'readLocked'>):LeaseReminderAuthority{
  return {
    readLocked:(q,scope)=>reader.readLocked(q,scope),
    reserve:reserveFleetLeaseReminderReceipt
  };
}
