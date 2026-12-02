import type {Db,Queryable} from '../db/index.ts';
import {readAdminAuditControlCatalog,type AuditControlPreflightOptions} from './adminAuditControlPreflight.ts';
import {readAdminAuditFunctionCatalog} from './adminAuditFunctionIntegrity.ts';
import {readAdminAuditSchemaCatalog} from './adminAuditSchemaIntegrity.ts';

type Group='access_and_guards'|'function_integrity'|'schema_integrity';
export type AuditCombinedPreflightResult=
  | {status:'checks_passed'}
  | {status:'blocked';groups:Group[]}
  | {status:'unavailable'};
const unavailable=():AuditCombinedPreflightResult=>({status:'unavailable'});
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);

interface ConnectionEvidence {
  login:string;effective:string;primary:boolean;read_only:string;isolation:string;backend_pid:number;
}
async function connection(q:Queryable,login:string):Promise<number|null>{
  const r=await q.one<ConnectionEvidence>(
    `select session_user::text as login,current_user::text as effective,
      not pg_is_in_recovery() as primary,current_setting('transaction_read_only') as read_only,
      current_setting('transaction_isolation') as isolation,pg_backend_pid() as backend_pid`);
  if(!r||r.login!==login||r.effective!==login||r.primary!==true||
    r.read_only!=='on'||r.isolation!=='repeatable read'||
    !Number.isSafeInteger(r.backend_pid)||r.backend_pid<=0)return null;
  return r.backend_pid;
}

/** Diagnostic evidence only. Trusted offline composition, never an HTTP
 * authorization check or permission to enable audit. One transaction/connection,
 * three existing readers, no runtime pool or independently selected snapshots.
 */
export function createAdminAuditCombinedPreflight(db:Db,o:AuditControlPreflightOptions|null){
  const valid=!!o&&o.enabled===true&&o.sandbox===false&&role(o.controlRole)&&
    role(o.revokerOwnerRole)&&role(o.readerOwnerRole)&&
    new Set([o.controlRole,o.revokerOwnerRole,o.readerOwnerRole]).size===3;
  const config=valid&&o?[o.controlRole,o.revokerOwnerRole,o.readerOwnerRole]:null;
  return async():Promise<AuditCombinedPreflightResult>=>{
    if(!config||db.driver!=='pg')return unavailable();
    try{
      return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query('set local search_path = pg_catalog, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const pid=await connection(q,config[0]);
        if(pid===null)return unavailable();
        const blocked:Group[]=[];
        const acl=await readAdminAuditControlCatalog(q,config);
        if(acl.status==='unavailable')return unavailable();
        if(acl.status==='blocked')blocked.push('access_and_guards');
        const functions=await readAdminAuditFunctionCatalog(q);
        if(functions.status==='unavailable')return unavailable();
        if(functions.status==='blocked')blocked.push('function_integrity');
        const schema=await readAdminAuditSchemaCatalog(q);
        if(schema.status==='unavailable')return unavailable();
        if(schema.status==='blocked')blocked.push('schema_integrity');
        if(await connection(q,config[0])!==pid)return unavailable();
        return blocked.length?{status:'blocked',groups:blocked}:{status:'checks_passed'};
      });
    }catch{return unavailable();}
  };
}
