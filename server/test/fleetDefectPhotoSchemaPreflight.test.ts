import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {classifyFleetDefectPhotoCatalog,inspectFleetDefectPhotoCatalog,
  type PhotoCatalogRow} from '../src/ops/fleetDefectPhotoSchemaPreflight.ts';
const schema='public';
const col=(name:string,type='uuid')=>({name,type,notNull:true});
const primary=(columns:string[])=>({kind:'p',columns,targetSchema:null,targetTable:null,targetColumns:[],validated:true});
const fk=(columns:string[],targetTable:string,targetColumns:string[])=>({kind:'f',columns,targetSchema:schema,targetTable,targetColumns,validated:true});
const common=[col('id'),col('vehicle_id'),col('uploader_id'),col('mime','text'),
  col('size_bytes','integer'),col('sha256','text'),col('iv','bytea'),col('tag','bytea'),
  col('ciphertext','bytea'),col('created_at','timestamp with time zone')];
const sheet:PhotoCatalogRow={name:'fleet_defect_photos',kind:'r',
  columns:[...common,col('sheet_id'),col('owner_id'),col('uploaded_revision','integer')],
  constraints:[primary(['id']),fk(['uploader_id'],'users',['id']),
    fk(['sheet_id','owner_id','vehicle_id'],'fleet_defect_sheets',['id','owner_id','vehicle_id']),
    fk(['sheet_id','uploaded_revision'],'fleet_defect_sheet_revisions',['sheet_id','revision'])]};
const registry:PhotoCatalogRow={name:'fleet_registry_defect_photos',kind:'r',
  columns:[...common,col('organization_id'),col('defect_id'),col('purpose','text')],
  constraints:[primary(['organization_id','vehicle_id','defect_id','id']),fk(['uploader_id'],'users',['id']),
    fk(['organization_id','vehicle_id','defect_id'],'fleet_defects',['organization_id','vehicle_id','defect_id'])]};
const link:PhotoCatalogRow={name:'fleet_defect_revision_photos',kind:'r',
  columns:[col('sheet_id'),col('revision','integer'),col('photo_id')],
  constraints:[primary(['sheet_id','revision','photo_id']),
    fk(['sheet_id','revision'],'fleet_defect_sheet_revisions',['sheet_id','revision']),
    fk(['photo_id','sheet_id'],'fleet_defect_photos',['id','sheet_id'])]};
const inspect=(...rows:PhotoCatalogRow[])=>classifyFleetDefectPhotoCatalog(schema,rows);
test('empty catalog is not installed, not authorization to migrate',()=>{
  const r=inspect();assert.equal(r.state,'not_installed');assert.equal(r.migrationAuthorized,false);
});
test('existing P9-04 photo and revision link remain partial until registry separated',()=>{
  assert.equal(inspect(sheet,link).state,'partial_shapes');
});
test('legacy registry name is a blocker, even when it is a valid registry shape',()=>{
  const r=inspect({...registry,name:sheet.name});
  assert.equal(r.legacy,'registry');assert.equal(r.state,'blocked');
  assert.ok(r.issues.includes('registry_occupies_sheet_table_name'));
});
test('both registry names require separate reconciliation',()=>{
  assert.ok(inspect({...registry,name:sheet.name},registry).issues.includes('two_registry_names_require_reconciliation'));
});
test('separated signatures are not proof of content or safe migration',()=>{
  const r=inspect(sheet,registry,link);assert.equal(r.state,'separated_shapes');
  assert.equal(r.contentVerified,false);assert.equal(r.migrationAuthorized,false);
});
test('mixed columns, wrong key, nullable fields, views and cross-schema foreign keys block',()=>{
  for(const bad of [{...sheet,columns:[...sheet.columns,col('defect_id')]},
    {...sheet,constraints:[primary(['vehicle_id']),...sheet.constraints.slice(1)]},
    {...sheet,columns:sheet.columns.map(c=>c.name==='ciphertext'?{...c,notNull:false}:c)},
    {...sheet,kind:'v'},
    {...sheet,constraints:sheet.constraints.map(c=>c.kind==='f'?{...c,targetSchema:'other'}:c)},
    {...sheet,constraints:sheet.constraints.map(c=>c.kind==='f'?{...c,validated:false}:c)}]){
    assert.equal(inspect(bad,link).state,'blocked');
  }
});
test('missing or orphaned revision link is not a clean shape',()=>{
  assert.ok(inspect(sheet).issues.includes('missing_revision_link_table'));
  assert.ok(inspect(link).issues.includes('revision_link_without_sheet_table'));
});
test('duplicate catalog rows and invalid schema reject',()=>{
  assert.throws(()=>inspect(sheet,sheet));
  assert.throws(()=>classifyFleetDefectPhotoCatalog('public;drop table users',[]));
});
test('catalog reader uses one explicit parameterized metadata query only',async()=>{
  let reads=0;
  const q={query:async(sql:string,p:unknown[])=>{
    reads++;assert.match(sql,/pg_catalog\.pg_class/);assert.match(sql,/n\.nspname=\$1/);
    assert.deepEqual(p,[schema,[sheet.name,registry.name,link.name]]);
    assert.doesNotMatch(sql,/\b(insert|update|delete|alter|drop)\b/i);
    return [sheet,registry,link];
  }} as Queryable;
  const r=await inspectFleetDefectPhotoCatalog(q,schema);
  assert.equal(reads,1);assert.equal(r.state,'separated_shapes');
});
