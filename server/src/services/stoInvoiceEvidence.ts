import type { Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { repairTotals } from '../domain/stoRepairRevision.ts';

export type StoInvoiceEvidence =
  | { kind:'legacy' }
  | { kind:'revision'; version:number; amount:number; partsAmount:number; feeBase:number };

/** Internal helper only: call inside the SAME invoice transaction, before any
 * fee/points writes, and retain the booking row lock through invoice commit.
 * This does not issue an invoice, attest payment or authorize another caller.
 */
export async function resolveStoInvoiceEvidence(q:Queryable, user:AuthUser, id:string,
  expectedVersion:number|undefined, amount:number, partsAmount:number):Promise<StoInvoiceEvidence> {
  if (!user.roles.includes('service')) throw forbidden();
  if (expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion<1))
    throw bad('sto_revision_version');
  // Match the revision service's actor -> booking -> center lock order.
  const actor = await q.one(`select id from users where id=$1 and 'service'=any(roles)
    and status='active' and deleted_at is null and delete_requested_at is null
    and admin_preview_until is null for share`,[user.id]);
  if (!actor) throw forbidden();
  const booking = await q.one<{id:string;center_id:string;client_id:string;status:string}>(
    'select id,center_id,client_id,status from service_bookings where id=$1 for update',[id]);
  if (!booking) throw notFound();
  const center=await q.one<{owner_id:string}>('select owner_id from service_centers where id=$1 for share',[booking.center_id]);
  if (!center || center.owner_id!==user.id) throw forbidden();
  if (booking.status!=='ready') throw conflict('sto_final_not_ready');
  const latest = await q.one<{version:string}>(`select version::text from sto_repair_revisions
    where booking_id=$1 order by version desc limit 1`,[id]);
  if (!latest) {
    if (expectedVersion!==undefined) throw conflict('sto_final_revision_changed');
    return {kind:'legacy'};
  }
  // Once there is a revision, never silently fall back to the old invoice flow.
  if (expectedVersion===undefined || Number(latest.version)!==expectedVersion)
    throw conflict('sto_final_revision_changed');
  const row=await q.one<{work:string;parts:string;work_discount:string;parts_discount:string}>(`
    select r.work_amount::text as work,r.parts_amount::text as parts,
      r.work_discount::text,r.parts_discount::text
    from sto_repair_revisions r
    join sto_repair_revision_decisions d on d.booking_id=r.booking_id and d.version=r.version and d.decision='accepted'
    join sto_repair_final_reports f on f.booking_id=r.booking_id and f.version=r.version
    join sto_repair_final_approvals a on a.booking_id=f.booking_id and a.version=f.version
    join service_bookings b on b.id=r.booking_id and b.ready_at=f.ready_at and b.works=f.works and b.sto_work_generation=f.work_generation
    join users p on p.id=b.client_id and p.id=a.payer_actor_id and p.id=d.actor_id
    where r.booking_id=$1 and r.version=$2 and f.station_actor_id=$3
      and p.owner_id is null and 'client'=any(p.roles) and p.status='active'
      and p.deleted_at is null and p.delete_requested_at is null and p.admin_preview_until is null
    for share of p`,[id,expectedVersion,user.id]);
  if (!row) throw conflict('sto_final_approval_required');
  const totals=repairTotals({work:Number(row.work),parts:Number(row.parts),
    workDiscount:Number(row.work_discount),partsDiscount:Number(row.parts_discount)});
  // Match existing invoice API bounds; free repair is NOT a paid invoice.
  if (totals.total===0) throw conflict('sto_no_charge_flow_required');
  if (totals.total<100 || totals.total>100_000_000) throw conflict('sto_invoice_amount_out_of_range');
  if (amount!==totals.total || partsAmount!==totals.parts) throw conflict('sto_final_amount_changed');
  return {kind:'revision',version:expectedVersion,amount:totals.total,partsAmount:totals.parts,feeBase:totals.work};
}
