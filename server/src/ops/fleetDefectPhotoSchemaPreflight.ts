import type {Queryable} from '../db/index.ts';

const oldName='fleet_defect_photos';
const registryName='fleet_registry_defect_photos';
const linkName='fleet_defect_revision_photos';
const names=[oldName,registryName,linkName] as const;
type Name=typeof names[number];
type Column={name:string;type:string;notNull:boolean};
type Constraint={kind:string;columns:string[];targetSchema:string|null;
  targetTable:string|null;targetColumns:string[];validated:boolean};
export type PhotoCatalogRow={name:string;kind:string;columns:Column[];constraints:Constraint[]};
type Shape='absent'|'sheet'|'registry'|'revision_link'|'unknown';
type Spec={columns:Record<string,string>;primary:string[];
  foreign:{columns:string[];table:string;target:string[]}[]};
const common={id:'uuid',vehicle_id:'uuid',uploader_id:'uuid',mime:'text',size_bytes:'integer',
  sha256:'text',iv:'bytea',tag:'bytea',ciphertext:'bytea',created_at:'timestamp with time zone'};
const sheet:Spec={columns:{...common,sheet_id:'uuid',owner_id:'uuid',uploaded_revision:'integer'},
  primary:['id'],foreign:[
    {columns:['uploader_id'],table:'users',target:['id']},
    {columns:['sheet_id','owner_id','vehicle_id'],table:'fleet_defect_sheets',target:['id','owner_id','vehicle_id']},
    {columns:['sheet_id','uploaded_revision'],table:'fleet_defect_sheet_revisions',target:['sheet_id','revision']}]};
const registry:Spec={columns:{...common,organization_id:'uuid',defect_id:'uuid',purpose:'text'},
  primary:['organization_id','vehicle_id','defect_id','id'],foreign:[
    {columns:['uploader_id'],table:'users',target:['id']},
    {columns:['organization_id','vehicle_id','defect_id'],table:'fleet_defects',target:['organization_id','vehicle_id','defect_id']}]};
const link:Spec={columns:{sheet_id:'uuid',revision:'integer',photo_id:'uuid'},
  primary:['sheet_id','revision','photo_id'],foreign:[
    {columns:['sheet_id','revision'],table:'fleet_defect_sheet_revisions',target:['sheet_id','revision']},
    {columns:['photo_id','sheet_id'],table:oldName,target:['id','sheet_id']}]};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function fits(row:PhotoCatalogRow,spec:Spec,schema:string){
  if(row.kind!=='r'||!Array.isArray(row.columns)||!Array.isArray(row.constraints)||
    row.columns.length!==Object.keys(spec.columns).length)return false;
  const seen=new Set<string>();
  for(const col of row.columns){
    if(seen.has(col.name)||!Object.hasOwn(spec.columns,col.name)||
      spec.columns[col.name]!==col.type||col.notNull!==true)return false;
    seen.add(col.name);
  }
  const primary=row.constraints.filter(c=>c.kind==='p');
  if(primary.length!==1||!primary[0].validated||!same(primary[0].columns,spec.primary))return false;
  const fks=row.constraints.filter(c=>c.kind==='f');
  return fks.length===spec.foreign.length&&spec.foreign.every(f=>fks.some(c=>
    c.validated===true&&same(c.columns,f.columns)&&c.targetSchema===schema&&
    c.targetTable===f.table&&same(c.targetColumns,f.target)));
}
function classify(row:PhotoCatalogRow|undefined,schema:string):Shape{
  if(!row)return 'absent';
  if(fits(row,sheet,schema))return 'sheet';
  if(fits(row,registry,schema))return 'registry';
  if(fits(row,link,schema))return 'revision_link';
  return 'unknown';
}

// This is an inventory of structural signatures, NOT migration readiness.
// It does not inspect content, UNIQUE/CHECK expressions, indexes, policies,
// triggers, grants, other dependencies, crypto authenticity or actual bytes.
export function classifyFleetDefectPhotoCatalog(schema:string,rows:readonly PhotoCatalogRow[]){
  if(!/^[a-z_][a-z0-9_]{0,62}$/.test(schema))throw Error('invalid_photo_catalog_schema');
  const byName=new Map<string,PhotoCatalogRow>();
  for(const row of rows){
    if(!names.includes(row.name as Name)||byName.has(row.name))throw Error('invalid_photo_catalog_inventory');
    byName.set(row.name,row);
  }
  const legacy=classify(byName.get(oldName),schema);
  const proposed=classify(byName.get(registryName),schema);
  const revisionLink=classify(byName.get(linkName),schema);
  const issues:string[]=[];
  if(legacy==='registry')issues.push('registry_occupies_sheet_table_name');
  else if(legacy!=='sheet'&&legacy!=='absent')issues.push('unknown_sheet_table_shape');
  if(proposed!=='registry'&&proposed!=='absent')issues.push('unknown_registry_table_shape');
  if(revisionLink!=='revision_link'&&revisionLink!=='absent')issues.push('unknown_revision_link_shape');
  if(legacy==='registry'&&proposed!=='absent')issues.push('two_registry_names_require_reconciliation');
  if(revisionLink!=='absent'&&legacy!=='sheet')issues.push('revision_link_without_sheet_table');
  if(legacy==='sheet'&&revisionLink==='absent')issues.push('missing_revision_link_table');
  const state=issues.length?'blocked':
    legacy==='sheet'&&proposed==='registry'&&revisionLink==='revision_link'?'separated_shapes':
    legacy==='absent'&&proposed==='absent'&&revisionLink==='absent'?'not_installed':'partial_shapes';
  return {schema,state,legacy,proposed,revisionLink,issues,
    migrationAuthorized:false as const,contentVerified:false as const};
}

// Read PostgreSQL catalog only, in one statement and explicit schema.
// No search_path-dependent target lookup and no dynamic SQL identifiers.
export async function inspectFleetDefectPhotoCatalog(q:Queryable,schema:string){
  if(!/^[a-z_][a-z0-9_]{0,62}$/.test(schema))throw Error('invalid_photo_catalog_schema');
  const rows=await q.query<PhotoCatalogRow>(`
    select c.relname as name,c.relkind::text as kind,
      coalesce((select jsonb_agg(jsonb_build_object(
        'name',a.attname,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),
        'notNull',a.attnotnull) order by a.attnum)
        from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),'[]'::jsonb) as columns,
      coalesce((select jsonb_agg(jsonb_build_object(
        'kind',con.contype::text,
        'columns',coalesce((select jsonb_agg(a.attname order by k.ord)
          from unnest(con.conkey) with ordinality k(num,ord)
          join pg_catalog.pg_attribute a on a.attrelid=con.conrelid and a.attnum=k.num),'[]'::jsonb),
        'targetSchema',tn.nspname,'targetTable',tc.relname,
        'targetColumns',coalesce((select jsonb_agg(a.attname order by k.ord)
          from unnest(con.confkey) with ordinality k(num,ord)
          join pg_catalog.pg_attribute a on a.attrelid=con.confrelid and a.attnum=k.num),'[]'::jsonb),
        'validated',con.convalidated) order by con.oid)
        from pg_catalog.pg_constraint con
        left join pg_catalog.pg_class tc on tc.oid=con.confrelid
        left join pg_catalog.pg_namespace tn on tn.oid=tc.relnamespace
        where con.conrelid=c.oid and con.contype in ('p','f')),'[]'::jsonb) as constraints
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname=$1 and c.relname=any($2::text[]) order by c.relname`,[schema,[...names]]);
  return classifyFleetDefectPhotoCatalog(schema,rows);
}
