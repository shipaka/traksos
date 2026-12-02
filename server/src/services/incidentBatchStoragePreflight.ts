import type {Queryable} from '../db/index.ts';
import {incidentBatchFunctionManifest as functions,incidentBatchTableManifest as tables,incidentBatchTriggerManifest as triggers} from './incidentBatchControlManifest.ts';

type Principal={login:string;oid:string};
export type IncidentBatchStoragePolicy={enabled:boolean;database:string;deploymentId:string;ownerId:string;
  runtime:Principal;controlOwner:Principal;operator:Principal};
type Scope={deploymentId:string;ownerId:string};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const name=/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;
const oid=/^[1-9][0-9]{0,9}$/;
const valid=(p:Principal|undefined)=>!!p&&typeof p.login==='string'&&name.test(p.login)&&typeof p.oid==='string'&&oid.test(p.oid)&&Number(p.oid)<=4294967295;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const sorted=(v:readonly string[])=>[...v].sort();
type RoleRow={oid:string;login:string;canlogin:boolean;unsafe:boolean;member:boolean};
type AclRow={grantee:string;privilege:string;grantable:boolean};
type FunctionRow={name:string;args:string;source:string;language:string;definer:boolean;strict:boolean;volatility:string;
  owner:string;config:string[];kind:string;runtime:boolean;operator:boolean;acl:AclRow[]};
type TableRow={schema:string;name:string;owner:string;kind:string;rls:boolean;forced:boolean;columns:string[];
  columnAcl:boolean;validConstraints:boolean;constraints:{p:number;u:number;c:number;f:number};
  indexes:string[];validIndexes:boolean;acl:AclRow[];runtime:string[];operator:string[]};
type TriggerRow={table:string;name:string;fn:string;schema:string;type:number;enabled:string;args:number;conditional:boolean;internal:boolean};
const aclOk=(rows:AclRow[],owner:string,allowed:Record<string,readonly string[]>)=>Array.isArray(rows)&&
  rows.every(r=>typeof r.grantee==='string'&&typeof r.privilege==='string'&&
    (r.grantee===owner||(r.grantable===false&&Object.prototype.hasOwnProperty.call(allowed,r.grantee)&&allowed[r.grantee]!.includes(r.privilege))))&&
  Object.entries(allowed).every(([g,ps])=>ps.every(p=>rows.some(r=>r.grantee===g&&r.privilege===p&&r.grantable===false)));

/** AC is a concrete catalog preflight, not a complete release acceptance.
 * Caller must additionally validate exact constraint/index definitions and
 * the independently protected notice writer, and pin the provisioning epoch.
 * No DDL, mutation, network IO or nested transaction. */
export function createIncidentBatchStoragePreflight(p:IncidentBatchStoragePolicy|undefined){
  if(p?.enabled!==true||typeof p.database!=='string'||!name.test(p.database)||
    !uuid.test(p.ownerId)||!uuid.test(p.deploymentId)||![p.runtime,p.controlOwner,p.operator].every(valid)||
    new Set([p.runtime.oid,p.controlOwner.oid,p.operator.oid]).size!==3||
    new Set([p.runtime.login,p.controlOwner.login,p.operator.login]).size!==3)return null;
  const policy={...p,runtime:{...p.runtime},controlOwner:{...p.controlOwner},operator:{...p.operator}};
  const r=policy.runtime.oid,o=policy.operator.oid,c=policy.controlOwner.oid;
  return async(q:Queryable,scope:Scope):Promise<boolean>=>{
    if(scope.ownerId!==policy.ownerId||scope.deploymentId!==policy.deploymentId)return false;
    try{
      const ctx=await q.one<{database:string;login:string;effective:string;primary:boolean;isolation:string;replication:string;schemaOwner:string;schemaAcl:AclRow[];databaseOwner:string}>(`
        select current_database() as database,session_user::text as login,current_user::text as effective,
          not pg_is_in_recovery() as primary,current_setting('transaction_isolation') as isolation,
          current_setting('session_replication_role') as replication,n.nspowner::text as "schemaOwner",
          d.datdba::text as "databaseOwner",
          (select coalesce(jsonb_agg(jsonb_build_object('grantee',a.grantee::text,'privilege',a.privilege_type,'grantable',a.is_grantable)),'[]'::jsonb)
            from pg_catalog.aclexplode(coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) a) as "schemaAcl"
        from pg_catalog.pg_namespace n join pg_catalog.pg_database d on d.datname=current_database()
        where n.nspname='incident_batch_control'`);
      if(!ctx||ctx.database!==policy.database||ctx.login!==policy.runtime.login||ctx.effective!==policy.runtime.login||
        ctx.primary!==true||ctx.isolation!=='read committed'||ctx.replication!=='origin'||ctx.schemaOwner!==c||
        [r,o].includes(ctx.databaseOwner)||!aclOk(ctx.schemaAcl,c,{[r]:['USAGE'],[o]:['USAGE']}))return false;
      const roles=await q.query<RoleRow>(`select r.oid::text,r.rolname::text as login,r.rolcanlogin as canlogin,
        (r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls) as unsafe,
        exists(select 1 from pg_catalog.pg_auth_members m where m.member=r.oid) as member
        from pg_catalog.pg_roles r where r.oid=any($1::oid[])`,[[r,o,c]]);
      if(roles.length!==3||![policy.runtime,policy.operator,policy.controlOwner].every(x=>{
        const row=roles.find(a=>a.oid===x.oid);return row?.login===x.login&&row.unsafe===false&&row.member===false&&row.canlogin===(x.oid!==c);
      }))return false;
      const fs=await q.query<FunctionRow>(`select p.proname as name,pg_catalog.oidvectortypes(p.proargtypes) as args,p.prosrc as source,
        l.lanname as language,p.prosecdef as definer,p.proisstrict as strict,p.provolatile::text as volatility,
        p.proowner::text as owner,p.proconfig as config,p.prokind::text as kind,
        pg_catalog.has_function_privilege($1::oid,p.oid,'EXECUTE') as runtime,
        pg_catalog.has_function_privilege($2::oid,p.oid,'EXECUTE') as operator,
        (select coalesce(jsonb_agg(jsonb_build_object('grantee',a.grantee::text,'privilege',a.privilege_type,'grantable',a.is_grantable)),'[]'::jsonb)
         from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a) as acl
        from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
        join pg_catalog.pg_language l on l.oid=p.prolang where n.nspname='incident_batch_control'`,[r,o]);
      if(fs.length!==functions.length||!functions.every(f=>{
        const a=fs.find(x=>x.name===f.name&&x.args===f.args);
        const allowed:Record<string,string[]>={};if(f.runtime)allowed[r]=['EXECUTE'];if(f.operator)allowed[o]=['EXECUTE'];
        return !!a&&a.source===f.source&&a.language===f.language&&a.definer===f.definer&&a.strict===f.strict&&
          a.volatility===f.volatility&&a.owner===c&&a.kind==='f'&&same(a.config,['search_path=pg_catalog'])&&
          a.runtime===f.runtime&&a.operator===f.operator&&aclOk(a.acl,c,allowed);
      }))return false;
      const ts=await q.query<TableRow>(`select n.nspname as schema,t.relname as name,t.relowner::text as owner,t.relkind::text as kind,
        t.relrowsecurity as rls,t.relforcerowsecurity as forced,
        array(select a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod)||':'||a.attidentity::text
          from pg_catalog.pg_attribute a where a.attrelid=t.oid and a.attnum>0 and not a.attisdropped order by a.attnum) as columns,
        exists(select 1 from pg_catalog.pg_attribute a where a.attrelid=t.oid and a.attnum>0 and
          (a.attacl is not null or not a.attnotnull or a.attisdropped)) as "columnAcl",
        not exists(select 1 from pg_catalog.pg_constraint k where k.conrelid=t.oid and
          (not k.convalidated or k.condeferrable or k.contype not in ('p','u','c','f'))) as "validConstraints",
        (select jsonb_build_object('p',count(*) filter(where contype='p'),'u',count(*) filter(where contype='u'),
          'c',count(*) filter(where contype='c'),'f',count(*) filter(where contype='f'))
          from pg_catalog.pg_constraint k where k.conrelid=t.oid) as constraints,
        array(select i.relname::text from pg_catalog.pg_index x join pg_catalog.pg_class i on i.oid=x.indexrelid where x.indrelid=t.oid) as indexes,
        not exists(select 1 from pg_catalog.pg_index x where x.indrelid=t.oid and (not x.indisvalid or not x.indisready or not x.indislive)) as "validIndexes",
        (select coalesce(jsonb_agg(jsonb_build_object('grantee',a.grantee::text,'privilege',a.privilege_type,'grantable',a.is_grantable)),'[]'::jsonb)
          from pg_catalog.aclexplode(coalesce(t.relacl,pg_catalog.acldefault('r',t.relowner))) a) as acl,
        array(select priv from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) priv
          where pg_catalog.has_table_privilege($1::oid,t.oid,priv)) as runtime,
        array(select priv from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) priv
          where pg_catalog.has_table_privilege($2::oid,t.oid,priv)) as operator
        from pg_catalog.pg_class t join pg_catalog.pg_namespace n on n.oid=t.relnamespace
        where t.relkind in ('r','p','v','m','f') and
          (n.nspname='incident_batch_control' or (n.nspname='public' and t.relname='incident_batch_admission'))`,[r,o]);
      if(ts.length!==tables.length||!tables.every(t=>{
        const a=ts.find(x=>x.schema===t.schema&&x.name===t.name);
        return !!a&&a.owner===c&&a.kind==='r'&&a.rls===false&&a.forced===false&&a.columnAcl===false&&
          same(a.columns,t.columns)&&a.validConstraints===true&&['p','u','c','f'].every(k=>a.constraints[k as keyof typeof a.constraints]===t.constraints[k as keyof typeof t.constraints])&&
          a.validIndexes===true&&same(sorted(a.indexes),sorted(t.indexes))&&same(sorted(a.runtime),sorted(t.runtime))&&
          same(a.operator,[])&&aclOk(a.acl,c,t.runtime.length?{[r]:t.runtime}:{});
      }))return false;
      const seq=await q.query<{name:string;owner:string;acl:AclRow[];runtime:boolean;operator:boolean}>(`
        select t.relname as name,t.relowner::text as owner,
          (select coalesce(jsonb_agg(jsonb_build_object('grantee',a.grantee::text,'privilege',a.privilege_type,'grantable',a.is_grantable)),'[]'::jsonb)
           from pg_catalog.aclexplode(coalesce(t.relacl,pg_catalog.acldefault('s',t.relowner))) a) as acl,
          pg_catalog.has_sequence_privilege($1::oid,t.oid,'USAGE,SELECT,UPDATE') as runtime,
          pg_catalog.has_sequence_privilege($2::oid,t.oid,'USAGE,SELECT,UPDATE') as operator
          from pg_catalog.pg_class t join pg_catalog.pg_namespace n on n.oid=t.relnamespace
          where t.relkind='S' and n.nspname='incident_batch_control'`,[r,o]);
      if(seq.length!==2||!same(sorted(seq.map(s=>s.name)),['batch_events_id_seq','grants_serial_id_seq'])||
        !seq.every(s=>s.owner===c&&s.runtime===false&&s.operator===false&&aclOk(s.acl,c,{})))return false;
      const tr=await q.query<TriggerRow>(`select t.relname as "table",g.tgname as name,p.proname as fn,pn.nspname as schema,
        g.tgtype::integer as type,g.tgenabled::text as enabled,g.tgnargs::integer as args,g.tgqual is not null as conditional,g.tgisinternal as internal
        from pg_catalog.pg_trigger g join pg_catalog.pg_class t on t.oid=g.tgrelid join pg_catalog.pg_namespace n on n.oid=t.relnamespace
        join pg_catalog.pg_proc p on p.oid=g.tgfoid join pg_catalog.pg_namespace pn on pn.oid=p.pronamespace
        where not g.tgisinternal and (n.nspname='incident_batch_control' or
          (n.nspname='public' and t.relname='incident_batch_admission'))`);
      if(tr.length!==triggers.length||!triggers.every(t=>tr.some(a=>a.table===t.table&&a.name===t.name&&a.fn===t.fn&&
        a.schema==='incident_batch_control'&&a.type===t.type&&a.enabled==='O'&&a.args===0&&a.conditional===false&&a.internal===false)))return false;
      const legacy=await q.one<{present:boolean}>(`select exists(select 1 from public.audit_log
        where action in ('owner.incident.batch_journal.v1','owner.incident.batch_terminal.v1')) as present`);
      return legacy?.present===false;
    }catch{return false;}
  };
}
