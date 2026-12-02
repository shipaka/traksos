import type {Db,Queryable} from "../db/index.ts";

type Column=readonly [name:string,type:string,notNull:boolean,hasDefault:boolean];
type Key=Readonly<{kind:"p"|"u"|"f";columns:readonly string[];target:string|null;targetColumns:readonly string[]}>;
type Relation=Readonly<{name:string;kind:"r"|"v";columns:readonly Column[];keys:readonly Key[];checks:number;trigger:string|null}>;
const col=(name:string,type:string,notNull=true,hasDefault=false):Column=>[name,type,notNull,hasDefault];
const key=(kind:"p"|"u",...columns:string[]):Key=>({kind,columns,target:null,targetColumns:[]});
const fk=(columns:string[],target:string,targetColumns:string[]):Key=>({kind:"f",columns,target,targetColumns});
const counts=(required:boolean)=>["review_count","member_count","revenue_count","cost_count"].map(n=>col(n,"int4",required));
const digests=(required:boolean)=>["review_digest","inventory_digest"].map(n=>col(n,"text",required));
const manifest:readonly Relation[]=[
  {name:"ltv_comparison_bundles",kind:"r",columns:[
    col("bundle_id","text"),col("scope_id","text"),col("scope","jsonb"),col("observation_digest","text"),
    col("review_revision","text"),col("inventory_revision","text"),col("review_rows","jsonb"),col("inventory","jsonb")
  ],keys:[key("p","bundle_id"),key("u","bundle_id","scope_id")],checks:8,trigger:"ltv_comparison_bundle_immutable"},
  {name:"ltv_comparison_events",kind:"r",columns:[
    col("scope_id","text"),col("generation","int8"),col("bundle_id","text",false),col("review_ref","text"),
    ...digests(false),...counts(false),col("valid_until_ms","int8",false),col("recorded_at","timestamptz",true,true)
  ],keys:[key("p","scope_id","generation"),key("u","bundle_id"),key("u","review_ref"),
    fk(["bundle_id","scope_id"],"ltv_comparison_bundles",["bundle_id","scope_id"])],
    checks:11,trigger:"ltv_comparison_event_immutable"},
  {name:"ltv_comparison_attestations",kind:"r",columns:[
    col("bundle_id","text"),col("scope_id","text"),col("attestation_ref","text"),...digests(true),...counts(true),
    col("valid_until_ms","int8"),col("reviewed_at","timestamptz",true,true)
  ],keys:[key("p","bundle_id"),key("u","attestation_ref"),
    fk(["bundle_id","scope_id"],"ltv_comparison_bundles",["bundle_id","scope_id"])],
    checks:10,trigger:"ltv_comparison_attestation_immutable"},
  {name:"ltv_comparison_attestation_revocations",kind:"r",columns:[
    col("bundle_id","text"),col("revocation_ref","text"),col("revoked_at","timestamptz",true,true)
  ],keys:[key("p","bundle_id"),key("u","revocation_ref"),
    fk(["bundle_id"],"ltv_comparison_attestations",["bundle_id"])],
    checks:1,trigger:"ltv_comparison_attestation_revocation_immutable"},
  {name:"current_ltv_comparison",kind:"v",columns:[
    col("scope_id","text",false),col("generation","int8",false),col("bundle_id","text",false),
    ...digests(false),...counts(false),col("valid_until_ms","int8",false),col("scope","jsonb",false),
    col("observation_digest","text",false),col("review_revision","text",false),col("inventory_revision","text",false),
    col("review_rows","jsonb",false),col("inventory","jsonb",false)
  ],keys:[],checks:0,trigger:null}
];

const relationSql=`
select c.relowner=pg_catalog.to_regrole($2) and c.relkind::text=$3
 and c.relpersistence='p' and not c.relispartition and not c.relrowsecurity and not c.relforcerowsecurity
 and c.reloptions is null
 and not exists(select 1 from pg_catalog.pg_inherits i where i.inhrelid=c.oid or i.inhparent=c.oid)
 and not exists(select 1 from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0
   and (a.attisdropped or a.attidentity<>'' or a.attgenerated<>'' or a.atttypmod<>-1))
 and (select coalesce(jsonb_agg(jsonb_build_array(a.attname::text,t.typname::text,a.attnotnull,a.atthasdef)
      order by a.attnum),'[]'::jsonb)
   from pg_catalog.pg_attribute a join pg_catalog.pg_type t on t.oid=a.atttypid
   join pg_catalog.pg_namespace n on n.oid=t.typnamespace
   where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and n.nspname='pg_catalog')=$4::jsonb
 and (select count(*) from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0) = jsonb_array_length($4::jsonb)
 as ok from pg_catalog.pg_class c where c.oid=pg_catalog.to_regclass($1)
`;
const keysSql=`
with rel as (select pg_catalog.to_regclass($1) as oid),
 actual as (
  select c.*,jsonb_build_object('kind',c.contype::text,
    'columns',(select jsonb_agg(a.attname::text order by k.pos)
      from unnest(c.conkey) with ordinality k(num,pos)
      join pg_catalog.pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.num),
    'target',case when c.contype='f' and ns.nspname='ltv_security' then target.relname::text else null end,
    'targetColumns',case when c.contype='f' then
      (select jsonb_agg(a.attname::text order by k.pos) from unnest(c.confkey) with ordinality k(num,pos)
       join pg_catalog.pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.num) else '[]'::jsonb end) as descriptor
  from pg_catalog.pg_constraint c join rel on c.conrelid=rel.oid
  left join pg_catalog.pg_class target on target.oid=c.confrelid
  left join pg_catalog.pg_namespace ns on ns.oid=target.relnamespace
 ), expected as (select value from jsonb_array_elements($2::jsonb))
select (select oid is not null from rel)
 and (select count(*) from actual where contype in ('p','u','f'))=jsonb_array_length($2::jsonb)
 and (select count(*) from actual where contype='c')=$3::integer
 and not exists(select 1 from actual where contype not in ('p','u','f','c')
   or not convalidated or condeferrable or condeferred or not conislocal or coninhcount<>0 or connoinherit and contype='c')
 and not exists(select 1 from expected e where not exists(
   select 1 from actual a where a.contype in ('p','u','f') and a.descriptor=e.value))
 and not exists(select 1 from actual a where a.contype='f'
   and (a.confupdtype<>'a' or a.confdeltype<>'a' or a.confmatchtype<>'s'))
 and not exists(select 1 from actual a where a.contype in ('p','u') and not exists(
   select 1 from pg_catalog.pg_index i join pg_catalog.pg_class ic on ic.oid=i.indexrelid
   join pg_catalog.pg_am am on am.oid=ic.relam
   where i.indexrelid=a.conindid and i.indrelid=a.conrelid and i.indisunique and i.indisvalid
     and i.indisready and i.indislive and i.indimmediate and i.indisprimary=(a.contype='p')
     and i.indpred is null and i.indexprs is null and am.amname='btree'
     and i.indnatts=cardinality(a.conkey) and i.indnkeyatts=cardinality(a.conkey)
     and i.indkey::text=array_to_string(a.conkey,' ')))
 as ok
`;
const triggerSql=`
select (select count(*) from pg_catalog.pg_trigger t
 where t.tgrelid=c.oid and not t.tgisinternal)=case when $2::text is null then 0 else 1 end
 and ($2::text is null or exists(select 1 from pg_catalog.pg_trigger t
 where t.tgrelid=c.oid and not t.tgisinternal and t.tgname=$2
   and t.tgenabled='O' and t.tgtype=58 and t.tgnargs=0
   and t.tgqual is null and t.tgconstraint=0
   and t.tgfoid=pg_catalog.to_regprocedure('ltv_security.reject_ltv_release_rewrite()')))
 as ok from pg_catalog.pg_class c where c.oid=pg_catalog.to_regclass($1)
`;
export type LtvComparisonStorageResult=
  | {status:"catalog_matches";relations:number;columns:number;keyConstraints:number;immutableTriggers:number}
  | {status:"blocked";reason:"configuration"|"database"|"columns"|"keys"|"trigger";object?:string};

/** Internal helper: caller owns primary read-only repeatable-read transaction. */
export async function inspectLtvComparisonStorageInSnapshot(q:Queryable,owner:string):Promise<LtvComparisonStorageResult>{
  if(typeof owner!=="string"||!/^[a-z][a-z0-9_]{0,62}$/.test(owner)||owner.startsWith("pg_")||owner==="public")
    return {status:"blocked",reason:"configuration"};
  const ok=async(sql:string,args:unknown[])=>{
    const rows=await q.query<{ok:unknown}>(sql,args);
    return rows.length===1&&rows[0].ok===true;
  };
  for(const entry of manifest){
    const ref="ltv_security."+entry.name;
    if(!await ok(relationSql,[ref,owner,entry.kind,JSON.stringify(entry.columns)]))
      return {status:"blocked",reason:"columns",object:entry.name};
    if(!await ok(keysSql,[ref,JSON.stringify(entry.keys),entry.checks]))
      return {status:"blocked",reason:"keys",object:entry.name};
    if(!await ok(triggerSql,[ref,entry.trigger]))
      return {status:"blocked",reason:"trigger",object:entry.name};
  }
  return {status:"catalog_matches",relations:manifest.length,
    columns:manifest.reduce((n,r)=>n+r.columns.length,0),
    keyConstraints:manifest.reduce((n,r)=>n+r.keys.length,0),
    immutableTriggers:manifest.filter(r=>r.trigger!==null).length};
}

export async function inspectLtvComparisonStorage(db:Db,owner:string):Promise<LtvComparisonStorageResult>{
  if(db.driver!=="pg")return {status:"blocked",reason:"database"};
  try{
    return await db.tx(async(q)=>{
      await q.query("set transaction isolation level repeatable read, read only");
      await q.query("set local statement_timeout = '5s'");
      const rows=await q.query<{ok:unknown}>("select not pg_catalog.pg_is_in_recovery() as ok");
      if(rows.length!==1||rows[0].ok!==true)return {status:"blocked",reason:"database"} as const;
      return inspectLtvComparisonStorageInSnapshot(q,owner);
    });
  }catch{return {status:"blocked",reason:"database"};}
}
