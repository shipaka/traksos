import type {Db,Queryable} from "../db/index.ts";

const roleKeys=["owner","publisher","reviewer","selector","revoker","reader","app"] as const;
type RoleKey=typeof roleKeys[number];
export type LtvComparisonRoles=Readonly<Record<RoleKey,string>>;
type RuntimeKey=Exclude<RoleKey,"owner">;
const functions:readonly (readonly [string,readonly RuntimeKey[]])[]=[
  ["read_ltv_comparison_pin(jsonb,text)",["reader"]],
  ["read_ltv_comparison_reviews(jsonb,text,text,integer)",["reader"]],
  ["read_ltv_comparison_inventory(jsonb,text,text,integer,integer,integer)",["reader"]],
  ["next_ltv_comparison_generation(text,bigint)",[]],
  ["select_ltv_comparison(text,bigint,text,text)",["selector"]],
  ["stop_ltv_comparison(text,bigint,text)",["revoker"]],
  ["lock_ltv_comparison_ingress(text)",[]],
  ["publish_ltv_comparison_bundle(text,text,jsonb,text,text,text,jsonb,jsonb)",["publisher"]],
  ["attest_ltv_comparison_bundle(text,text,text,text,text,bigint)",["reviewer"]],
  ["revoke_ltv_comparison_bundle(text,text,text)",["revoker"]]
];
const relations=[
  ["ltv_comparison_bundles","r"],["ltv_comparison_events","r"],
  ["ltv_comparison_attestations","r"],["ltv_comparison_attestation_revocations","r"],
  ["current_ltv_comparison","v"]
] as const;
const safeName=(v:unknown):v is string=>typeof v==="string"&&/^[a-z][a-z0-9_]{0,62}$/.test(v)&&!v.startsWith("pg_")&&v!=="public";
const roleSql=`
with wanted as (select value as name,ordinality as pos from unnest($1::text[]) with ordinality as u(value,ordinality))
select count(r.oid)=7 and coalesce(bool_and(
  not r.rolsuper and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication
  and not r.rolbypassrls and r.rolcanlogin=(w.pos<>1)
  and not exists(select 1 from pg_catalog.pg_roles m
    where m.oid<>r.oid and pg_catalog.pg_has_role(r.oid,m.oid,'MEMBER'))
  and (w.pos<>1 or not exists(select 1 from pg_catalog.pg_roles m
    where m.oid<>r.oid and not m.rolsuper and pg_catalog.pg_has_role(m.oid,r.oid,'MEMBER')))
),false) as ok from wanted w left join pg_catalog.pg_roles r on r.rolname=w.name
`;
const schemaSql=`
select n.nspowner=pg_catalog.to_regrole($1)
  and not exists(select 1 from pg_catalog.aclexplode(coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) a
    where a.grantee<>n.nspowner and (a.grantee=0 or a.is_grantable
      or a.privilege_type<>'USAGE' or not exists(select 1 from pg_catalog.pg_roles r
        where r.oid=a.grantee and r.rolname=any($2::text[]))))
  and not exists(select 1 from unnest($2::text[]) x(name)
    where not pg_catalog.has_schema_privilege(x.name,n.oid,'USAGE')
      or pg_catalog.has_schema_privilege(x.name,n.oid,'CREATE'))
  and not pg_catalog.has_schema_privilege($3::name,n.oid,'USAGE,CREATE') as ok
from pg_catalog.pg_namespace n where n.nspname='ltv_security'
`;
const functionSql=`
select p.proowner=pg_catalog.to_regrole($2) and p.prosecdef and p.prokind='f'
  and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[]
  and not exists(select 1 from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    where a.grantee<>p.proowner and (a.grantee=0 or a.is_grantable
      or a.privilege_type<>'EXECUTE' or not exists(select 1 from pg_catalog.pg_roles r
        where r.oid=a.grantee and r.rolname=any($4::text[]))))
  and not exists(select 1 from unnest($3::text[]) x(name)
    where pg_catalog.has_function_privilege(x.name,p.oid,'EXECUTE') is distinct from (x.name=any($4::text[]))
      or pg_catalog.has_function_privilege(x.name,p.oid,'EXECUTE WITH GRANT OPTION')) as ok
from pg_catalog.pg_proc p where p.oid=pg_catalog.to_regprocedure($1)
`;
const relationSql=`
select c.relowner=pg_catalog.to_regrole($3) and c.relkind::text=$2
  and not exists(select 1 from pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    where a.grantee<>c.relowner)
  and not exists(select 1 from pg_catalog.pg_attribute t
    cross join lateral pg_catalog.aclexplode(t.attacl) a
    where t.attrelid=c.oid and t.attnum>0 and not t.attisdropped and a.grantee<>c.relowner)
  and not exists(select 1 from unnest($4::text[]) x(name)
    where pg_catalog.has_table_privilege(x.name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or pg_catalog.has_any_column_privilege(x.name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) as ok
from pg_catalog.pg_class c where c.oid=pg_catalog.to_regclass($1)
`;
export type LtvComparisonPreflight=
  | {status:"catalog_matches";functions:number;relations:number}
  | {status:"blocked";reason:"configuration"|"database"|"role"|"schema"|"function"|"relation";object?:string};

/** Freeze validated role names before starting any asynchronous inspection. */
export function copyLtvComparisonRoles(roles:LtvComparisonRoles):LtvComparisonRoles|null{
  const names=roleKeys.map(k=>roles[k]);
  if(!names.every(safeName)||new Set(names).size!==names.length)return null;
  return Object.freeze(Object.fromEntries(roleKeys.map((k,i)=>[k,names[i]])) as Record<RoleKey,string>);
}

/** Internal helper: caller owns the primary read-only catalog transaction. */
export async function inspectLtvComparisonRolesInSnapshot(q:Queryable,roles:LtvComparisonRoles):Promise<LtvComparisonPreflight>{
  const byKey=copyLtvComparisonRoles(roles);
  if(!byKey)return {status:"blocked",reason:"configuration"};
  const names=roleKeys.map(k=>byKey[k]);
  const owner=names[0],runtime=names.slice(1),allowedSchema=runtime.slice(0,-1);
  const ok=async(sql:string,params:unknown[]=[])=>{
    const rows=await q.query<{ok:unknown}>(sql,params);
    return rows.length===1&&rows[0].ok===true;
  };
  if(!await ok(roleSql,[names]))return {status:"blocked",reason:"role"};
  if(!await ok(schemaSql,[owner,allowedSchema,byKey.app]))return {status:"blocked",reason:"schema"};
  for(const [signature,allowed] of functions)
    if(!await ok(functionSql,["ltv_security."+signature,owner,runtime,allowed.map(k=>byKey[k])]))
      return {status:"blocked",reason:"function",object:signature};
  for(const [name,kind] of relations)
    if(!await ok(relationSql,["ltv_security."+name,kind,owner,runtime]))
      return {status:"blocked",reason:"relation",object:name};
  return {status:"catalog_matches",functions:functions.length,relations:relations.length};
}

/** Operator-only snapshot, not an authorization provider or deployment release. */
export async function inspectLtvComparisonRoles(db:Db,roles:LtvComparisonRoles):Promise<LtvComparisonPreflight>{
  try{
    const pinned=copyLtvComparisonRoles(roles);
    if(!pinned)return {status:"blocked",reason:"configuration"};
    if(db.driver!=="pg")return {status:"blocked",reason:"database"};
    return await db.tx(async(q):Promise<LtvComparisonPreflight>=>{
      await q.query("set transaction isolation level repeatable read, read only");
      await q.query("set local statement_timeout = '5s'");
      const rows=await q.query<{ok:unknown}>("select not pg_catalog.pg_is_in_recovery() as ok");
      if(rows.length!==1||rows[0].ok!==true)return {status:"blocked",reason:"database"};
      return inspectLtvComparisonRolesInSnapshot(q,pinned);
    });
  }catch{return {status:"blocked",reason:"database"};}
}
