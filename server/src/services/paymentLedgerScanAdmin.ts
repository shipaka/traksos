import type {Db,Queryable} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import {createPaymentLedgerScanRunInTransaction,advancePaymentLedgerScanRunInTransaction,readPaymentLedgerScanRunInTransaction,listPaymentLedgerScanRunsInTransaction,type LedgerScanRegistryFilter} from './paymentLedgerScanRuns.ts';

/** Operational review is restricted to real, permanent administrators.
 * Recheck authorization under the same transaction as the checkpoint/audit.
 * Never grant financial actions to an expiring preview identity. */
async function authorize(q:Queryable,actor:AuthUser){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  const live=await q.one("select id from users where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null for share",[actor.id]);
  if(!live)throw forbidden();
}
async function audit(q:Queryable,actor:AuthUser,action:string,id:string,data:Record<string,unknown>){
  await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[actor.id,action,id,data]);
}
export async function startAdminLedgerScan(db:Db,actor:AuthUser,id:string,input:{fromDate:string;untilDate:string;batchSize:number}){
  return db.tx(async q=>{
    await authorize(q,actor);
    const result=await createPaymentLedgerScanRunInTransaction(q,id,input);
    if(result.created)await audit(q,actor,'ledger_scan.started',result.run.id,{
      fromDate:result.run.fromDate,untilDate:result.run.untilDate,batchSize:result.run.batchSize});
    return result;
  });
}
export async function advanceAdminLedgerScan(db:Db,actor:AuthUser,id:string,expectedPageVersion:number){
  return db.tx(async q=>{
    await authorize(q,actor);
    const result=await advancePaymentLedgerScanRunInTransaction(q,id,expectedPageVersion);
    if(result.advanced)await audit(q,actor,'ledger_scan.page_committed',result.run.id,{
      pageVersion:result.run.pageVersion,state:result.run.state});
    return result;
  });
}
export async function readAdminLedgerScan(db:Db,actor:AuthUser,id:string){
  return db.tx(async q=>{
    await authorize(q,actor);
    return readPaymentLedgerScanRunInTransaction(q,id);
  });
}

export async function listAdminLedgerScans(db:Db,actor:AuthUser,filter:LedgerScanRegistryFilter,limit:number,beforeRunId:string|null){
  return db.tx(async q=>{
    await authorize(q,actor);
    return listPaymentLedgerScanRunsInTransaction(q,filter,limit,beforeRunId);
  });
}
