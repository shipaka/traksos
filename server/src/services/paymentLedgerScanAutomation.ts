import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {readPaymentLedgerScanRunInTransaction,advancePaymentLedgerScanRunInTransaction} from './paymentLedgerScanRuns.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function activeAdmin(q:Queryable,id:string){
  return !!await q.one(`select id from users where id=$1 and status='active'
    and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null for share`,[id]);
}
/** Explicit grant/revoke only. Every effective change is recorded with its actor.
 * The worker cannot create a run or grant itself authority. */
export async function setLedgerScanAutomation(db:Db,actor:AuthUser,runId:string,enabled:boolean){
  if(!uuid.test(runId)||typeof enabled!=='boolean')throw bad('invalid_scan_automation','Некорректные параметры автоматизации');
  return db.tx(async q=>{
    if(actor.status!=='active'||!actor.roles.includes('admin')||!await activeAdmin(q,actor.id))throw forbidden();
    // Check existence before inserting; use automation -> run lock order
    // for both operator and worker. No implicit enable on insert.
    await q.query(`insert into payment_ledger_scan_automation(run_id)
      select id from payment_ledger_scan_runs where id=$1 on conflict(run_id) do nothing`,[runId]);
    const grant=await q.one<{enabled:boolean;approved_by:string|null}>(`select enabled,approved_by
      from payment_ledger_scan_automation where run_id=$1 for update`,[runId]);
    const run=await readPaymentLedgerScanRunInTransaction(q,runId);
    if(!grant)throw new Error('scan automation grant missing');
    if(enabled&&run.state==='exhausted')throw bad('scan_exhausted','Обход уже завершён');
    if(grant.enabled===enabled&&(!enabled||grant.approved_by===actor.id))
      return {changed:false,enabled,runId};
    await q.query(`update payment_ledger_scan_automation set enabled=$2,
      approved_by=$3,updated_at=now() where run_id=$1`,[runId,enabled,enabled?actor.id:null]);
    await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
      [actor.id,enabled?'ledger_scan.automation_enabled':'ledger_scan.automation_disabled',runId,{enabled}]);
    return {changed:true,enabled,runId};
  });
}

/** One bounded transaction. Competing workers skip locked grants.
 * Shared versioned checkpoints serialize manual/automatic advancement.
 * Exhausted means only that the internal traversal has ended. */
export async function processOneAuthorizedLedgerScanPage(db:Db){
  return db.tx(async q=>{
    const grant=await q.one<{run_id:string;approved_by:string}>(`select a.run_id,a.approved_by
      from payment_ledger_scan_automation a join payment_ledger_scan_runs r on r.id=a.run_id
      join users u on u.id=a.approved_by
      where a.enabled and r.state<>'exhausted' and u.status='active' and u.deleted_at is null
        and 'admin'=any(u.roles) and u.admin_preview_until is null
      order by a.last_served_at asc nulls first,a.run_id
      limit 1 for update of a skip locked`);
    if(!grant||!await activeAdmin(q,grant.approved_by))return {advanced:false,runId:null};
    const current=await readPaymentLedgerScanRunInTransaction(q,grant.run_id);
    if(current.state==='exhausted')return {advanced:false,runId:current.id};
    const result=await advancePaymentLedgerScanRunInTransaction(q,current.id,current.pageVersion);
    if(result.advanced){
      await q.query('update payment_ledger_scan_automation set last_served_at=now() where run_id=$1',[current.id]);
      await q.query('insert into audit_log(actor_id,action,target,data) values(null,$1,$2,$3)',
        ['ledger_scan.automatic_page_committed',current.id,{approvedBy:grant.approved_by,
          pageVersion:result.run.pageVersion,state:result.run.state}]);
    }
    return {advanced:result.advanced,runId:current.id};
  });
}
