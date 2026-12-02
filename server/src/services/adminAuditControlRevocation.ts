import type {Db} from '../db/index.ts';

export type AuditControlRevocation={
  operationId:string;expectedGeneration:string;
  action:'disable_audit'|'invalidate_grants';
};
export type AuditControlRevocationResult=
  {status:'applied';generation:string}|{status:'conflict'}|{status:'unavailable'};
export interface AuditControlRevocationOptions{
  enabled:boolean;sandbox:boolean;deployment:string;ownerId:string;
  // Dedicated externally authenticated control-plane DB login, never runtime.
  controlRole:string;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const name=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,120}$/.test(v);
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
const generation=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<9223372036854775807n;
const unavailable=():AuditControlRevocationResult=>({status:'unavailable'});
const conflict=():AuditControlRevocationResult=>({status:'conflict'});
/** Offline control-plane candidate only. No account blocking, role modification,
 * key issuance, enable/restore, HTTP route, or runtime database connection.
 */
export function createAdminAuditControlRevocation(db:Db,o:AuditControlRevocationOptions|null){
  const valid=!!o&&o.enabled===true&&o.sandbox===false&&name(o.deployment)&&uuid(o.ownerId)&&role(o.controlRole);
  const config=valid&&o?{deployment:o.deployment,ownerId:o.ownerId,controlRole:o.controlRole}:null;
  return async(input:AuditControlRevocation):Promise<AuditControlRevocationResult>=>{
    if(!config||db.driver!=='pg'||!input||!uuid(input.operationId)||!generation(input.expectedGeneration)||
      (input.action!=='disable_audit'&&input.action!=='invalidate_grants'))return unavailable();
    const {operationId,expectedGeneration,action}=input;
    const {deployment,ownerId,controlRole}=config;
    const next=(BigInt(expectedGeneration)+1n).toString();
    try{
      return await db.tx(async q=>{
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const caller=await q.one<{login:string;effective:string}>('select session_user::text as login,current_user::text as effective');
        if(!caller||caller.login!==controlRole||caller.effective!==controlRole)return unavailable();
        // T18: no direct write grants on control or receipt tables. The
        // protected function independently binds session_user to owner/deployment.
        const updated=await q.one<{generation:string;operation_id:string}>(
          'select generation,operation_id from public.admin_audit_revoke($1,$2::uuid,$3::uuid,$4::bigint,$5)',
          [deployment,ownerId,operationId,expectedGeneration,action]);
        if(!updated)return conflict();
        if(updated.generation!==next||updated.operation_id!==operationId)throw Error('control receipt rejected');
        return {status:'applied',generation:next};
      });
    }catch{return unavailable();}
  };
}
