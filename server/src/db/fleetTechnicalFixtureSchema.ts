import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import type {Db,Queryable} from './index.ts';
import {config,isProd} from '../config.ts';
import {technicalFixtureScripts,technicalFixtureTables,technicalFixtureClosure} from './fleetTechnicalFixtureSchemaPlan.ts';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const marker='fleet_technical_fixture_installation';
const dbName=/^traksos_fleet_fixture_[a-z0-9_]{1,32}$/;
export function gitBlobHash(bytes:Buffer){
  return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
}
export function fixtureIdentityAllowed(database:string,expected:string,markerNonce:string,expectedNonce:string){
  return dbName.test(database)&&database===expected&&/^[a-f0-9]{64}$/.test(expectedNonce)&&markerNonce===expectedNonce;
}
export async function loadTechnicalFixtureBundle(){
  const files:{path:string;sql:string;sha256:string}[]=[];
  for(const entry of technicalFixtureScripts){
    const bytes=await readFile(path.join(root,entry.path));
    if(gitBlobHash(bytes)!==entry.gitBlob)throw Error('fixture_script_changed:'+entry.path);
    files.push({path:entry.path,sql:bytes.toString('utf8'),sha256:createHash('sha256').update(bytes).digest('hex')});
  }
  files.push({path:'inline:fk-closure',sql:technicalFixtureClosure,sha256:createHash('sha256').update(technicalFixtureClosure).digest('hex')});
  const digest=createHash('sha256').update(JSON.stringify(files.map(f=>[f.path,f.sha256]))).digest('hex');
  return {files,digest};
}
type Relation={name:string;kind:string};
async function relations(q:Queryable,names:readonly string[]){
  return q.query<Relation>(`select c.relname as name,c.relkind as kind from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname=any($1::text[]) order by c.relname`,[names]);
}
async function verify(q:Queryable){
  const found=await relations(q,technicalFixtureTables);
  if(found.length!==technicalFixtureTables.length||found.some(r=>r.kind!=='r'))throw Error('fixture_schema_incomplete');
  const constraints=await q.query<{name:string;validated:boolean}>(`select con.conname as name,con.convalidated as validated
    from pg_constraint con join pg_class c on c.oid=con.conrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and con.contype='f' and con.conname=any($1::text[])`,
    [['fixture_stock_catalog_fk','fixture_task_service_revision_fk','fixture_reminder_service_revision_fk']]);
  if(constraints.length!==3||constraints.some(c=>!c.validated))throw Error('fixture_fk_incomplete');
  const trigger=await q.one(`select t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='vehicles'
    and t.tgname='fleet_vehicle_owner_change_invalidate_scopes' and t.tgenabled in ('O','A') and not t.tgisinternal`);
  if(!trigger)throw Error('fixture_owner_invalidation_missing');
}
/** Only explicit, disposable fixture databases. Operator must provision
 * public.fleet_fixture_guard(nonce text) with one random nonce independently.
 * A DB name alone, sandbox flag alone or env var alone is NOT permission.
 * No normal migrate() call invokes this installer. */
export async function installFleetTechnicalFixtureSchema(db:Db,options:{expectedDatabase:string;nonce:string}){
  if(isProd||!config.sandboxInstance||db.driver!=='pg'||!dbName.test(options.expectedDatabase)||
    !/^[a-f0-9]{64}$/.test(options.nonce))throw Error('fleet_fixture_only');
  const bundle=await loadTechnicalFixtureBundle();
  return db.tx(async q=>{
    await q.query('set local search_path to public, pg_catalog');
    await q.query("set local lock_timeout to '5s'");
    await q.query("set local statement_timeout to '30s'");
    const identity=await q.one<{database:string}>('select current_database() as database');
    if(identity?.database!==options.expectedDatabase)throw Error('fixture_database_mismatch');
    await q.query("select pg_advisory_xact_lock(hashtext('traksos-fleet-fixture-schema'))");
    const guard=await q.query<{nonce:string}>('select nonce from public.fleet_fixture_guard limit 2 for share');
    if(guard.length!==1||!fixtureIdentityAllowed(identity.database,options.expectedDatabase,guard[0].nonce,options.nonce))
      throw Error('fixture_guard_mismatch');
    const baseline=await relations(q,['users','vehicles','shop_catalog_entries','notifications','sessions','schema_migrations']);
    if(baseline.length!==6||baseline.some(r=>r.kind!=='r'))throw Error('fixture_base_schema_missing');
    const existing=await relations(q,[marker,...technicalFixtureTables]);
    if(existing.some(r=>r.name===marker)){
      const applied=await q.query<{digest:string}>('select digest from public.fleet_technical_fixture_installation limit 2');
      if(applied.length!==1||applied[0].digest!==bundle.digest)throw Error('fixture_schema_digest_mismatch');
      await verify(q);
      return {schemaVerified:true as const,status:'already_installed' as const,digest:bundle.digest,tableCount:technicalFixtureTables.length};
    }
    // Never attempt repair, ALTER or backfill over a partially applied schema.
    if(existing.length)throw Error('fixture_schema_overlap');
    for(const f of bundle.files)await q.query(f.sql);
    await verify(q);
    await q.query('create table public.fleet_technical_fixture_installation(digest text primary key, installed_at timestamptz not null default now())');
    await q.query('insert into public.fleet_technical_fixture_installation(digest) values($1)',[bundle.digest]);
    return {schemaVerified:true as const,status:'installed' as const,digest:bundle.digest,tableCount:technicalFixtureTables.length};
  });
}
