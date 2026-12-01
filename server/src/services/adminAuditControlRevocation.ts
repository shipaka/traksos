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
        const current=await q.one<{generation:string;enabled:boolean}>(
          'select generation::text,enabled from admin_audit_control where deployment=$1 and owner_id=$2::uuid for update',
          [deployment,ownerId]);
        if(!current||current.generation!==expectedGeneration||typeof current.enabled!=='boolean')return conflict();
        // Existing disabled state may be invalidated but never enabled here.
        const enabled=action==='disable_audit'?false:current.enabled;
        const updated=await q.one<{generation:string;enabled:boolean}>(
          `update admin_audit_control set generation=generation+1,enabled=$4
           where deployment=$1 and owner_id=$2::uuid and generation=$3::bigint
           returning generation::text,enabled`,[deployment,ownerId,expectedGeneration,enabled]);
        if(!updated||updated.generation!==next||updated.enabled!==enabled)throw Error('control update rejected');
        const receipt=await q.one<{operation_id:string}>(
          `insert into admin_audit_control_receipt(deployment,operation_id,owner_id,previous_generation,new_generation,action,control_role)
            values ($1,$2::uuid,$3::uuid,$4::bigint,$5::bigint,$6,session_user::text)
            returning operation_id::text`,[deployment,operationId,ownerId,expectedGeneration,next,action]);
        if(!receipt||receipt.operation_id!==operationId)throw Error('control receipt rejected');
        return {status:'applied',generation:next};
      });
    }catch{return unavailable();}
  };
}
