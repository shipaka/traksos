import type {Db} from '../db/index.ts';
import type {AuditControlRevocation,AuditControlRevocationOptions} from './adminAuditControlRevocation.ts';

export type AuditControlReceiptResult=
  {status:'confirmed';generation:string}|{status:'unresolved'}|{status:'conflict'}|{status:'unavailable'};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const name=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,120}$/.test(v);
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
const generation=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const unavailable=():AuditControlReceiptResult=>({status:'unavailable'});

/** Offline read-only reconciliation of a previously authorized control operation.
 * A missing receipt is not evidence that a transaction rolled back.
 * Confirmation describes a historical operation, not current permission or enabled state.
 */
export function createAdminAuditControlReceipt(db:Db,o:AuditControlRevocationOptions|null){
  const config=o&&o.enabled===true&&o.sandbox===false&&name(o.deployment)&&uuid(o.ownerId)&&role(o.controlRole)
    ?{deployment:o.deployment,ownerId:o.ownerId,controlRole:o.controlRole}:null;
  return async(input:AuditControlRevocation):Promise<AuditControlReceiptResult>=>{
    if(!config||db.driver!=='pg'||!input||!uuid(input.operationId)||!generation(input.expectedGeneration)||
       input.expectedGeneration==='9223372036854775807'||
       (input.action!=='disable_audit'&&input.action!=='invalidate_grants'))return unavailable();
    const {operationId,expectedGeneration,action}=input;
    const {deployment,ownerId,controlRole}=config;
    const next=(BigInt(expectedGeneration)+1n).toString();
    try{
      return await db.tx(async q=>{
        await q.query('set transaction read only');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const caller=await q.one<{login:string;effective:string}>('select session_user::text as login,current_user::text as effective');
        if(!caller||caller.login!==controlRole||caller.effective!==controlRole)return unavailable();
        // One statement gives a consistent snapshot of receipt and current generation.
        const row=await q.one<{
          operation_id:string;owner_id:string;previous_generation:string;new_generation:string;
          action:string;control_role:string;current_generation:string;
        }>(`select r.operation_id::text,r.owner_id::text,r.previous_generation::text,
            r.new_generation::text,r.action,r.control_role,c.generation::text as current_generation
          from admin_audit_control_receipt r
          join admin_audit_control c on c.deployment=r.deployment and c.owner_id=r.owner_id
          where r.deployment=$1 and r.owner_id=$2::uuid and r.operation_id=$3::uuid`,
          [deployment,ownerId,operationId]);
        if(!row)return {status:'unresolved'};
        if(row.operation_id!==operationId||row.owner_id!==ownerId||
           row.control_role!==controlRole||row.action!==action||
           row.previous_generation!==expectedGeneration||row.new_generation!==next)return {status:'conflict'};
        if(!generation(row.current_generation)||BigInt(row.current_generation)<BigInt(next))return unavailable();
        return {status:'confirmed',generation:next};
      });
    }catch{return unavailable();}
  };
}
