import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {Db,Queryable} from '../db/index.ts';
import {createAdminAuditCombinedPreflight,type AuditCombinedPreflightResult} from '../services/adminAuditCombinedPreflight.ts';

type Env=Readonly<Record<string,string|undefined>>;
interface ConnectionConfig {host:string;port:number;user:string;password:string;database:string}
interface CliConfig {
  connection:ConnectionConfig;
  roles:{enabled:true;sandbox:false;controlRole:string;revokerOwnerRole:string;readerOwnerRole:string};
}
export interface AuditPreflightCliResult {
  exitCode:0|1|2;
  report:AuditCombinedPreflightResult;
}
const unavailable=():AuditPreflightCliResult=>({exitCode:2,report:{status:'unavailable'}});
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
function configFrom(env:Env,args:readonly string[]):CliConfig|null{
  if(args.length!==1||args[0]!=='--check'||env.TRAKSOS_AUDIT_OFFLINE_PREFLIGHT!=='true'||
    env.SANDBOX_INSTANCE==='true')return null;
  const controlRole=env.TRAKSOS_AUDIT_CONTROL_ROLE,revokerOwnerRole=env.TRAKSOS_AUDIT_REVOKER_OWNER_ROLE,
    readerOwnerRole=env.TRAKSOS_AUDIT_READER_OWNER_ROLE,database=env.TRAKSOS_AUDIT_EXPECTED_DATABASE;
  if(!role(controlRole)||!role(revokerOwnerRole)||!role(readerOwnerRole)||
    new Set([controlRole,revokerOwnerRole,readerOwnerRole]).size!==3||
    !role(database)||database.includes('sandbox'))return null;
  const raw=env.TRAKSOS_AUDIT_OFFLINE_DATABASE_URL;
  if(!raw||raw.length>4096||raw!==raw.trim())return null;
  try{
    const url=new URL(raw);
    if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname||
      url.search||url.hash||url.pathname!=='/'+database||
      decodeURIComponent(url.username)!==controlRole||!url.password)return null;
    const port=url.port?Number(url.port):5432,password=decodeURIComponent(url.password);
    if(!Number.isInteger(port)||port<1||port>65535||!password||password.includes('\u0000'))return null;
    const host=url.hostname.replace(/^\[|\]$/g,'');
    if(!host||/[\s/%\\]/.test(host))return null;
    return {connection:{host,port,user:controlRole,password,database},
      roles:{enabled:true,sandbox:false,controlRole,revokerOwnerRole,readerOwnerRole}};
  }catch{return null;}
}

/** Dedicated real PostgreSQL client. No createDb/miniPg fallback, runtime
 * configuration, migrations, pool, arbitrary URL options or insecure TLS mode.
 */
async function openDedicated(config:ConnectionConfig):Promise<Db>{
  const {default:pg}=await import('pg');
  const client=new pg.Client({...config,ssl:{rejectUnauthorized:true},
    application_name:'traksos-audit-offline-preflight',connectionTimeoutMillis:5000,
    statement_timeout:3000,query_timeout:5000,options:'-c default_transaction_read_only=on'});
  try{
    await client.connect();
    const result=await client.query('select current_database()::text as db,session_user::text as login,current_user::text as effective');
    const identity=result.rows[0];
    if(result.rows.length!==1||identity?.db!==config.database||identity?.login!==config.user||identity?.effective!==config.user)
      throw Error('offline identity mismatch');
  }catch(e){try{await client.end();}catch{}throw e;}
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      return (await client.query(sql,params)).rows as T[];
    },
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      const rows=await q.query<T>(sql,params);
      if(rows.length>1)throw Error('unexpected catalog cardinality');
      return rows[0]??null;
    }
  };
  let used=false;
  return {driver:'pg',
    query:async()=>{throw Error('pool query prohibited');},
    one:async()=>{throw Error('pool read prohibited');},
    exec:async()=>{throw Error('execution prohibited');},
    close:async()=>{await client.end();},
    async tx(fn){
      if(used)throw Error('only one transaction permitted');used=true;
      await client.query('begin read only');
      try{const result=await fn(q);await client.query('commit');return result;}
      catch(e){try{await client.query('rollback');}catch{}throw e;}
    }
  };
}
type OpenDedicated=(config:ConnectionConfig)=>Promise<Db>;
/** Trusted local CLI only. Never return credentials, target names, SQL or
 * raw error messages. Success is diagnostic evidence, not activation.
 */
export async function runAdminAuditPreflightCli(env:Env,args:readonly string[],open:OpenDedicated=openDedicated):Promise<AuditPreflightCliResult>{
  const cfg=configFrom(env,args);
  if(!cfg)return unavailable();
  let db:Db|undefined,result=unavailable();
  try{
    db=await open(cfg.connection);
    if(db.driver==='pg'){
      const report=await createAdminAuditCombinedPreflight(db,cfg.roles)();
      if(report.status==='checks_passed')result={exitCode:0,report};
      else if(report.status==='blocked')result={exitCode:1,report};
    }
  }catch{result=unavailable();}
  finally{if(db){try{await db.close();}catch{result=unavailable();}}}
  return result;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  runAdminAuditPreflightCli(process.env,process.argv.slice(2)).then(result=>{
    process.stdout.write(JSON.stringify(result.report)+'\n');process.exitCode=result.exitCode;
  },()=>{
    process.stdout.write('{"status":"unavailable"}\n');process.exitCode=2;
  });
}
