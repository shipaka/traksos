import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';

// Exact bodies from candidate SQL at 40034087bd84fdee41b01b79d1c8b9656cfdff4c.
// Changing the SQL requires independent review and a new pinned manifest.
const manifest = [
  {
    "name": "admin_audit_control_guard",
    "signature": "public.admin_audit_control_guard()",
    "sha256": "d6f9215c447522e3bd26bb0a8a39e1cf213ca35c2858785cb24ce6125c80f21c",
    "definer": false,
    "volatility": "v",
    "returns": "trigger",
    "searchPath": [
      "pg_catalog"
    ],
    "returnsSet": false
  },
  {
    "name": "admin_audit_control_receipt_immutable",
    "signature": "public.admin_audit_control_receipt_immutable()",
    "sha256": "8d4c6f22f21bc05320add4e949769935cc56c57eecaecf8111df619505615a36",
    "definer": false,
    "volatility": "v",
    "returns": "trigger",
    "searchPath": [
      "pg_catalog"
    ],
    "returnsSet": false
  },
  {
    "name": "admin_audit_revoke",
    "signature": "public.admin_audit_revoke(text,uuid,uuid,bigint,text)",
    "sha256": "cfa235dc558745962972affe7a5fb8677bd80fcc383054985c26aeacf454353a",
    "definer": true,
    "volatility": "v",
    "returns": "record",
    "searchPath": [
      "pg_catalog",
      "pg_temp"
    ],
    "returnsSet": true
  },
  {
    "name": "admin_audit_reconcile",
    "signature": "public.admin_audit_reconcile(text,uuid,uuid,bigint,text)",
    "sha256": "2dfaa44c0241c9b8f6230b75e9a4d1e5a44a29365f0cb083c7841f2646956a05",
    "definer": true,
    "volatility": "s",
    "returns": "record",
    "searchPath": [
      "pg_catalog",
      "pg_temp"
    ],
    "returnsSet": true
  }
] as const;
type FunctionName = typeof manifest[number]['name'];
export type AuditFunctionIntegrityResult =
  | {status:'checks_passed'}
  | {status:'blocked';functions:FunctionName[]}
  | {status:'unavailable'};
export interface AuditFunctionIntegrityOptions {
  enabled:boolean;sandbox:boolean;controlRole:string;
}
interface CatalogRow {
  signature:string;body:string|null;language:string|null;kind:string|null;
  definer:boolean|null;volatility:string|null;returns:string|null;returns_set:boolean|null;
  strict:boolean|null;leakproof:boolean|null;parallel:string|null;config:string[]|null;
}
const catalogSql = `
  select e.signature,p.prosrc as body,l.lanname::text as language,p.prokind::text as kind,
    p.prosecdef as definer,p.provolatile::text as volatility,t.typname::text as returns,
    p.proretset as returns_set,p.proisstrict as strict,p.proleakproof as leakproof,
    p.proparallel::text as parallel,p.proconfig as config
  from unnest($1::text[]) as e(signature)
  left join pg_proc p on p.oid=to_regprocedure(e.signature)
  left join pg_language l on l.oid=p.prolang
  left join pg_type t on t.oid=p.prorettype
`;
const unavailable=():AuditFunctionIntegrityResult=>({status:'unavailable'});
function pathMatches(config:unknown,expected:readonly string[]):boolean{
  if(!Array.isArray(config)||config.length!==1||typeof config[0]!=='string'||!config[0].startsWith('search_path='))return false;
  const parts=config[0].slice('search_path='.length).split(',').map((p:string)=>p.trim());
  return parts.length===expected.length&&parts.every((p:string,i:number)=>p===expected[i]);
}
function matches(row:CatalogRow,expected:typeof manifest[number]):boolean{
  return typeof row.body==='string'&&row.body.length<=65536&&
    createHash('sha256').update(row.body,'utf8').digest('hex')===expected.sha256&&
    row.language==='plpgsql'&&row.kind==='f'&&row.definer===expected.definer&&
    row.volatility===expected.volatility&&row.returns===expected.returns&&
    row.returns_set===expected.returnsSet&&row.strict===false&&row.leakproof===false&&
    row.parallel==='u'&&pathMatches(row.config,expected.searchPath);
}
/** Internal catalog reader. Caller must establish dedicated offline authority,
 * primary connection and a read-only transaction before invoking this function.
 */
export async function readAdminAuditFunctionCatalog(q:Queryable):Promise<AuditFunctionIntegrityResult>{
  const rows=await q.query<CatalogRow>(catalogSql,[manifest.map(m=>m.signature)]);
  if(!Array.isArray(rows)||rows.length!==manifest.length)return unavailable();
  const bySignature=new Map<string,CatalogRow>();
  for(const row of rows){
    if(!row||typeof row.signature!=='string'||!manifest.some(m=>m.signature===row.signature)||bySignature.has(row.signature))
      return unavailable();
    bySignature.set(row.signature,row);
  }
  const blocked=manifest.filter(m=>{const row=bySignature.get(m.signature);return !row||!matches(row,m);}).map(m=>m.name);
  return blocked.length?{status:'blocked',functions:blocked}:{status:'checks_passed'};
}

/** Offline, read-only supplementary evidence. Never grants access or activation.
 * Exact source bytes, not a whitespace-normalized or semantic equivalence check.
 */
export function createAdminAuditFunctionIntegrity(db:Db,options:AuditFunctionIntegrityOptions|null){
  const login=options?.enabled===true&&options.sandbox===false&&
    typeof options.controlRole==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(options.controlRole)?options.controlRole:null;
  return async():Promise<AuditFunctionIntegrityResult>=>{
    if(!login||db.driver!=='pg')return unavailable();
    try{
      return await db.tx(async q=>{
        await q.query('set transaction isolation level repeatable read read only');
        await q.query('set local search_path = pg_catalog, pg_temp');
        await q.query("set local statement_timeout = '3000ms'");
        await q.query("set local lock_timeout = '1000ms'");
        const caller=await q.one<{login:string;effective:string;primary:boolean}>(
          'select session_user::text as login,current_user::text as effective,not pg_is_in_recovery() as primary');
        if(!caller||caller.login!==login||caller.effective!==login||caller.primary!==true)return unavailable();
        return await readAdminAuditFunctionCatalog(q);
      });
    }catch{return unavailable();}
  };
}
