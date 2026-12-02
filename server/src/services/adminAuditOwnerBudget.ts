import type {Db,Queryable} from '../db/index.ts';
import type {OwnerScope} from '../http/adminAuditSignalRoutes.ts';

type Operation='grant'|'read';
type Limits={owner:number;global:number};
export type AdminAuditOwnerBudgetPolicy=Readonly<{grant:Readonly<Limits>;read:Readonly<Limits>}>;
const WINDOW_MS=60_000;
const ownerId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function checkedLimits(l:Limits|undefined):Limits|null{
  if(!l||!Number.isSafeInteger(l.owner)||!Number.isSafeInteger(l.global)||
    l.owner<1||l.global<l.owner||l.global>120)return null;
  return {owner:l.owner,global:l.global};
}
const denied=Symbol('audit-budget-denied');
async function reserve(q:Queryable,op:Operation,identity:string,bucket:string,cap:number){
  const row=await q.one<{used:number}>(`
    insert into admin_audit_owner_budget(operation,identity,bucket,used)
    values ($1,$2,$3::bigint,1)
    on conflict(operation,identity) do update set
      bucket=excluded.bucket,
      used=case when admin_audit_owner_budget.bucket=excluded.bucket
        then admin_audit_owner_budget.used+1 else 1 end
    where admin_audit_owner_budget.bucket<excluded.bucket
      or (admin_audit_owner_budget.bucket=excluded.bucket and admin_audit_owner_budget.used<$4)
    returning used`,[op,identity,bucket,cap]);
  if(!row||!Number.isSafeInteger(row.used)||row.used<1||row.used>cap)throw denied;
}
/** Candidate durable budget for authenticated, already resolved owner scope.
 * Not authentication, not a gateway limiter, not activated by this module.
 */
export function createAdminAuditOwnerBudget(db:Db,policy:AdminAuditOwnerBudgetPolicy|null){
  const grant=checkedLimits(policy?.grant),read=checkedLimits(policy?.read);
  async function consume(op:Operation,scope:OwnerScope):Promise<boolean>{
    const limits=op==='grant'?grant:read;
    if(db.driver!=='pg'||!grant||!read||!limits||!scope||!ownerId(scope.ownerId))return false;
    try{
      return await db.tx(async q=>{
        await q.query("set local statement_timeout = '2000ms'");
        await q.query("set local lock_timeout = '500ms'");
        // Serialize per operation across all instances before taking DB time.
        await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos.admin.audit.budget.v1:'+op]);
        const clock=await q.one<{bucket:string}>(
          'select floor(extract(epoch from clock_timestamp())*1000/$1)::bigint::text as bucket',[WINDOW_MS]);
        if(!clock||typeof clock.bucket!=='string'||!/^(0|[1-9][0-9]{0,11})$/.test(clock.bucket)||
          Number(clock.bucket)>Math.floor(8640000000000000/WINDOW_MS))throw denied;
        // Both reservations commit or neither does. No session/epoch/revision reset.
        // Old buckets are rejected on clock rollback, rather than resetting a counter.
        await reserve(q,op,'global',clock.bucket,limits.global);
        await reserve(q,op,'owner:'+scope.ownerId,clock.bucket,limits.owner);
        return true;
      });
    }catch{return false;}
  }
  return {
    consumeGrantBudget:(scope:OwnerScope)=>consume('grant',scope),
    consumeReadBudget:(scope:OwnerScope)=>consume('read',scope)
  };
}
