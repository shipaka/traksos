import type {Db,Queryable} from '../db/index.ts';
import {planFleetLeaseReminders,sameLeaseReminder,type LeaseReminderCandidate,type LeaseReminderSnapshot} from '../domain/fleetLeaseReminder.ts';

// Trusted server composition only. No HTTP body may supply candidates or providers.
export interface LeaseReminderAuthority {
  // Acquire canonical organization/contract/recipient/preference locks shared with
  // all writers, then return complete authorized current evidence for this recipient.
  // Read authoritative business date inside the transaction. Deny missing/unknown
  // access, sandbox, incomplete data, revoked or replaced authority.
  readLocked(q:Queryable,scope:{organizationId:string;recipientId:string;contractId:string}):
    Promise<LeaseReminderSnapshot|null>;
  // Durable unique receipt in the SAME transaction. Must not call external services.
  // On rollback neither receipt nor notification persists. No receipt expiry/reuse.
  reserve(q:Queryable,candidate:LeaseReminderCandidate):Promise<'claimed'|'duplicate'>;
  // Composed grant-bound authority rechecks the exact candidate under the
  // same locks after the receipt and inbox insert. Denial must roll back both.
  stillCurrent?(q:Queryable,candidate:LeaseReminderCandidate):Promise<boolean>;
}
export type LeaseReminderWriteResult='stored'|'duplicate'|'stale'|'unavailable';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
export async function storeFleetLeaseReminder(db:Db,candidate:LeaseReminderCandidate,
  authority:LeaseReminderAuthority):Promise<LeaseReminderWriteResult>{
  if(db.driver!=='pg'||!candidate||!uuid(candidate.recipientId)||
    !id(candidate.organizationId)||!id(candidate.contractId)||
    typeof candidate.receiptKey!=='string'||! /^[0-9a-f]{64}$/.test(candidate.receiptKey))return 'unavailable';
  const expected={...candidate};
  try{
    return await db.tx(async q=>{
      const evidence=await authority.readLocked(q,{organizationId:expected.organizationId,
        recipientId:expected.recipientId,contractId:expected.contractId});
      if(!evidence)return 'unavailable';
      const plan=planFleetLeaseReminders(evidence);
      if(plan.status!=='complete')return 'unavailable';
      const current=plan.candidates.find(c=>sameLeaseReminder(c,expected));
      if(!current)return 'stale';
      const reserved=await authority.reserve(q,{...current});
      if(reserved==='duplicate')return 'duplicate';
      if(reserved!=='claimed')throw new Error('Invalid lease receipt result');
      // Keep retained notifications generic: no contract, vehicle, date, parties or
      // amounts survive in inbox history. The existing authorized fleet view is the
      // source of details. No contract mutation, payment, push or external delivery.
      await q.query('insert into notifications(user_id,kind,title,body,data) values($1,$2,$3,$4,$5)',
        [current.recipientId,'fleet_lease_due','Срок аренды или лизинга',
          'Проверьте актуальные сроки договоров в автопарке.',{}]);
      if(authority.stillCurrent&&await authority.stillCurrent(q,{...current})!==true)
        throw Error('lease reminder authority changed');
      return 'stored';
    });
  }catch{return 'unavailable';}
}
