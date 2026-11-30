import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { canDecideRepairRevision, repairTotals, type RepairAmounts, type RepairRevision } from '../domain/stoRepairRevision.ts';

type Side = 'station' | 'customer';
type Decision = 'accepted' | 'rejected' | 'withdrawn' | 'superseded';
type Booking = { id: string; client_id: string; center_id: string; status: string; sto_work_generation: string };
type Stored = { booking_id: string; version: string; author_id: string; decision_actor_id: string | null; work_amount: string; parts_amount: string;
  work_discount: string; parts_discount: string; status: RepairRevision['status']; reason: string | null;
  submitted_at: Date; decided_at: Date | null };
const active = new Set(['arrived','diagnostics','in_work','waiting_part','agreeing','ready']);
const selectRevision = `select r.booking_id,r.version::text,r.work_amount::text,r.parts_amount::text,
  r.work_discount::text,r.parts_discount::text,r.reason,r.submitted_at,d.decided_at,r.author_id,d.actor_id as decision_actor_id,
  coalesce(d.decision,'sent') as status
  from sto_repair_revisions r left join sto_repair_revision_decisions d
    on d.booking_id=r.booking_id and d.version=r.version`;

function view(row: Stored) {
  const revision: RepairRevision = { orderId: row.booking_id, version: Number(row.version), status: row.status,
    amounts: { work: Number(row.work_amount), parts: Number(row.parts_amount),
      workDiscount: Number(row.work_discount), partsDiscount: Number(row.parts_discount) } };
  return { ...revision, totals: repairTotals(revision.amounts), reason: row.reason,
    submittedAt: row.submitted_at, decidedAt: row.decided_at };
}

/** Not registered in HTTP. Explicit owner-only consent until fleet financial
 * delegation and canonical invoice checks have been implemented and reviewed. */
export class StoRepairRevisions {
  constructor(private db: Db) {}

  private async scope(q: Queryable, user: AuthUser, id: string, side: Side, write: boolean): Promise<Booking> {
    if (side !== 'station' && side !== 'customer') throw bad('sto_revision_side');
    const actor = await q.one<{ id: string; roles: string[]; owner_id: string | null }>(
      `select id,roles,owner_id from users where id=$1 and status='active' and deleted_at is null
       and delete_requested_at is null and admin_preview_until is null for share`, [user.id]);
    const role = side === 'station' ? 'service' : 'client';
    if (!actor || !actor.roles.includes(role) || !user.roles.includes(role)) throw forbidden();
    const booking = await q.one<Booking>('select id,client_id,center_id,status,sto_work_generation::text from service_bookings where id=$1 for update', [id]);
    if (!booking) throw notFound();
    if (side === 'customer') {
      if (actor.owner_id || actor.id !== booking.client_id) throw forbidden();
    } else {
      const center = await q.one<{ owner_id: string }>('select owner_id from service_centers where id=$1 for share', [booking.center_id]);
      if (!center || center.owner_id !== actor.id) throw forbidden();
    }
    if (write && !active.has(booking.status)) throw conflict('sto_revision_closed','Ремонт не открыт для согласования');
    return booking;
  }

  private latest(q: Queryable, id: string) {
    return q.one<Stored>(selectRevision + ' where r.booking_id=$1 order by r.version desc limit 1', [id]);
  }
  private async record(q: Queryable, id: string, version: number, actor: string, decision: Decision) {
    await q.query('insert into sto_repair_revision_decisions(booking_id,version,actor_id,decision) values ($1,$2,$3,$4)',
      [id,version,actor,decision]);
  }
  async submit(user: AuthUser, id: string, expectedVersion: number, amounts: RepairAmounts, requestKey: string, reason?: string) {
    try { repairTotals(amounts); } catch { throw bad('sto_revision_amount','Некорректная сумма расчёта'); }
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion === Number.MAX_SAFE_INTEGER)
      throw bad('sto_revision_version');
    if (typeof requestKey !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(requestKey)) throw bad('sto_revision_request_key');
    const note = reason?.trim() || null;
    if (note && note.length > 500) throw bad('sto_revision_reason');
    return this.db.tx(async q => {
      const booking = await this.scope(q,user,id,'station',false);
      const prior = await q.one<Stored>(selectRevision + ' where r.booking_id=$1 and r.request_key=$2', [id,requestKey]);
      if (prior) {
        const old = view(prior);
        if (prior.author_id !== user.id || old.version !== expectedVersion + 1 || old.reason !== note ||
            old.amounts.work !== amounts.work || old.amounts.parts !== amounts.parts ||
            old.amounts.workDiscount !== amounts.workDiscount || old.amounts.partsDiscount !== amounts.partsDiscount)
          throw conflict('sto_revision_retry_mismatch');
        // Replay identifies the original revision, with its CURRENT historical state.
        return old;
      }
      if (!active.has(booking.status)) throw conflict('sto_revision_closed');
      const last = await this.latest(q,id);
      if (Number(last?.version ?? 0) !== expectedVersion) throw conflict('sto_revision_changed');
      if (last?.status === 'sent') await this.record(q,id,expectedVersion,user.id,'superseded');
      const version = expectedVersion + 1;
      await q.query(`insert into sto_repair_revisions(booking_id,version,author_id,work_amount,parts_amount,work_discount,parts_discount,reason,request_key)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [id,version,user.id,amounts.work,amounts.parts,amounts.workDiscount,amounts.partsDiscount,note,requestKey]);
      return view((await this.latest(q,id))!);
    });
  }
  async decide(user: AuthUser, id: string, version: number, decision: 'accepted' | 'rejected' | 'withdrawn') {
    if (!Number.isSafeInteger(version) || version < 1 || !['accepted','rejected','withdrawn'].includes(decision)) throw bad('sto_revision_decision');
    return this.db.tx(async q => {
      const booking = await this.scope(q,user,id,decision === 'withdrawn' ? 'station' : 'customer',false);
      const prior = await q.one<Stored>(selectRevision + ' where r.booking_id=$1 and r.version=$2', [id,version]);
      if (prior?.status === decision && prior.decision_actor_id === user.id) return view(prior);
      if (!active.has(booking.status)) throw conflict('sto_revision_closed');
      const last = await this.latest(q,id);
      if (!last || !canDecideRepairRevision(view(last),id,version)) throw conflict('sto_revision_changed');
      await this.record(q,id,version,user.id,decision);
      return view((await this.latest(q,id))!);
    });
  }
  private async finalCandidate(q: Queryable, id: string, version: number, generation: number, booking: Booking) {
    if (!Number.isSafeInteger(version) || version < 1) throw bad('sto_revision_version');
    if (booking.status !== 'ready') throw conflict('sto_final_not_ready');
    if (!Number.isSafeInteger(generation) || generation<0) throw bad('sto_work_generation');
    if (Number(booking.sto_work_generation)!==generation) throw conflict('sto_final_work_changed');
    const last = await this.latest(q,id);
    if (!last || Number(last.version) !== version || last.status !== 'accepted')
      throw conflict('sto_final_revision_changed');
    return view(last);
  }

  /** Explicit station attestation of the current completed work, not payment. */
  async reportFinal(user: AuthUser, id: string, version: number, generation: number) {
    return this.db.tx(async q => {
      const booking = await this.scope(q,user,id,'station',false);
      const revision = await this.finalCandidate(q,id,version,generation,booking);
      await q.query(`insert into sto_repair_final_reports(booking_id,version,station_actor_id,ready_at,works,work_generation)
        select id,$2,$3,ready_at,works,sto_work_generation from service_bookings
        where id=$1 and status='ready' and ready_at is not null and cardinality(works)>0
        on conflict (booking_id,version) do nothing`, [id,version,user.id]);
      const report = await q.one<{station_actor_id:string}>(`select f.station_actor_id from sto_repair_final_reports f
        join service_bookings b on b.id=f.booking_id and b.ready_at=f.ready_at and b.works=f.works and b.sto_work_generation=f.work_generation
        where f.booking_id=$1 and f.version=$2`, [id,version]);
      if (!report || report.station_actor_id !== user.id) throw conflict('sto_final_report_changed');
      return { revision, reported:true, generation };
    });
  }

  /** Payer explicitly confirms the reported final work and amount; never
   * infer this from prior estimate acceptance or issue an invoice here. */
  async approveFinal(user: AuthUser, id: string, version: number, generation: number) {
    return this.db.tx(async q => {
      const booking = await this.scope(q,user,id,'customer',false);
      const revision = await this.finalCandidate(q,id,version,generation,booking);
      const report = await q.one(`select f.version from sto_repair_final_reports f
        join service_bookings b on b.id=f.booking_id and b.ready_at=f.ready_at and b.works=f.works and b.sto_work_generation=f.work_generation
        where f.booking_id=$1 and f.version=$2`, [id,version]);
      if (!report) throw conflict('sto_final_report_required');
      await q.query(`insert into sto_repair_final_approvals(booking_id,version,payer_actor_id)
        values ($1,$2,$3) on conflict (booking_id,version) do nothing`, [id,version,user.id]);
      const approval = await q.one<{payer_actor_id:string}>('select payer_actor_id from sto_repair_final_approvals where booking_id=$1 and version=$2', [id,version]);
      if (approval?.payer_actor_id !== user.id) throw conflict('sto_final_approval_changed');
      return { revision, approved:true, generation };
    });
  }

  /** Read-only snapshot for the two cabinets. Existing booking lock keeps
   * revision/attestation reads coherent; counterpart validity is observational,
   * never a substitute for the transactional invoice/decision authorization. */
  async current(user: AuthUser, id: string, side: Side) {
    return this.db.tx(async q => {
      const booking=await this.scope(q,user,id,side,false);
      const latest=await this.latest(q,id);
      if(!latest)return {bookingStatus:booking.status,revision:null,finalState:'no_revision',
        currentWork:null,recordedReport:null,recordedApprovalAt:null};
      const revision=view(latest);
      const row=await q.one<{
        ready_at:Date|null;works:string[]|null;reported_at:Date|null;report_ready_at:Date|null;
        report_works:string[]|null;approved_at:Date|null;work_matches:boolean|null;
        participants_valid:boolean|null;report_actor_matches:boolean|null;approval_actor_matches:boolean|null;
      }>(`
        select b.ready_at,b.works,f.reported_at,f.ready_at as report_ready_at,f.works as report_works,
          a.approved_at,(b.ready_at=f.ready_at and b.works=f.works and b.sto_work_generation=f.work_generation) as work_matches,
          (p.id is not null and p.owner_id is null and 'client'=any(p.roles) and p.status='active'
           and p.deleted_at is null and p.delete_requested_at is null and p.admin_preview_until is null
           and s.id is not null and 'service'=any(s.roles) and s.status='active'
           and s.deleted_at is null and s.delete_requested_at is null and s.admin_preview_until is null
           and d.actor_id=b.client_id) as participants_valid,
          (f.station_actor_id=c.owner_id) as report_actor_matches,
          (a.payer_actor_id=b.client_id) as approval_actor_matches
        from service_bookings b
        join service_centers c on c.id=b.center_id
        left join users p on p.id=b.client_id
        left join users s on s.id=c.owner_id
        left join sto_repair_revision_decisions d on d.booking_id=b.id and d.version=$2
        left join sto_repair_final_reports f on f.booking_id=b.id and f.version=$2
        left join sto_repair_final_approvals a on a.booking_id=f.booking_id and a.version=f.version
        where b.id=$1`,[id,revision.version]);
      const currentWork=booking.status==='ready' && row?.ready_at && row.works?.length
        ? {readyAt:row.ready_at,works:row.works,generation:Number(booking.sto_work_generation)} : null;
      const recordedReport=row?.reported_at && row.report_ready_at && row.report_works
        ? {reportedAt:row.reported_at,readyAt:row.report_ready_at,works:row.report_works,
          matchesCurrentWork:row.work_matches===true} : null;
      const recordedApprovalAt=row?.approved_at??null;
      const finalState=revision.status!=='accepted' ? 'estimate_not_accepted'
        : booking.status!=='ready' ? 'not_ready'
        : !currentWork ? 'work_details_missing'
        : row?.participants_valid!==true ? 'participants_changed'
        : !recordedReport ? 'awaiting_station_report'
        : !recordedReport.matchesCurrentWork || row?.report_actor_matches!==true ? 'report_changed'
        : !recordedApprovalAt ? 'awaiting_customer_approval'
        : row?.approval_actor_matches!==true ? 'approval_changed'
        : 'approved';
      return {bookingStatus:booking.status,revision,finalState,currentWork,recordedReport,recordedApprovalAt};
    });
  }

  async history(user: AuthUser, id: string, side: Side, before?: number) {
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1)) throw bad('sto_revision_version');
    return this.db.tx(async q => {
      await this.scope(q,user,id,side,false);
      const rows = await q.query<Stored>(selectRevision +
        ' where r.booking_id=$1 and ($2::bigint is null or r.version<$2) order by r.version desc limit 51', [id,before??null]);
      const items = rows.slice(0,50).map(view);
      return { items, nextBefore: rows.length>50 ? items[items.length-1].version : null };
    });
  }
}
